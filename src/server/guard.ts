/**
 * Who may spend the owner's keys. Every model-calling route asks `admit` first:
 * - a replay of a sample film (header `x-studio-replay: <id>`) is served from its recordings, free;
 * - STUDIO_LIVE=off refuses live work and points to the samples;
 * - otherwise a per-IP hourly limit applies.
 *
 * The limiter is in memory, so it is per server instance: a light brake against casual abuse,
 * not a guarantee. Put a shared store behind it if the site needs a hard cap.
 */
import path from "node:path";
import { isSampleId, type SampleId } from "@/studio/samples";
import { rateLimits, studioLive } from "./env";
import { createReplayProvider, type Provider } from "./providers";

export type Bucket = "films" | "notes" | "calls";

export const REPLAY_HEADER = "x-studio-replay";

const HOUR = 60 * 60 * 1000;
const hits = new Map<string, number[]>();

export function replayDir(id: SampleId): string {
  return path.join(process.cwd(), "fixtures", id === "demo" ? "replay" : `replay-${id}`);
}

/** The caller's address as the platform reports it; one shared bucket when there is none. */
export function clientIp(req: Request): string {
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}

/** Records one hit; false when the caller is over the limit for the last hour. */
export function take(key: string, limit: number, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < HOUR);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  // Keep the map from growing without bound on a long-lived instance.
  if (hits.size > 10_000) for (const [k, ts] of hits) if (!ts.some((t) => now - t < HOUR)) hits.delete(k);
  return true;
}

export function resetLimits(): void {
  hits.clear();
}

/** A refusal the interface shows as is, with a pointer to the samples. */
function refuse(status: 429 | 503, message: string, retryAfterS?: number): Response {
  return Response.json(
    { message, samples: true },
    { status, headers: { "cache-control": "no-store", ...(retryAfterS ? { "retry-after": String(retryAfterS) } : {}) } },
  );
}

export const BUSY_MESSAGE = "The live studio is busy right now. The sample films play without waiting.";
export const CLOSED_MESSAGE = "The live studio is closed. The sample films still play.";

/** Admits a request to the live studio or to a replay; `provider` is set for replays. */
export function admit(req: Request, bucket: Bucket): { ok: true; provider?: Provider } | { ok: false; response: Response } {
  const replay = req.headers.get(REPLAY_HEADER);
  if (replay) {
    if (!isSampleId(replay)) return { ok: false, response: refuse(503, "That sample is not available.") };
    return {
      ok: true,
      provider: createReplayProvider(replayDir(replay), {
        paced: true,
        missing: "This replay only has the answers recorded in its run. Open the finished film to write your own notes.",
      }),
    };
  }
  if (!studioLive()) return { ok: false, response: refuse(503, CLOSED_MESSAGE) };
  const limit = rateLimits()[bucket];
  if (!take(`${bucket}:${clientIp(req)}`, limit)) return { ok: false, response: refuse(429, BUSY_MESSAGE, 600) };
  return { ok: true };
}
