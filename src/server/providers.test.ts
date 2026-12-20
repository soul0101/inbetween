import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanTmpDirs, fakeProvider, tmpRecordingDir } from "./__fixtures__/helpers";
import { createNexusProvider, createRecordProvider, createReplayProvider, countRecordings, ProviderError, readSse, recordingKey, type ChatRequest } from "./providers";

const REQ: ChatRequest = {
  department: "drawing",
  messages: [
    { role: "system", content: "You draw." },
    { role: "user", content: "Draw a founder." },
  ],
};

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const OK_BODY = {
  model: "accounts/fireworks/models/served-one",
  choices: [{ message: { content: '{"a":1}' }, finish_reason: "stop" }],
  usage: { prompt_tokens: 120, completion_tokens: 45, cost: 0.0031, completion_tokens_details: { reasoning_tokens: 7 } },
};

function sseStream(chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(ch));
      c.close();
    },
  });
}
const data = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;

const saved: Record<string, string | undefined> = {};
beforeEach(() => {
  for (const k of ["FIREWORKS_API_KEY", "NEXUS_BASE_URL", "NEXUS_JSON_MODE", "NEXUS_MODEL_DRAWING"]) saved[k] = process.env[k];
  process.env.FIREWORKS_API_KEY = "test-key";
  delete process.env.NEXUS_BASE_URL;
  delete process.env.NEXUS_JSON_MODE;
  delete process.env.NEXUS_MODEL_DRAWING;
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});
afterAll(cleanTmpDirs);

describe("nexus provider, non-streaming", () => {
  it("parses model, usage, cost and text", async () => {
    const fetch = vi.fn(async () => json(OK_BODY));
    const p = createNexusProvider({ fetch: fetch as unknown as typeof globalThis.fetch, backoffMs: 1 });
    const r = await p.complete(REQ);
    expect(r.text).toBe('{"a":1}');
    expect(r.meta).toMatchObject({ provider: "nexus", model: "accounts/fireworks/models/served-one", inputTokens: 120, outputTokens: 45, cost: 0.0031, reasoningTokens: 7 });
    expect(r.meta.ms).toBeGreaterThanOrEqual(0);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("sends the key, model and request body to the chat completions endpoint", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => json(OK_BODY));
    process.env.NEXUS_BASE_URL = "https://example.test/v1/";
    process.env.NEXUS_MODEL_DRAWING = "my-model";
    await createNexusProvider({ fetch: fetch as unknown as typeof globalThis.fetch }).complete({ ...REQ, maxTokens: 99, temperature: 0.1 });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://example.test/v1/chat/completions");
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>).authorization).toBe("Bearer test-key");
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ model: "my-model", messages: REQ.messages, max_tokens: 99, temperature: 0.1 });
    expect(body.stream).toBeUndefined();
    expect(body.response_format).toEqual({ type: "json_object" });
  });

  it("leaves out response_format when NEXUS_JSON_MODE=0, and asks for a JSON object by default", async () => {
    process.env.NEXUS_JSON_MODE = "0";
    const off = vi.fn<typeof globalThis.fetch>(async () => json(OK_BODY));
    await createNexusProvider({ fetch: off as unknown as typeof globalThis.fetch }).complete(REQ);
    expect(JSON.parse(String(off.mock.calls[0][1]?.body)).response_format).toBeUndefined();
    delete process.env.NEXUS_JSON_MODE;
    const fetch = vi.fn<typeof globalThis.fetch>(async () => json(OK_BODY));
    await createNexusProvider({ fetch: fetch as unknown as typeof globalThis.fetch }).complete(REQ);
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body)).response_format).toEqual({ type: "json_object" });
  });

  it("turns null content into an empty string and a missing usage into zeros", async () => {
    const fetch = vi.fn(async () => json({ model: "m", choices: [{ message: { content: null } }] }));
    const r = await createNexusProvider({ fetch: fetch as unknown as typeof globalThis.fetch }).complete(REQ);
    expect(r.text).toBe("");
    expect(r.meta).toMatchObject({ model: "m", inputTokens: 0, outputTokens: 0 });
    expect(r.meta.cost).toBeUndefined();
  });

  it('reports "unknown" when the provider names no model', async () => {
    const fetch = vi.fn(async () => json({ choices: [{ message: { content: "x" } }] }));
    expect((await createNexusProvider({ fetch: fetch as unknown as typeof globalThis.fetch }).complete(REQ)).meta.model).toBe("unknown");
  });

  it.each([429, 503, 500])("retries once on %i and then succeeds", async (status) => {
    const fetch = vi.fn().mockResolvedValueOnce(json({ error: { message: "busy" } }, status)).mockResolvedValueOnce(json(OK_BODY));
    const r = await createNexusProvider({ fetch: fetch as unknown as typeof globalThis.fetch, backoffMs: 1 }).complete(REQ);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(r.text).toBe('{"a":1}');
    expect(r.meta.inputTokens).toBe(120);
  });

  it("retries once after a network failure", async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new TypeError("fetch failed")).mockResolvedValueOnce(json(OK_BODY));
    await createNexusProvider({ fetch: fetch as unknown as typeof globalThis.fetch, backoffMs: 1 }).complete(REQ);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("asks once more without response_format when the served model rejects it", async () => {
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(json({ error: { message: "response_format is not supported" } }, 400))
      .mockResolvedValueOnce(json(OK_BODY));
    const r = await createNexusProvider({ fetch: fetch as unknown as typeof globalThis.fetch, backoffMs: 1 }).complete(REQ);
    expect(r.text).toBeTypeOf("string");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetch.mock.calls[1][1]?.body)).response_format).toBeUndefined();
  });

  it("does not retry a 400", async () => {
    const fetch = vi.fn(async () => json({ error: { message: "bad request body" } }, 400));
    const err = await createNexusProvider({ fetch: fetch as unknown as typeof globalThis.fetch, backoffMs: 1 }).complete(REQ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect((err as ProviderError).retryable).toBe(false);
    expect((err as ProviderError).status).toBe(400);
    expect((err as ProviderError).message).toMatch(/400.*bad request body/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([401, 403, 404])("does not retry %i", async (status) => {
    const fetch = vi.fn(async () => json({ error: "nope" }, status));
    await expect(createNexusProvider({ fetch: fetch as unknown as typeof globalThis.fetch, backoffMs: 1 }).complete(REQ)).rejects.toMatchObject({ retryable: false, status });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("gives up after the second failure with a retryable error", async () => {
    const fetch = vi.fn(async () => json({}, 503));
    const err = await createNexusProvider({ fetch: fetch as unknown as typeof globalThis.fetch, backoffMs: 1 }).complete(REQ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect((err as ProviderError).retryable).toBe(true);
    expect((err as ProviderError).status).toBe(503);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("never puts the key in an error message", async () => {
    const fetch = vi.fn(async () => json({ error: { message: "ok" } }, 500));
    const err = (await createNexusProvider({ fetch: fetch as unknown as typeof globalThis.fetch, backoffMs: 1 }).complete(REQ).catch((e: unknown) => e)) as Error;
    expect(err.message).not.toContain("test-key");
  });

  it("reports an unreadable body as a retryable error", async () => {
    const fetch = vi.fn(async () => new Response("<html>not json</html>", { status: 200 }));
    await expect(createNexusProvider({ fetch: fetch as unknown as typeof globalThis.fetch, backoffMs: 1 }).complete(REQ)).rejects.toMatchObject({ retryable: true });
  });

  it("stops without retrying when the caller aborts", async () => {
    const ac = new AbortController();
    ac.abort();
    const fetch = vi.fn(async () => {
      throw new DOMException("aborted", "AbortError");
    });
    await expect(createNexusProvider({ fetch: fetch as unknown as typeof globalThis.fetch, backoffMs: 1 }).complete(REQ, { signal: ac.signal })).rejects.toMatchObject({ retryable: false });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("includes the failed first try in the measured time", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(json({}, 503)).mockResolvedValueOnce(json(OK_BODY));
    const r = await createNexusProvider({ fetch: fetch as unknown as typeof globalThis.fetch, backoffMs: 30 }).complete(REQ);
    expect(r.meta.ms).toBeGreaterThanOrEqual(25);
  });
});

describe("nexus provider, streaming", () => {
  const chunks = [
    data({ model: "served-model", choices: [{ delta: { content: "Hel" } }] }),
    data({ choices: [{ delta: { content: "lo " } }] }),
    ": keep-alive comment\n\n",
    data({ choices: [{ delta: { content: "world" } }] }),
    data({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 11, completion_tokens: 3, cost: 0.0001 } }),
    "data: [DONE]\n\n",
  ];

  it("readSse joins deltas, keeps the model and the usage, and tolerates arbitrary chunking", async () => {
    const whole = chunks.join("");
    const pieces = whole.match(/[\s\S]{1,7}/g)!;
    const seen: string[] = [];
    const { body, text } = await readSse(sseStream(pieces), (d) => seen.push(d));
    expect(text).toBe("Hello world");
    expect(seen).toEqual(["Hel", "lo ", "world"]);
    expect(body.model).toBe("served-model");
    expect(body.usage).toEqual({ prompt_tokens: 11, completion_tokens: 3, cost: 0.0001 });
  });

  it("readSse skips malformed lines and handles CRLF and a missing final newline", async () => {
    const { text } = await readSse(sseStream(["data: {oops\r\n", 'data: {"choices":[{"delta":{"content":"a"}}]}\r\n', 'data: {"choices":[{"delta":{"content":"b"}}]}']));
    expect(text).toBe("ab");
  });

  it("complete({stream:true}) streams deltas and returns the final meta", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(sseStream(chunks), { status: 200, headers: { "content-type": "text/event-stream" } }));
    const seen: string[] = [];
    const r = await createNexusProvider({ fetch: fetch as unknown as typeof globalThis.fetch }).complete(REQ, { stream: true, onDelta: (d) => seen.push(d) });
    expect(r.text).toBe("Hello world");
    expect(seen.join("")).toBe("Hello world");
    expect(r.meta).toMatchObject({ provider: "nexus", model: "served-model", inputTokens: 11, outputTokens: 3, cost: 0.0001 });
    const body = JSON.parse(String(fetch.mock.calls[0][1]?.body));
    expect(body.stream).toBe(true);
    expect(body.stream_options).toEqual({ include_usage: true });
  });

  it("retries a streaming request that fails before any body", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(json({}, 429)).mockImplementationOnce(async () => new Response(sseStream(chunks), { status: 200 }));
    const r = await createNexusProvider({ fetch: fetch as unknown as typeof globalThis.fetch, backoffMs: 1 }).complete(REQ, { stream: true });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(r.text).toBe("Hello world");
  });
});

describe("recordingKey", () => {
  it("is stable under whitespace differences", () => {
    const a = recordingKey({ department: "notes", messages: [{ role: "user", content: "Give  her\ta red scarf.\n\n\nPlease." }] });
    const b = recordingKey({ department: "notes", messages: [{ role: "user", content: "  Give her a red scarf.\r\nPlease.  " }] });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{20}$/);
  });

  it("changes with department, role or content", () => {
    const base = recordingKey(REQ);
    expect(recordingKey({ ...REQ, department: "notes" })).not.toBe(base);
    expect(recordingKey({ ...REQ, messages: [{ role: "user", content: "Draw a founder." }, REQ.messages[1]] })).not.toBe(base);
    expect(recordingKey({ ...REQ, messages: [REQ.messages[0], { role: "user", content: "Draw a founder!" }] })).not.toBe(base);
  });

  it("ignores temperature and max tokens", () => {
    expect(recordingKey({ ...REQ, temperature: 0.9, maxTokens: 5 })).toBe(recordingKey(REQ));
  });
});

describe("record and replay", () => {
  it("records a file and replays the same text with provider replay", async () => {
    const dir = tmpRecordingDir();
    const live = fakeProvider(["the answer"]);
    const recorded = await createRecordProvider(live, dir).complete(REQ);
    expect(recorded.meta.provider).toBe("nexus");
    const files = readdirSync(dir);
    expect(files).toHaveLength(1);
    expect(files[0]).toBe(`drawing-${recordingKey(REQ)}.json`);
    expect(countRecordings(dir)).toBe(1);
    const rec = JSON.parse(readFileSync(path.join(dir, files[0]), "utf8"));
    expect(rec).toMatchObject({ department: "drawing", hint: "Draw a founder.", key: recordingKey(REQ) });

    const replayed = await createReplayProvider(dir).complete(REQ);
    expect(replayed.text).toBe("the answer");
    expect(replayed.meta).toMatchObject({ provider: "replay", model: "test-fixture", inputTokens: 100, outputTokens: 50, cost: 0.002, ms: 10 });
    expect(live.calls).toHaveLength(1);
  });

  it("replays across whitespace differences in the request", async () => {
    const dir = tmpRecordingDir();
    await createRecordProvider(fakeProvider(["x"]), dir).complete(REQ);
    const spaced: ChatRequest = { ...REQ, messages: REQ.messages.map((m) => ({ ...m, content: `  ${m.content.replace(" ", "   ")}\n\n` })) };
    expect((await createReplayProvider(dir).complete(spaced)).text).toBe("x");
  });

  it("creates the directory if needed", async () => {
    const dir = path.join(tmpRecordingDir(), "nested", "deeper");
    await createRecordProvider(fakeProvider(["x"]), dir).complete(REQ);
    expect(countRecordings(dir)).toBe(1);
  });

  it("throws a non-retryable ProviderError on a miss", async () => {
    const dir = tmpRecordingDir();
    const err = await createReplayProvider(dir).complete(REQ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect((err as ProviderError).retryable).toBe(false);
    expect((err as ProviderError).message).toMatch(/No recording for this drawing request/);
  });

  it("is a miss for a different department even with the same messages", async () => {
    const dir = tmpRecordingDir();
    await createRecordProvider(fakeProvider(["x"]), dir).complete(REQ);
    await expect(createReplayProvider(dir).complete({ ...REQ, department: "notes" })).rejects.toBeInstanceOf(ProviderError);
  });

  it("does not record when the live call fails", async () => {
    const dir = tmpRecordingDir();
    const failing = { name: "nexus" as const, complete: async () => { throw new ProviderError("down", true); } };
    await expect(createRecordProvider(failing, dir).complete(REQ)).rejects.toBeInstanceOf(ProviderError);
    expect(countRecordings(dir)).toBe(0);
  });

  it("countRecordings counts only json files and is 0 for a missing dir", () => {
    const dir = tmpRecordingDir();
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "a.json"), "{}");
    writeFileSync(path.join(dir, "notes.txt"), "x");
    expect(countRecordings(dir)).toBe(1);
    expect(countRecordings(path.join(dir, "missing"))).toBe(0);
  });
});
