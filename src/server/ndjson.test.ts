import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { Receipt } from "@/studio/contract";
import { DepartmentError } from "./departments/run";
import { badRequest, decodeEvents, encodeEvent, NDJSON_HEADERS, ndjsonResponse, readBody, toErrorEvent } from "./ndjson";
import { ProviderError } from "./providers";

const text = (u: Uint8Array) => new TextDecoder().decode(u);

const RECEIPT: Receipt = {
  id: "r1",
  department: "notes",
  provider: "replay",
  model: "test-fixture",
  ms: 5,
  inputTokens: 1,
  outputTokens: 2,
  attempts: 2,
  at: "2026-01-01T00:00:00.000Z",
};

afterEach(() => vi.restoreAllMocks());

describe("encodeEvent / decodeEvents", () => {
  it("is exactly one line ending in a newline, even with newlines in strings", () => {
    const s = text(encodeEvent({ type: "title", title: "line one\nline two\r\nthree" }));
    expect(s.endsWith("\n")).toBe(true);
    expect(s.slice(0, -1)).not.toContain("\n");
    expect(s.split("\n")).toHaveLength(2);
  });

  it("round-trips a sequence of events, including unicode and U+2028", () => {
    const events = [{ type: "title", title: "A\nB" }, { type: "x", s: "é —   \"quoted\"" }, { type: "done" }];
    const body = events.map((e) => text(encodeEvent(e))).join("");
    expect(decodeEvents(body)).toEqual(events);
  });

  it("decodeEvents ignores blank lines and throws on junk", () => {
    expect(decodeEvents('\n{"a":1}\n\n  \n{"b":2}\n')).toEqual([{ a: 1 }, { b: 2 }]);
    expect(() => decodeEvents("not json\n")).toThrow();
    expect(decodeEvents("")).toEqual([]);
  });
});

describe("toErrorEvent", () => {
  it("keeps only the first line and caps the length for known errors", () => {
    const e = toErrorEvent(new DepartmentError("First line\n    at secret (/srv/app/file.ts:1:1)", false));
    expect(e).toEqual({ type: "error", message: "First line", retryable: false });
    expect(toErrorEvent(new ProviderError("x".repeat(1000), true)).message).toHaveLength(300);
  });

  it("gives an unknown error the generic message", () => {
    expect(toErrorEvent(new Error("key sk-123 leaked"))).toEqual({ type: "error", message: "Something went wrong on the server.", retryable: true });
    expect(toErrorEvent("a string")).toMatchObject({ retryable: true });
  });
});

describe("ndjsonResponse", () => {
  const read = async (res: Response) => decodeEvents(await res.text());

  it("streams events then exactly one done", async () => {
    const res = ndjsonResponse<unknown>(async (emit) => {
      emit({ type: "title", title: "T" });
      emit({ type: "receipt", receipt: RECEIPT });
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe(NDJSON_HEADERS["content-type"]);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const events = await read(res);
    expect(events).toEqual([{ type: "title", title: "T" }, { type: "receipt", receipt: RECEIPT }, { type: "done" }]);
  });

  it("sends only done when the work emits nothing", async () => {
    expect(await read(ndjsonResponse(async () => {}))).toEqual([{ type: "done" }]);
  });

  it("emits events in order when the work awaits between them", async () => {
    const res = ndjsonResponse<unknown>(async (emit) => {
      for (let i = 0; i < 5; i++) {
        await new Promise((r) => setTimeout(r, 1));
        emit({ type: "n", i });
      }
    });
    const events = (await read(res)) as { type: string; i?: number }[];
    expect(events.map((e) => e.i)).toEqual([0, 1, 2, 3, 4, undefined]);
    expect(events.filter((e) => e.type === "done")).toHaveLength(1);
  });

  it("turns a DepartmentError into an error event with its receipt first, no stack text", async () => {
    const res = ndjsonResponse(async () => {
      throw new DepartmentError("The drawing department did not produce a valid result.\n    at runWork (/app/run.ts:99:9)", true, RECEIPT);
    });
    const events = await read(res);
    expect(events).toEqual([
      { type: "receipt", receipt: RECEIPT },
      { type: "error", message: "The drawing department did not produce a valid result.", retryable: true },
      { type: "done" },
    ]);
    expect(JSON.stringify(events)).not.toMatch(/\bat \w+ \(|\.ts:\d/);
  });

  it("keeps retryable false from a DepartmentError", async () => {
    const events = await read(ndjsonResponse(async () => { throw new DepartmentError("No.", false); }));
    expect(events[0]).toEqual({ type: "error", message: "No.", retryable: false });
  });

  it("turns a ProviderError into an error event", async () => {
    const events = await read(ndjsonResponse(async () => { throw new ProviderError("Nexus answered 503.", true, 503); }));
    expect(events).toEqual([{ type: "error", message: "Nexus answered 503.", retryable: true }, { type: "done" }]);
  });

  it("does not leak a generic error's message or stack, and logs it server-side", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const err = new Error("secret FIREWORKS_API_KEY=abc123 at /Users/someone/app.ts");
    const events = await read(ndjsonResponse(async () => { throw err; }));
    expect(events).toEqual([{ type: "error", message: "Something went wrong on the server.", retryable: true }, { type: "done" }]);
    expect(JSON.stringify(events)).not.toMatch(/abc123|Users|stack/);
    expect(spy).toHaveBeenCalled();
  });

  it("keeps events emitted before the failure", async () => {
    const res = ndjsonResponse<unknown>(async (emit) => {
      emit({ type: "title", title: "T" });
      throw new DepartmentError("Stopped.", true);
    });
    const events = (await read(res)) as { type: string }[];
    expect(events.map((e) => e.type)).toEqual(["title", "error", "done"]);
  });

  it("passes an abort signal to the work and stays quiet after the caller aborts", async () => {
    const ac = new AbortController();
    let seen: AbortSignal | undefined;
    const res = ndjsonResponse<unknown>(async (emit, signal) => {
      seen = signal;
      ac.abort();
      await Promise.resolve();
      emit({ type: "late" });
      throw new DepartmentError("cancelled", true);
    }, ac.signal);
    const events = (await read(res)) as { type: string }[];
    expect(seen?.aborted).toBe(true);
    expect(events.map((e) => e.type)).toEqual(["late", "done"]);
  });
});

describe("badRequest", () => {
  it("is status 400 with an error event then done", async () => {
    const res = badRequest("The script is empty.");
    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toBe(NDJSON_HEADERS["content-type"]);
    expect(decodeEvents(await res.text())).toEqual([{ type: "error", message: "The script is empty.", retryable: false }, { type: "done" }]);
  });
});

describe("readBody", () => {
  const schema = z.object({ script: z.string().min(1, "The script is empty.") });
  const post = (body: string) => new Request("http://localhost/api", { method: "POST", body, headers: { "content-type": "application/json" } });

  it("returns the parsed value", async () => {
    const r = await readBody(post('{"script":"hi"}'), schema);
    expect(r).toEqual({ ok: true, value: { script: "hi" } });
  });

  it("answers 400 for a body that is not JSON", async () => {
    const r = await readBody(post("nope"), schema);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.response.status).toBe(400);
      expect(decodeEvents(await r.response.text())[0]).toMatchObject({ type: "error", message: "The request body is not JSON.", retryable: false });
    }
  });

  it("answers 400 with the first problems for a body that fails the schema", async () => {
    const r = await readBody(post('{"script":""}'), schema);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.response.status).toBe(400);
      const [first] = decodeEvents(await r.response.text()) as { message: string }[];
      expect(first.message).toMatch(/The request is not valid:.*script.*The script is empty/);
    }
  });
});
