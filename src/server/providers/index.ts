import { anthropicBaseUrl, anthropicKey, fallbackMode, hasAnthropicKey, hasNexusKey, nexusBaseUrl, nexusConnectTimeoutMs, nexusKey, providerMode, type ProviderMode } from "../env";
import { ANTHROPIC_VERSION, createAnthropicProvider } from "./anthropic";
import { createNexusProvider } from "./nexus";
import { countRecordings, createRecordProvider, createReplayProvider } from "./replay";
import { breakerState, createResilientProvider } from "./resilient";
import type { Provider } from "./types";

export * from "./types";
export { createNexusProvider, readSse } from "./nexus";
export { createAnthropicProvider, readMessageStream, toMessagesPayload, anthropicMeta, anthropicCost } from "./anthropic";
export { createResilientProvider, breakerState, resetBreaker, classify } from "./resilient";
export { createRecordProvider, createReplayProvider, recordingKey, countRecordings, usedRecordings, defaultReplayDir } from "./replay";

/** The live route: Nexus, with Claude direct on the Anthropic API behind it unless STUDIO_FALLBACK=off. */
export function liveProvider(mode: "nexus" | "anthropic" = "nexus"): Provider {
  if (mode === "anthropic") return createAnthropicProvider();
  if (fallbackMode() === "anthropic") {
    // The fallback takes over instead of Nexus's own retry, and a hung Nexus is given up on early.
    return createResilientProvider(createNexusProvider({ retry: false, connectTimeoutMs: nexusConnectTimeoutMs() }), createAnthropicProvider());
  }
  return createNexusProvider();
}

export function getProvider(mode: ProviderMode = providerMode()): Provider {
  if (mode === "replay") return createReplayProvider();
  if (mode === "record") return createRecordProvider(liveProvider());
  return liveProvider(mode);
}

export interface ProviderHealth {
  /** The route calls take first. */
  provider: "nexus" | "anthropic" | "replay";
  ready: boolean;
  /** The route behind it, when one is armed. */
  fallback?: "anthropic";
  /** Each live route: configured, and whether a cheap authenticated probe answered. */
  routes?: { nexus: RouteHealth; anthropic: RouteHealth };
  /** Set while Nexus is skipped after a failure. */
  nexusPausedUntil?: string;
}

export interface RouteHealth {
  configured: boolean;
  ok: boolean;
  status?: number;
}

type Probe = (url: string, headers: Record<string, string>) => Promise<number>;

const defaultProbe: Probe = async (url, headers) => {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(4000), cache: "no-store" });
    await res.body?.cancel();
    return res.status;
  } catch {
    return 0;
  }
};

let probeCache: { at: number; value: { nexus: RouteHealth; anthropic: RouteHealth } } | null = null;
const PROBE_TTL_MS = 60_000;

/** Lists models on each route (free, no tokens) to learn whether the key works; cached for a minute. */
async function probeRoutes(probe: Probe): Promise<{ nexus: RouteHealth; anthropic: RouteHealth }> {
  if (probeCache && Date.now() - probeCache.at < PROBE_TTL_MS) return probeCache.value;
  const check = async (configured: boolean, url: () => string, headers: () => Record<string, string>): Promise<RouteHealth> => {
    if (!configured) return { configured, ok: false };
    const status = await probe(url(), headers());
    return { configured, ok: status >= 200 && status < 300, ...(status ? { status } : {}) };
  };
  const [nexus, anthropic] = await Promise.all([
    check(hasNexusKey(), () => `${nexusBaseUrl()}/models`, () => ({ authorization: `Bearer ${nexusKey()}` })),
    check(hasAnthropicKey(), () => `${anthropicBaseUrl()}/v1/models?limit=1`, () => ({ "x-api-key": anthropicKey(), "anthropic-version": ANTHROPIC_VERSION })),
  ]);
  const value = { nexus, anthropic };
  probeCache = { at: Date.now(), value };
  return value;
}

export function resetProbeCache(): void {
  probeCache = null;
}

export async function providerHealth(mode: ProviderMode = providerMode(), probe: Probe = defaultProbe): Promise<ProviderHealth> {
  if (mode === "replay") return { provider: "replay", ready: countRecordings() > 0 };
  const routes = await probeRoutes(probe);
  if (mode === "anthropic") return { provider: "anthropic", ready: routes.anthropic.ok, routes };
  const armed = fallbackMode() === "anthropic";
  const paused = breakerState();
  const nexusUp = routes.nexus.ok && !paused;
  return {
    provider: nexusUp || !armed ? "nexus" : "anthropic",
    ready: routes.nexus.ok || (armed && routes.anthropic.ok),
    ...(armed ? { fallback: "anthropic" as const } : {}),
    routes,
    ...(paused ? { nexusPausedUntil: new Date(paused.until).toISOString() } : {}),
  };
}
