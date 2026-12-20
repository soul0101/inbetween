/**
 * Recordings of real Nexus calls, keyed by department + normalised request.
 * `record` calls Nexus and saves each answer; `replay` serves saved answers with their measured numbers.
 * The paths are dynamic, so file tracing skips them; next.config.ts ships fixtures/replay* with the routes.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { CallOptions, ChatRequest, ChatResult, Provider } from "./types";
import { ProviderError } from "./types";

export interface Recording {
  key: string;
  department: string;
  recordedAt: string;
  /** First characters of the last user message, to recognise the file. */
  hint: string;
  result: ChatResult;
}

export function defaultReplayDir(): string {
  return process.env.STUDIO_REPLAY_DIR?.trim() || path.join(process.cwd(), "fixtures", "replay");
}

const norm = (s: string) => s.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{2,}/g, "\n").trim();

export function recordingKey(req: ChatRequest): string {
  const basis =
    req.replayKey !== undefined
      ? JSON.stringify({ d: req.department, k: req.replayKey, a: req.attempt ?? 1 })
      : JSON.stringify({ d: req.department, m: req.messages.map((m) => [m.role, norm(m.content)]) });
  return createHash("sha256").update(basis).digest("hex").slice(0, 20);
}

const fileFor = (dir: string, req: ChatRequest, key: string) => path.join(dir, `${req.department}-${key}.json`);

/** Recording files read or written in this process (lets the evidence script prune stale ones). */
export const usedRecordings = new Set<string>();

export interface ReplayOptions {
  /** Wait as long as the recorded call took before answering, so a replayed run keeps its real pace. */
  paced?: boolean;
  /** Shown when a request has no recording. */
  missing?: string;
}

/** Resolves after `ms`, or rejects as soon as `signal` aborts. */
function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new ProviderError("The request was cancelled.", false));
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new ProviderError("The request was cancelled.", false));
    });
  });
}

export function createReplayProvider(dir = defaultReplayDir(), opts: ReplayOptions = {}): Provider {
  return {
    name: "replay",
    async complete(req: ChatRequest, call?: CallOptions): Promise<ChatResult> {
      const key = recordingKey(req);
      const file = fileFor(dir, req, key);
      if (!existsSync(/*turbopackIgnore: true*/ file)) throw new ProviderError(opts.missing ?? `No recording for this ${req.department} request. Record it with STUDIO_PROVIDER=record.`, false);
      usedRecordings.add(path.resolve(file));
      const rec = JSON.parse(readFileSync(/*turbopackIgnore: true*/ file, "utf8")) as Recording;
      if (opts.paced) await wait(rec.result.meta.ms, call?.signal);
      return { text: rec.result.text, meta: { ...rec.result.meta, provider: "replay" } };
    },
  };
}

/** `reuse`: serve an existing recording instead of calling again (for iterating on prompts). */
export function createRecordProvider(live: Provider, dir = defaultReplayDir(), reuse = process.env.STUDIO_RECORD_REUSE === "1"): Provider {
  const replay = createReplayProvider(dir);
  return {
    name: "record",
    async complete(req: ChatRequest, opts?: CallOptions): Promise<ChatResult> {
      if (reuse && existsSync(/*turbopackIgnore: true*/ fileFor(dir, req, recordingKey(req)))) return replay.complete(req);
      const result = await live.complete(req, opts);
      const key = recordingKey(req);
      mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
      const last = [...req.messages].reverse().find((m) => m.role === "user");
      const rec: Recording = {
        key,
        department: req.department,
        recordedAt: new Date().toISOString(),
        hint: (last?.content ?? "").slice(0, 120),
        result,
      };
      writeFileSync(/*turbopackIgnore: true*/ fileFor(dir, req, key), JSON.stringify(rec, null, 2));
      usedRecordings.add(path.resolve(fileFor(dir, req, key)));
      return result;
    },
  };
}

export function countRecordings(dir = defaultReplayDir()): number {
  try {
    return readdirSync(/*turbopackIgnore: true*/ dir).filter((f) => f.endsWith(".json")).length;
  } catch {
    return 0;
  }
}
