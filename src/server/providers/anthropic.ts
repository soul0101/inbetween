/**
 * Claude called directly on the Anthropic Messages API (no Nexus in between): the studio's fallback route,
 * and its primary route with STUDIO_PROVIDER=anthropic. Plain fetch, same Provider contract as Nexus.
 *
 * Request shape (API version 2026-10-21):
 * - system messages become the top-level `system` (one block, marked for prompt caching);
 * - no temperature: 2026-10-21 rejects sampling parameters on every model;
 * - thinking is left to the model's default (adaptive on Claude Sonnet 5.5); ANTHROPIC_EFFORT may set the effort;
 * - JSON: the department prompts ask for one JSON object and the studio parses and validates it,
 *   so no schema is sent (the requests carry no output schema to constrain to);
 * - refusals: server-side fallbacks ("default") let the API re-run a declined request on a suitable model.
 */
import { anthropicBaseUrl, anthropicKey, anthropicModel, timeoutMs } from "../env";
import { priceOf } from "@/studio/prices";
import type { CallMeta, CallOptions, ChatRequest, ChatResult, Provider } from "./types";
import { ProviderError } from "./types";

export const ANTHROPIC_VERSION = "2026-10-21";
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

interface MessageBody {
  model?: string;
  content?: { type: string; text?: string }[];
  stop_reason?: string | null;
  usage?: Usage;
}

export interface AnthropicOptions {
  fetch?: typeof fetch;
  /** Backoff before the single retry, in ms. */
  backoffMs?: number;
  timeoutMs?: number;
}

const EFFORTS = new Set(["low", "medium", "high", "xhigh", "max"]);

/** Cache writes bill at 1.25x the input rate (5-minute cache); reads at the cached rate. */
export function anthropicCost(model: string, u: Usage): number | undefined {
  const p = priceOf(model);
  if (!p) return undefined;
  const fresh = u.input_tokens ?? 0;
  const read = u.cache_read_input_tokens ?? 0;
  const write = u.cache_creation_input_tokens ?? 0;
  return (fresh * p.input + read * (p.cachedInput ?? p.input) + write * p.input * 1.25 + (u.output_tokens ?? 0) * p.output) / 1e6;
}

/** Usage into the receipt's terms: inputTokens counts every prompt token, cachedInputTokens the part read from cache. */
export function anthropicMeta(body: MessageBody, requested: string, ms: number): CallMeta {
  const u = body.usage ?? {};
  const model = body.model || requested;
  const read = u.cache_read_input_tokens ?? 0;
  return {
    provider: "anthropic",
    model,
    ms,
    inputTokens: (u.input_tokens ?? 0) + read + (u.cache_creation_input_tokens ?? 0),
    outputTokens: u.output_tokens ?? 0,
    ...(read ? { cachedInputTokens: read } : {}),
    cost: anthropicCost(model, u),
  };
}

/** Builds the Messages API body from the studio's chat request. */
export function toMessagesPayload(req: ChatRequest, model: string, stream: boolean): Record<string, unknown> {
  const system = req.messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const messages = req.messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role, content: m.content }));
  const payload: Record<string, unknown> = {
    model,
    max_tokens: req.maxTokens ?? (stream ? 32_000 : 16_000),
    messages,
    fallbacks: "default",
  };
  if (system) payload.system = [{ type: "text", text: system, cache_control: { type: "ephemeral" } }];
  const effort = process.env.ANTHROPIC_EFFORT?.trim().toLowerCase();
  if (effort && EFFORTS.has(effort)) payload.output_config = { effort };
  if (stream) payload.stream = true;
  return payload;
}

/** Reads a Messages API SSE stream: text deltas joined, model and usage from message_start / message_delta. */
export async function readMessageStream(stream: ReadableStream<Uint8Array>, onDelta?: (s: string) => void): Promise<{ body: MessageBody; text: string }> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let text = "";
  const body: MessageBody = { usage: {} };
  const handle = (line: string) => {
    if (!line.startsWith("data:")) return;
    const data = line.slice(5).trim();
    if (!data) return;
    let ev: {
      type?: string;
      message?: MessageBody;
      delta?: { type?: string; text?: string; stop_reason?: string | null };
      usage?: Usage;
      content_block?: { type?: string; to?: { model?: string } };
      error?: { type?: string; message?: string };
    };
    try {
      ev = JSON.parse(data);
    } catch {
      return;
    }
    switch (ev.type) {
      case "message_start":
        if (ev.message?.model) body.model = ev.message.model;
        Object.assign(body.usage!, ev.message?.usage ?? {});
        break;
      case "content_block_start":
        // A refusal fallback switched models mid-turn: the receipt names the model that finished.
        if (ev.content_block?.type === "fallback" && ev.content_block.to?.model) body.model = ev.content_block.to.model;
        break;
      case "content_block_delta":
        if (ev.delta?.type === "text_delta" && ev.delta.text) {
          text += ev.delta.text;
          onDelta?.(ev.delta.text);
        }
        break;
      case "message_delta":
        if (ev.delta?.stop_reason !== undefined) body.stop_reason = ev.delta.stop_reason;
        // message_delta usage is cumulative; keep every field it reports.
        for (const [k, v] of Object.entries(ev.usage ?? {})) if (typeof v === "number") (body.usage as Record<string, number>)[k] = v;
        break;
      case "error": {
        const overloaded = ev.error?.type === "overloaded_error" || ev.error?.type === "api_error";
        throw new ProviderError(`Anthropic stopped the answer${ev.error?.message ? `: ${ev.error.message.slice(0, 160)}` : ""}.`, overloaded, undefined, "unreadable");
      }
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      handle(buf.slice(0, i).replace(/\r$/, ""));
      buf = buf.slice(i + 1);
    }
  }
  if (buf) handle(buf.trim());
  return { body, text };
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new ProviderError("The request was cancelled.", false, undefined, "cancelled"));
    });
  });

export function createAnthropicProvider(opts: AnthropicOptions = {}): Provider {
  const doFetch = opts.fetch ?? fetch;
  const backoff = opts.backoffMs ?? 1500;

  async function once(req: ChatRequest, call: CallOptions): Promise<ChatResult> {
    const key = anthropicKey();
    if (!key) throw new ProviderError("The Anthropic key is not configured.", false, undefined, "config");
    const model = anthropicModel();
    const started = performance.now();
    const timeout = AbortSignal.timeout(opts.timeoutMs ?? timeoutMs());
    const signal = call.signal ? AbortSignal.any([call.signal, timeout]) : timeout;
    const stream = Boolean(call.stream);
    let res: Response;
    try {
      res = await doFetch(`${anthropicBaseUrl()}/v1/messages`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": key,
          "anthropic-version": ANTHROPIC_VERSION,
          "anthropic-beta": FALLBACK_BETA,
        },
        body: JSON.stringify(toMessagesPayload(req, model, stream)),
        signal,
      });
    } catch (err) {
      if (call.signal?.aborted) throw new ProviderError("The request was cancelled.", false, undefined, "cancelled");
      if (timeout.aborted) throw new ProviderError("Anthropic did not answer in time.", false, undefined, "timeout");
      throw new ProviderError(`Anthropic could not be reached${err instanceof Error && err.message ? ` (${err.message.slice(0, 80)})` : ""}.`, true, undefined, "network");
    }
    if (!res.ok) {
      // 429 rate limit, 5xx, 529 overloaded: worth one more try.
      const retryable = res.status === 429 || res.status >= 500;
      let detail = "";
      try {
        const j = (await res.json()) as { error?: { message?: string } };
        detail = j.error?.message ?? "";
      } catch {
        /* no body */
      }
      throw new ProviderError(`Anthropic answered ${res.status}${detail ? `: ${detail.slice(0, 160)}` : ""}.`, retryable, res.status, "http");
    }
    let body: MessageBody;
    let text: string;
    try {
      if (stream && res.body) {
        ({ body, text } = await readMessageStream(res.body, call.onDelta));
      } else {
        body = (await res.json()) as MessageBody;
        text = (body.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
      }
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      if (call.signal?.aborted) throw new ProviderError("The request was cancelled.", false, undefined, "cancelled");
      if (timeout.aborted) throw new ProviderError("Anthropic did not finish in time.", false, undefined, "timeout");
      throw new ProviderError("Anthropic sent an answer that could not be read.", true, undefined, "unreadable");
    }
    if (body.stop_reason === "refusal") throw new ProviderError("Claude declined this request.", false, undefined, "http");
    return { text, meta: anthropicMeta(body, model, Math.round(performance.now() - started)) };
  }

  return {
    name: "anthropic",
    async complete(req, call = {}) {
      const started = performance.now();
      try {
        return await once(req, call);
      } catch (err) {
        if (!(err instanceof ProviderError) || !err.retryable || call.signal?.aborted) throw err;
        await sleep(backoff, call.signal);
        const second = await once(req, call);
        second.meta.ms = Math.round(performance.now() - started);
        return second;
      }
    },
  };
}
