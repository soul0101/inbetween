/**
 * The real backend: POST JSON to /api/studio/<name>, read newline-delimited JSON events back.
 */
import type { Backend } from "../contract";

export class BackendError extends Error {
  retryable: boolean;
  /** The live studio is busy or closed; the samples still play. */
  samples: boolean;
  constructor(message: string, retryable: boolean, samples = false) {
    super(message);
    this.name = "BackendError";
    this.retryable = retryable;
    this.samples = samples;
  }
}

const REPLAY_KEY = "inbetween.replay";
let replaying: string | null | undefined;

/** The sample whose recorded run this tab is replaying, if any (kept for the tab's session). */
export function replaySample(): string | null {
  if (replaying === undefined) {
    try {
      replaying = typeof window !== "undefined" ? window.sessionStorage.getItem(REPLAY_KEY) : null;
    } catch {
      replaying = null;
    }
  }
  return replaying;
}

/** Start (an id) or stop (null) replaying a sample's recorded run instead of calling Nexus live. */
export function setReplaySample(id: string | null): void {
  replaying = id;
  try {
    if (id) window.sessionStorage.setItem(REPLAY_KEY, id);
    else window.sessionStorage.removeItem(REPLAY_KEY);
  } catch {
    // storage may be unavailable; the module value still applies
  }
}

export function isAbortError(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { name?: unknown }).name === "AbortError";
}

function statusRetryable(status: number): boolean {
  return status === 404 || status === 408 || status === 429 || status >= 500;
}

function statusMessage(status: number): string {
  if (status === 404) return "The studio server is not set up yet";
  if (status === 408) return "The server took too long to answer";
  if (status === 429) return "The server is busy, try again in a moment";
  if (status >= 500) return "The server ran into a problem";
  return `The server refused the request (${status})`;
}

/** Pulls a one-line message out of an error body, if the server sent one, and whether it points to the samples. */
async function bodyMessage(res: Response): Promise<{ message: string | null; samples: boolean }> {
  try {
    const text = await res.text();
    const parsed = JSON.parse(text) as { message?: unknown; error?: unknown; samples?: unknown };
    const m = typeof parsed.message === "string" ? parsed.message : typeof parsed.error === "string" ? parsed.error : null;
    return { message: m ? m.split("\n")[0].trim() || null : null, samples: parsed.samples === true };
  } catch {
    return { message: null, samples: false };
  }
}

async function stream<E extends { type: string }>(url: string, body: unknown, on: (e: E) => void, signal?: AbortSignal): Promise<void> {
  let res: Response;
  try {
    const headers: Record<string, string> = { "content-type": "application/json" };
    const replay = replaySample();
    if (replay) headers["x-studio-replay"] = replay;
    res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal });
  } catch (e) {
    if (isAbortError(e)) throw e;
    throw new BackendError("Could not reach the studio server", true);
  }
  if (!res.ok) {
    const retryable = statusRetryable(res.status);
    const fromBody = res.status === 404 ? { message: null, samples: false } : await bodyMessage(res);
    throw new BackendError(fromBody.message ?? statusMessage(res.status), retryable && !fromBody.samples, fromBody.samples);
  }
  if (!res.body) throw new BackendError("The server sent nothing back", true);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  /** Handles one line; returns true when the stream is done. */
  const handle = (line: string): boolean => {
    const trimmed = line.trim();
    if (!trimmed) return false;
    let event: E;
    try {
      event = JSON.parse(trimmed) as E;
    } catch {
      throw new BackendError("The server sent something unreadable", true);
    }
    on(event);
    if (event.type === "error") {
      const e = event as unknown as { message?: unknown; retryable?: unknown };
      throw new BackendError(typeof e.message === "string" ? e.message : "Something went wrong", e.retryable !== false);
    }
    return event.type === "done";
  };

  try {
    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch (e) {
        if (isAbortError(e)) throw e;
        throw new BackendError("The connection was lost", true);
      }
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      let nl = buffer.indexOf("\n");
      while (nl >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (handle(line)) return;
        nl = buffer.indexOf("\n");
      }
    }
    buffer += decoder.decode();
    if (handle(buffer)) return;
    throw new BackendError("The connection closed early", true);
  } finally {
    reader.cancel().catch(() => {});
  }
}

export function createHttpBackend(base = "/api/studio"): Backend {
  const url = (name: string) => `${base.replace(/\/$/, "")}/${name}`;
  return {
    breakdown: (req, on, signal) => stream(url("breakdown"), req, on, signal),
    draw: (req, on, signal) => stream(url("draw"), req, on, signal),
    animate: (req, on, signal) => stream(url("animate"), req, on, signal),
    note: (req, on, signal) => stream(url("note"), req, on, signal),
  };
}
