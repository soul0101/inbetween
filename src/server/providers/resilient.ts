/**
 * Nexus first, Claude direct on the Anthropic API when Nexus cannot serve.
 *
 * Falls back when Nexus:
 * - has no key configured;
 * - answers 401/402/403 (key revoked, subscription ended, no access) or 404 (the router or model is gone);
 * - answers 408, 429 or 5xx, cannot be reached (network, DNS, TLS), sends no headers in time, times out,
 *   or sends an answer that cannot be read.
 * Does not fall back on other 4xx (400, 413, 422...): those mean our request was malformed or too large,
 * which Anthropic would refuse as well, so the honest error is Nexus's. Cancellation never falls back.
 *
 * A circuit breaker skips Nexus after it fails: for NEXUS_COOLDOWN_MS (default 10 min) after an auth,
 * payment or not-found answer, for at most a minute after a transient failure. State is per server instance.
 */
import { nexusCooldownMs } from "../env";
import type { CallOptions, ChatRequest, ChatResult, Provider } from "./types";
import { ProviderError } from "./types";

const AUTH = new Set([401, 402, 403, 404]);
const TRANSIENT_COOLDOWN_MS = 60_000;

export interface Breaker {
  /** Open (skipping Nexus) until this time, with the reason that opened it. */
  until: number;
  reason: string;
}

let breaker: Breaker | null = null;

export function breakerState(now = Date.now()): Breaker | null {
  return breaker && breaker.until > now ? breaker : null;
}

export function resetBreaker(): void {
  breaker = null;
}

function trip(reason: string, ms: number, now = Date.now()) {
  const until = now + ms;
  if (!breaker || breaker.until < until) breaker = { until, reason };
}

/** Whether this Nexus failure should go to the fallback, and for how long to skip Nexus afterwards (0: don't). */
export function classify(err: unknown): { fallback: boolean; cooldownMs: number; reason: string } {
  if (!(err instanceof ProviderError)) return { fallback: true, cooldownMs: 0, reason: "Nexus failed" };
  const reason = err.status ? `Nexus answered ${err.status}` : err.kind === "network" ? "Nexus unreachable" : err.kind === "timeout" ? "Nexus timed out" : "Nexus answer unreadable";
  switch (err.kind) {
    case "cancelled":
      return { fallback: false, cooldownMs: 0, reason };
    case "config":
      return { fallback: true, cooldownMs: 0, reason: "no Nexus key" };
    case "network":
    case "timeout":
      return { fallback: true, cooldownMs: Math.min(TRANSIENT_COOLDOWN_MS, nexusCooldownMs()), reason };
    case "unreadable":
      return { fallback: true, cooldownMs: 0, reason };
    case "http": {
      const s = err.status ?? 0;
      if (AUTH.has(s)) return { fallback: true, cooldownMs: nexusCooldownMs(), reason };
      if (s === 408 || s === 429 || s >= 500) return { fallback: true, cooldownMs: Math.min(TRANSIENT_COOLDOWN_MS, nexusCooldownMs()), reason };
      return { fallback: false, cooldownMs: 0, reason };
    }
  }
}

export function createResilientProvider(primary: Provider, fallback: Provider): Provider {
  return {
    name: primary.name,
    async complete(req: ChatRequest, call: CallOptions = {}): Promise<ChatResult> {
      const started = performance.now();
      const open = breakerState();
      let reason: string;
      if (open) {
        reason = `${open.reason} (paused)`;
      } else {
        try {
          return await primary.complete(req, call);
        } catch (err) {
          const c = classify(err);
          if (!c.fallback || call.signal?.aborted) throw err;
          if (c.cooldownMs) trip(c.reason, c.cooldownMs);
          reason = c.reason;
          if (process.env.STUDIO_DEBUG === "1") console.warn(`[studio] ${req.department}: ${reason}; serving directly from Anthropic`);
        }
      }
      const res = await fallback.complete(req, call);
      // The receipt measures the whole piece of work, including the failed Nexus try.
      res.meta.ms = Math.round(performance.now() - started);
      res.meta.failoverFrom = "nexus";
      res.meta.failoverReason = reason;
      return res;
    },
  };
}
