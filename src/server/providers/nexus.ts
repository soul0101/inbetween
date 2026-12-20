/**
 * Fireworks Nexus over its OpenAI-compatible chat completions endpoint.
 * The router picks the serving model; we report the `model` it names, never the one we asked for.
 */
import { anthropicKey, hasNexusKey, isClosedModel, jsonMode, modelFor, nexusBaseUrl, nexusKey, timeoutMs } from "../env";
import type { CallMeta, CallOptions, ChatRequest, ChatResult, Provider } from "./types";
import { ProviderError } from "./types";

interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number } | null;
  completion_tokens_details?: { reasoning_tokens?: number } | null;
  cost?: number;
}

interface CompletionBody {
  model?: string;
  choices?: { message?: { content?: string | null }; delta?: { content?: string | null }; finish_reason?: string | null }[];
  usage?: Usage | null;
}

export interface NexusOptions {
  fetch?: typeof fetch;
  /** Backoff before the single retry, in ms. */
  backoffMs?: number;
  timeoutMs?: number;
  /** Abort when no response headers arrive within this many ms (a hung endpoint). Off by default. */
  connectTimeoutMs?: number;
  /** Retry once after a retryable failure. Default true; off when a fallback route takes over instead. */
  retry?: boolean;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new ProviderError("The request was cancelled.", false, undefined, "cancelled"));
    });
  });

function retryAfterMs(res: Response, fallback: number): number {
  const v = Number(res.headers.get("retry-after"));
  return Number.isFinite(v) && v > 0 ? Math.min(v * 1000, 10_000) : fallback;
}

function meta(body: CompletionBody, ms: number) {
  const u = body.usage ?? {};
  return {
    provider: "nexus" as const,
    model: body.model || "unknown",
    ms,
    inputTokens: u.prompt_tokens ?? 0,
    outputTokens: u.completion_tokens ?? 0,
    reasoningTokens: u.completion_tokens_details?.reasoning_tokens ?? undefined,
    cachedInputTokens: u.prompt_tokens_details?.cached_tokens || undefined,
    cost: typeof u.cost === "number" ? u.cost : undefined,
  } satisfies CallMeta;
}

/** Reads an OpenAI-style SSE stream into one body: content concatenated, last model and usage kept. */
export async function readSse(stream: ReadableStream<Uint8Array>, onDelta?: (s: string) => void): Promise<{ body: CompletionBody; text: string }> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let text = "";
  const body: CompletionBody = {};
  const handle = (line: string) => {
    if (!line.startsWith("data:")) return;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") return;
    let chunk: CompletionBody;
    try {
      chunk = JSON.parse(data) as CompletionBody;
    } catch {
      return;
    }
    if (chunk.model) body.model = chunk.model;
    if (chunk.usage) body.usage = chunk.usage;
    const delta = chunk.choices?.[0]?.delta?.content;
    if (delta) {
      text += delta;
      onDelta?.(delta);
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

/** Bearer for Nexus; the Anthropic key, when set, lets Auto (and a named Claude model) use closed models. */
function requestHeaders(): Record<string, string> {
  const h: Record<string, string> = { "content-type": "application/json", authorization: `Bearer ${nexusKey()}` };
  const ant = anthropicKey();
  if (ant) h["x-anthropic-api-key"] = ant;
  return h;
}

export function createNexusProvider(opts: NexusOptions = {}): Provider {
  const doFetch = opts.fetch ?? fetch;
  const backoff = opts.backoffMs ?? 1500;

  let jsonRefused = false;
  async function once(req: ChatRequest, call: CallOptions, model = modelFor(req.department)): Promise<ChatResult> {
    if (!hasNexusKey()) throw new ProviderError("The Nexus key is not configured.", false, undefined, "config");
    const started = performance.now();
    const closed = isClosedModel(model);
    const timeout = AbortSignal.timeout(opts.timeoutMs ?? timeoutMs());
    // A hung endpoint is caught early: headers must arrive within connectTimeoutMs (streams start at once).
    const connect = new AbortController();
    const connectTimer = opts.connectTimeoutMs ? setTimeout(() => connect.abort(), opts.connectTimeoutMs) : undefined;
    const signals = [timeout, connect.signal, ...(call.signal ? [call.signal] : [])];
    const signal = AbortSignal.any(signals);
    const payload: Record<string, unknown> = {
      model,
      messages: req.messages,
      max_tokens: req.maxTokens ?? 16_000,
    };
    // Current Claude models reject sampling parameters; open models keep the studio's temperature.
    if (!closed) payload.temperature = req.temperature ?? 0.4;
    const asJson = jsonMode() && !jsonRefused;
    if (asJson) payload.response_format = { type: "json_object" };
    if (call.stream) {
      payload.stream = true;
      payload.stream_options = { include_usage: true };
    }
    let res: Response;
    try {
      res = await doFetch(`${nexusBaseUrl()}/chat/completions`, {
        method: "POST",
        headers: requestHeaders(),
        body: JSON.stringify(payload),
        signal,
      });
    } catch (err) {
      if (call.signal?.aborted) throw new ProviderError("The request was cancelled.", false, undefined, "cancelled");
      if (timeout.aborted || connect.signal.aborted) throw new ProviderError("Nexus did not answer in time.", true, undefined, "timeout");
      throw new ProviderError(`Nexus could not be reached${err instanceof Error && err.message ? ` (${err.message.slice(0, 80)})` : ""}.`, true, undefined, "network");
    } finally {
      clearTimeout(connectTimer);
    }
    if (!res.ok) {
      const retryable = res.status === 429 || res.status >= 500;
      let detail = "";
      try {
        const j = (await res.json()) as { error?: { message?: string } | string };
        detail = typeof j.error === "string" ? j.error : (j.error?.message ?? "");
      } catch {
        /* no body */
      }
      if (asJson && res.status === 400 && /response_format|json/i.test(detail)) {
        // The served model rejects response_format: ask again without it (the prompt still asks for JSON).
        jsonRefused = true;
        return once(req, call, model);
      }
      // 401/402 are about the key or the subscription, which Auto shares: no second ask. (403 may be per model.)
      if (model !== "auto" && res.status >= 400 && res.status < 500 && ![401, 402, 429].includes(res.status)) {
        // A named model refused the request (no_credential, unknown model, bad parameter): ask Auto once.
        const second = await once(req, call, "auto");
        second.meta.ms = Math.round(performance.now() - started);
        second.meta.fallbackFrom = model;
        return second;
      }
      // The provider's message never carries our key; keep it short anyway.
      const err = new ProviderError(`Nexus answered ${res.status}${detail ? `: ${detail.slice(0, 160)}` : ""}.`, retryable, res.status, "http");
      (err as ProviderError & { retryAfter?: number }).retryAfter = retryAfterMs(res, backoff);
      throw err;
    }
    try {
      if (call.stream && res.body) {
        const { body, text } = await readSse(res.body, call.onDelta);
        return { text, meta: meta(body, Math.round(performance.now() - started)) };
      }
      const body = (await res.json()) as CompletionBody;
      const text = body.choices?.[0]?.message?.content ?? "";
      return { text: text ?? "", meta: meta(body, Math.round(performance.now() - started)) };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      if (call.signal?.aborted) throw new ProviderError("The request was cancelled.", false, undefined, "cancelled");
      if (timeout.aborted) throw new ProviderError("Nexus did not finish in time.", true, undefined, "timeout");
      throw new ProviderError("Nexus sent an answer that could not be read.", true, undefined, "unreadable");
    }
  }

  return {
    name: "nexus",
    async complete(req, call = {}) {
      const started = performance.now();
      try {
        return await once(req, call);
      } catch (err) {
        if (!(err instanceof ProviderError) || !err.retryable || call.signal?.aborted || opts.retry === false) throw err;
        await sleep((err as ProviderError & { retryAfter?: number }).retryAfter ?? backoff, call.signal);
        const second = await once(req, call);
        // The receipt measures the whole piece of work, including the failed try.
        second.meta.ms = Math.round(performance.now() - started);
        return second;
      }
    },
  };
}
