import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runWork } from "./departments/run";
import { ANTHROPIC_VERSION } from "./providers/anthropic";
import {
  anthropicMeta,
  breakerState,
  classify,
  createAnthropicProvider,
  createNexusProvider,
  createResilientProvider,
  getProvider,
  providerHealth,
  ProviderError,
  readMessageStream,
  resetBreaker,
  resetProbeCache,
  toMessagesPayload,
  type ChatRequest,
} from "./providers";

const REQ: ChatRequest = {
  department: "drawing",
  messages: [
    { role: "system", content: "You draw." },
    { role: "user", content: "Draw a founder." },
  ],
  temperature: 0.4,
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const MSG = {
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: "claude-sonnet-5-5",
  content: [
    { type: "thinking", thinking: "" },
    { type: "text", text: '{"a":' },
    { type: "text", text: "1}" },
  ],
  stop_reason: "end_turn",
  usage: { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 4000, cache_creation_input_tokens: 0 },
};

const NEXUS_OK = {
  model: "glm-5p3",
  choices: [{ message: { content: '{"a":1}' }, finish_reason: "stop" }],
  usage: { prompt_tokens: 100, completion_tokens: 50, cost: 0.001 },
};

function sse(events: unknown[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) {
      for (const e of events) c.enqueue(enc.encode(`event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`));
      c.close();
    },
  });
}

const KEYS = ["FIREWORKS_API_KEY", "ANTHROPIC_API_KEY", "STUDIO_FALLBACK", "STUDIO_PROVIDER", "NEXUS_COOLDOWN_MS", "ANTHROPIC_MODEL", "ANTHROPIC_EFFORT", "NEXUS_MODEL_DRAWING", "STUDIO_DEBUG"];
const saved: Record<string, string | undefined> = {};
beforeEach(() => {
  for (const k of KEYS) saved[k] = process.env[k];
  for (const k of KEYS) delete process.env[k];
  process.env.FIREWORKS_API_KEY = "fw-test";
  process.env.ANTHROPIC_API_KEY = "ant-test";
  resetBreaker();
  resetProbeCache();
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetBreaker();
  vi.useRealTimers();
});

const asFetch = (f: unknown) => f as typeof fetch;
type Mocked = { mock: { calls: unknown[][] } };
const callOf = (f: unknown, i: number) => (f as Mocked).mock.calls[i];
const sentBody = (f: unknown, i: number) => JSON.parse((callOf(f, i)[1] as RequestInit).body as string) as Record<string, unknown>;
const sentHeaders = (f: unknown, i: number) => (callOf(f, i)[1] as RequestInit).headers as Record<string, string>;

/** MSG as the API sends it: JSON, or the same message as SSE events when the request streams. */
function anthropicAnswer(init?: RequestInit): Response {
  const body = JSON.parse((init?.body as string) ?? "{}") as { stream?: boolean };
  if (!body.stream) return json(MSG);
  const { content, usage, stop_reason, ...rest } = MSG;
  const text = content.filter((c) => c.type === "text").map((c) => c.text).join("");
  return new Response(
    sse([
      { type: "message_start", message: { ...rest, content: [], usage: { ...usage, output_tokens: 1 } } },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
      { type: "message_delta", delta: { stop_reason }, usage: { output_tokens: usage.output_tokens } },
      { type: "message_stop" },
    ]),
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );
}

/** Nexus answers with `nexus`; Anthropic answers MSG. Returns both fetch mocks and the composed provider. */
function rig(nexus: () => Promise<Response>) {
  const nf = vi.fn(nexus);
  const af = vi.fn(async (_url: string, init?: RequestInit) => anthropicAnswer(init));
  const p = createResilientProvider(createNexusProvider({ fetch: asFetch(nf), retry: false, backoffMs: 1 }), createAnthropicProvider({ fetch: asFetch(af), backoffMs: 1 }));
  return { nf, af, p };
}

describe("anthropic provider: request mapping", () => {
  it("puts system messages in a cached system block, keeps user/assistant turns, and sends no temperature", () => {
    const req: ChatRequest = {
      ...REQ,
      messages: [...REQ.messages, { role: "assistant", content: "bad" }, { role: "user", content: "fix it" }],
      maxTokens: 9000,
    };
    const p = toMessagesPayload(req, "claude-sonnet-5-5", false);
    expect(p.model).toBe("claude-sonnet-5-5");
    expect(p.max_tokens).toBe(9000);
    expect(p.system).toEqual([{ type: "text", text: "You draw.", cache_control: { type: "ephemeral" } }]);
    expect(p.messages).toEqual([
      { role: "user", content: "Draw a founder." },
      { role: "assistant", content: "bad" },
      { role: "user", content: "fix it" },
    ]);
    expect(p).not.toHaveProperty("temperature");
    expect(p).not.toHaveProperty("thinking");
    expect(p.fallbacks).toBe("default");
    expect(p).not.toHaveProperty("stream");
  });

  it("sets stream and a larger default budget when streaming, and the effort when ANTHROPIC_EFFORT is valid", () => {
    process.env.ANTHROPIC_EFFORT = "medium";
    const p = toMessagesPayload({ ...REQ }, "claude-sonnet-5-5", true);
    expect(p.stream).toBe(true);
    expect(p.max_tokens).toBe(32_000);
    expect(p.output_config).toEqual({ effort: "medium" });
    process.env.ANTHROPIC_EFFORT = "turbo";
    expect(toMessagesPayload({ ...REQ }, "m", false)).not.toHaveProperty("output_config");
  });

  it("calls /v1/messages with the key, version and fallback beta headers", async () => {
    const f = vi.fn(async () => json(MSG));
    await createAnthropicProvider({ fetch: asFetch(f) }).complete(REQ);
    expect(callOf(f, 0)[0]).toBe("https://api.anthropic.com/v1/messages");
    const h = sentHeaders(f, 0);
    expect(h["x-api-key"]).toBe("ant-test");
    expect(h["anthropic-version"]).toBe(ANTHROPIC_VERSION);
    expect(h["anthropic-beta"]).toBe("server-side-fallback-2026-07-01");
    expect(sentBody(f, 0).model).toBe("claude-sonnet-5-5");
  });

  it("honours ANTHROPIC_MODEL", async () => {
    process.env.ANTHROPIC_MODEL = "claude-opus-5-5";
    const f = vi.fn(async () => json({ ...MSG, model: "claude-opus-5-5" }));
    const r = await createAnthropicProvider({ fetch: asFetch(f) }).complete(REQ);
    expect(sentBody(f, 0).model).toBe("claude-opus-5-5");
    expect(r.meta.model).toBe("claude-opus-5-5");
  });
});

describe("anthropic provider: response and usage mapping", () => {
  it("joins text blocks, skips thinking, and maps usage and cost at Sonnet 5.5 list prices", async () => {
    const f = vi.fn(async () => json(MSG));
    const r = await createAnthropicProvider({ fetch: asFetch(f) }).complete(REQ);
    expect(r.text).toBe('{"a":1}');
    // inputTokens counts every prompt token; the cached part at $0.10/M, fresh at $2/M, output at $10/M.
    expect(r.meta).toMatchObject({ provider: "anthropic", model: "claude-sonnet-5-5", inputTokens: 5000, cachedInputTokens: 4000, outputTokens: 500 });
    expect(r.meta.cost).toBeCloseTo((1000 * 2 + 4000 * 0.1 + 500 * 10) / 1e6, 10);
  });

  it("bills cache writes at 1.25x the input rate", () => {
    const m = anthropicMeta({ model: "claude-sonnet-5-5", usage: { input_tokens: 10, output_tokens: 0, cache_creation_input_tokens: 1000 } }, "x", 1);
    expect(m.inputTokens).toBe(1010);
    expect(m.cachedInputTokens).toBeUndefined();
    expect(m.cost).toBeCloseTo((10 * 2 + 1000 * 2.5) / 1e6, 10);
  });

  it("reads a streamed answer: text deltas, model from message_start, cumulative usage from message_delta", async () => {
    const deltas: string[] = [];
    const { body, text } = await readMessageStream(
      sse([
        { type: "message_start", message: { model: "claude-sonnet-5-5", usage: { input_tokens: 300, output_tokens: 1, cache_read_input_tokens: 700 } } },
        { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "" } },
        { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: '{"a"' } },
        { type: "ping" },
        { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: ":1}" } },
        { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 42 } },
        { type: "message_stop" },
      ]),
      (d) => deltas.push(d),
    );
    expect(text).toBe('{"a":1}');
    expect(deltas).toEqual(['{"a"', ":1}"]);
    expect(anthropicMeta(body, "x", 5)).toMatchObject({ model: "claude-sonnet-5-5", inputTokens: 1000, cachedInputTokens: 700, outputTokens: 42 });
  });

  it("streams through complete({stream:true})", async () => {
    const f = vi.fn(async () =>
      new Response(
        sse([
          { type: "message_start", message: { model: "claude-sonnet-5-5", usage: { input_tokens: 10, output_tokens: 1 } } },
          { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "{}" } },
          { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 3 } },
        ]),
        { status: 200, headers: { "content-type": "text/event-stream" } },
      ),
    );
    const r = await createAnthropicProvider({ fetch: asFetch(f) }).complete(REQ, { stream: true });
    expect(sentBody(f, 0).stream).toBe(true);
    expect(r.text).toBe("{}");
    expect(r.meta).toMatchObject({ provider: "anthropic", inputTokens: 10, outputTokens: 3 });
  });

  it("names the model that finished when a refusal fallback switched models mid-stream", async () => {
    const { body } = await readMessageStream(
      sse([
        { type: "message_start", message: { model: "claude-sonnet-5-5", usage: { input_tokens: 1, output_tokens: 1 } } },
        { type: "content_block_start", index: 0, content_block: { type: "fallback", from: { model: "claude-sonnet-5-5" }, to: { model: "claude-sonnet-5" } } },
      ]),
    );
    expect(body.model).toBe("claude-sonnet-5");
  });

  it("turns a refusal into a non-retryable error", async () => {
    const f = vi.fn(async () => json({ ...MSG, stop_reason: "refusal", content: [] }));
    await expect(createAnthropicProvider({ fetch: asFetch(f) }).complete(REQ)).rejects.toMatchObject({ retryable: false, message: /declined/ });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("retries once on 529 overloaded, never on 400, and keeps the key out of errors", async () => {
    const f = vi.fn().mockResolvedValueOnce(json({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }, 529)).mockResolvedValueOnce(json(MSG));
    await expect(createAnthropicProvider({ fetch: asFetch(f), backoffMs: 1 }).complete(REQ)).resolves.toMatchObject({ text: '{"a":1}' });
    expect(f).toHaveBeenCalledTimes(2);
    const g = vi.fn(async () => json({ type: "error", error: { type: "invalid_request_error", message: "bad" } }, 400));
    const err = await createAnthropicProvider({ fetch: asFetch(g), backoffMs: 1 }).complete(REQ).catch((e: unknown) => e);
    expect(g).toHaveBeenCalledTimes(1);
    expect(err).toBeInstanceOf(ProviderError);
    expect(String((err as Error).message)).not.toContain("ant-test");
  });

  it("fails clearly without a key and makes no call", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const f = vi.fn();
    await expect(createAnthropicProvider({ fetch: asFetch(f) }).complete(REQ)).rejects.toMatchObject({ kind: "config" });
    expect(f).not.toHaveBeenCalled();
  });
});

describe("nexus → anthropic fallback", () => {
  it("serves from Nexus when Nexus answers, without touching Anthropic", async () => {
    const { af, p } = rig(async () => json(NEXUS_OK));
    const r = await p.complete(REQ);
    expect(r.meta).toMatchObject({ provider: "nexus", model: "glm-5p3" });
    expect(r.meta.failoverFrom).toBeUndefined();
    expect(af).not.toHaveBeenCalled();
  });

  for (const status of [401, 402, 403, 404, 500, 502, 503, 429]) {
    it(`falls back on Nexus ${status} and records why`, async () => {
      const { nf, af, p } = rig(async () => json({ error: { message: "nope" } }, status));
      const r = await p.complete(REQ);
      expect(nf).toHaveBeenCalledTimes(1);
      expect(af).toHaveBeenCalledTimes(1);
      expect(r.text).toBe('{"a":1}');
      expect(r.meta).toMatchObject({ provider: "anthropic", model: "claude-sonnet-5-5", failoverFrom: "nexus", failoverReason: `Nexus answered ${status}` });
    });
  }

  it("falls back on a network or DNS failure", async () => {
    const { af, p } = rig(async () => {
      throw new TypeError("fetch failed: getaddrinfo ENOTFOUND api.fireworks.ai");
    });
    const r = await p.complete(REQ);
    expect(af).toHaveBeenCalledTimes(1);
    expect(r.meta.failoverReason).toBe("Nexus unreachable");
  });

  it("falls back when Nexus sends no headers in time", async () => {
    const nf = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
    );
    const af = vi.fn(async () => json(MSG));
    const p = createResilientProvider(createNexusProvider({ fetch: asFetch(nf), retry: false, connectTimeoutMs: 20 }), createAnthropicProvider({ fetch: asFetch(af) }));
    const r = await p.complete(REQ);
    expect(r.meta).toMatchObject({ provider: "anthropic", failoverFrom: "nexus", failoverReason: "Nexus timed out" });
  });

  it("falls back when FIREWORKS_API_KEY is missing, without calling Nexus", async () => {
    delete process.env.FIREWORKS_API_KEY;
    const { nf, p } = rig(async () => json(NEXUS_OK));
    const r = await p.complete(REQ);
    expect(nf).not.toHaveBeenCalled();
    expect(r.meta).toMatchObject({ provider: "anthropic", failoverReason: "no Nexus key" });
  });

  it("does not fall back on a 400 (our own bad request) or 422", async () => {
    for (const status of [400, 422]) {
      resetBreaker();
      const { af, p } = rig(async () => json({ error: { message: "max_tokens too large" } }, status));
      await expect(p.complete(REQ)).rejects.toMatchObject({ status });
      expect(af).not.toHaveBeenCalled();
    }
  });

  it("does not fall back when the caller cancels", async () => {
    const ac = new AbortController();
    const { af, p } = rig(async () => {
      ac.abort();
      throw new DOMException("aborted", "AbortError");
    });
    await expect(p.complete(REQ, { signal: ac.signal })).rejects.toMatchObject({ kind: "cancelled" });
    expect(af).not.toHaveBeenCalled();
  });

  it("measures the whole piece of work, failed Nexus try included", async () => {
    const { p } = rig(async () => {
      await new Promise((r) => setTimeout(r, 25));
      return json({}, 401);
    });
    const r = await p.complete(REQ);
    expect(r.meta.ms).toBeGreaterThanOrEqual(20);
  });

  it("does not retry Nexus itself when a fallback is armed (one Nexus request per call)", async () => {
    const { nf } = rig(async () => json({}, 503));
    const { p } = { p: createResilientProvider(createNexusProvider({ fetch: asFetch(nf), retry: false, backoffMs: 1 }), createAnthropicProvider({ fetch: asFetch(vi.fn(async () => json(MSG))) })) };
    await p.complete(REQ);
    expect(nf).toHaveBeenCalledTimes(1);
  });

  it("does not ask Auto again after a named model's 401 (the key is the problem)", async () => {
    process.env.NEXUS_MODEL_DRAWING = "claude-sonnet-5-5";
    const { nf, p } = rig(async () => json({}, 401));
    await p.complete(REQ);
    expect(nf).toHaveBeenCalledTimes(1);
  });
});

describe("circuit breaker", () => {
  it("skips Nexus for the cool-down after an auth failure, then tries it again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { nf, af, p } = rig(async () => json({}, 401));
    await p.complete(REQ);
    expect(breakerState()?.reason).toBe("Nexus answered 401");
    const r2 = await p.complete(REQ);
    const r3 = await p.complete(REQ);
    expect(nf).toHaveBeenCalledTimes(1);
    expect(af).toHaveBeenCalledTimes(3);
    expect(r2.meta.failoverReason).toBe("Nexus answered 401 (paused)");
    expect(r3.meta.failoverFrom).toBe("nexus");
    vi.setSystemTime(Date.now() + 600_001);
    expect(breakerState()).toBeNull();
    await p.complete(REQ);
    expect(nf).toHaveBeenCalledTimes(2);
  });

  it("uses NEXUS_COOLDOWN_MS", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    process.env.NEXUS_COOLDOWN_MS = "5000";
    const { p } = rig(async () => json({}, 402));
    await p.complete(REQ);
    vi.setSystemTime(Date.now() + 4000);
    expect(breakerState()).not.toBeNull();
    vi.setSystemTime(Date.now() + 1500);
    expect(breakerState()).toBeNull();
  });

  it("pauses at most a minute after a transient failure, and not at all after a missing key", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { p } = rig(async () => json({}, 503));
    await p.complete(REQ);
    const open = breakerState();
    expect(open).not.toBeNull();
    expect(open!.until - Date.now()).toBeLessThanOrEqual(60_000);
    resetBreaker();
    delete process.env.FIREWORKS_API_KEY;
    await rig(async () => json(NEXUS_OK)).p.complete(REQ);
    expect(breakerState()).toBeNull();
  });

  it("classify: the fallback decision per failure", () => {
    expect(classify(new ProviderError("x", false, 401, "http"))).toMatchObject({ fallback: true, cooldownMs: 600_000 });
    expect(classify(new ProviderError("x", false, 400, "http"))).toMatchObject({ fallback: false });
    expect(classify(new ProviderError("x", true, 500, "http"))).toMatchObject({ fallback: true, cooldownMs: 60_000 });
    expect(classify(new ProviderError("x", true, undefined, "timeout"))).toMatchObject({ fallback: true });
    expect(classify(new ProviderError("x", false, undefined, "cancelled"))).toMatchObject({ fallback: false });
  });
});

describe("routing configuration", () => {
  it("STUDIO_FALLBACK=off keeps the Nexus error and never calls Anthropic", async () => {
    process.env.STUDIO_FALLBACK = "off";
    const original = globalThis.fetch;
    const f = vi.fn(async (url: string) => (String(url).includes("anthropic") ? json(MSG) : json({ error: { message: "expired" } }, 401)));
    globalThis.fetch = asFetch(f);
    try {
      await expect(getProvider("nexus").complete(REQ)).rejects.toMatchObject({ status: 401 });
      expect(f.mock.calls.every(([u]) => !String(u).includes("anthropic"))).toBe(true);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("falls back by default when ANTHROPIC_API_KEY is set; STUDIO_PROVIDER=anthropic goes direct", async () => {
    const original = globalThis.fetch;
    const f = vi.fn(async (url: string) => (String(url).includes("anthropic") ? json(MSG) : json({}, 401)));
    globalThis.fetch = asFetch(f);
    try {
      const r = await getProvider("nexus").complete(REQ);
      expect(r.meta).toMatchObject({ provider: "anthropic", failoverFrom: "nexus" });
      f.mockClear();
      const d = await getProvider("anthropic").complete(REQ);
      expect(d.meta.provider).toBe("anthropic");
      expect(d.meta.failoverFrom).toBeUndefined();
      expect(f).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("receipts carry the route, the failover and the cost", async () => {
    const { p } = rig(async () => json({}, 402));
    const { receipt } = await runWork({ department: "drawing", system: "s", user: "u", check: (v) => ({ value: v, errors: [] }) }, { provider: p });
    expect(receipt).toMatchObject({ provider: "anthropic", model: "claude-sonnet-5-5", failoverFrom: "nexus", failoverReason: "Nexus answered 402", attempts: 1, inputTokens: 5000, cachedInputTokens: 4000 });
    expect(receipt.cost).toBeGreaterThan(0);
  });
});

describe("health", () => {
  const probe = (nexus: number, anthropic: number) => vi.fn(async (url: string) => (url.includes("anthropic") ? anthropic : nexus));

  it("is ready with Nexus primary when Nexus answers", async () => {
    const h = await providerHealth("nexus", probe(200, 200));
    expect(h).toMatchObject({ provider: "nexus", ready: true, fallback: "anthropic", routes: { nexus: { ok: true }, anthropic: { ok: true } } });
  });

  it("is ready with Anthropic primary when Nexus is down but Anthropic works", async () => {
    const h = await providerHealth("nexus", probe(401, 200));
    expect(h).toMatchObject({ provider: "anthropic", ready: true, routes: { nexus: { ok: false, status: 401 } } });
  });

  it("is not ready when Nexus is down and the fallback is off", async () => {
    process.env.STUDIO_FALLBACK = "off";
    const h = await providerHealth("nexus", probe(0, 200));
    expect(h).toMatchObject({ provider: "nexus", ready: false });
    expect(h.fallback).toBeUndefined();
  });

  it("reports Anthropic primary while the breaker is open", async () => {
    await rig(async () => json({}, 401)).p.complete(REQ);
    const h = await providerHealth("nexus", probe(200, 200));
    expect(h.provider).toBe("anthropic");
    expect(h.nexusPausedUntil).toBeTruthy();
  });

  it("STUDIO_PROVIDER=anthropic reports the direct route", async () => {
    const h = await providerHealth("anthropic", probe(0, 200));
    expect(h).toMatchObject({ provider: "anthropic", ready: true });
  });
});
