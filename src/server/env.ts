/**
 * Server configuration read from the environment. Never returns or logs secret values.
 */
import type { Department } from "@/studio/contract";

export type ProviderMode = "nexus" | "anthropic" | "record" | "replay";
/** Departments that call a model (the skeleton is code). */
export type ModelDepartment = Exclude<Department, "skeleton">;

const MODEL_ENV: Record<ModelDepartment, string> = {
  breakdown: "NEXUS_MODEL_BREAKDOWN",
  drawing: "NEXUS_MODEL_DRAWING",
  animation: "NEXUS_MODEL_ANIMATION",
  notes: "NEXUS_MODEL_NOTES",
};

export function hasNexusKey(): boolean {
  return Boolean(process.env.FIREWORKS_API_KEY?.trim());
}

export function nexusKey(): string {
  const key = process.env.FIREWORKS_API_KEY?.trim();
  if (!key) throw new Error("The Nexus key is not configured.");
  return key;
}

export function nexusBaseUrl(): string {
  return (process.env.NEXUS_BASE_URL?.trim() || "https://api.fireworks.ai/inference/v1").replace(/\/+$/, "");
}

/**
 * STUDIO_PROVIDER=nexus|anthropic|record|replay.
 * Default: nexus when either key is present (with no Nexus key every call takes the Anthropic fallback), else replay.
 * `anthropic` skips Nexus and calls the Anthropic Messages API directly.
 */
export function providerMode(): ProviderMode {
  const v = process.env.STUDIO_PROVIDER?.trim().toLowerCase();
  if (v === "nexus" || v === "anthropic" || v === "record" || v === "replay") return v;
  if (hasNexusKey()) return "nexus";
  return fallbackMode() === "anthropic" ? "nexus" : "replay";
}

/**
 * STUDIO_FALLBACK=anthropic|off. When Nexus fails (auth, payment, outage, timeout, missing key), the call is
 * served by Claude directly on the Anthropic API. Default anthropic when ANTHROPIC_API_KEY is set, else off.
 */
export function fallbackMode(): "anthropic" | "off" {
  const v = process.env.STUDIO_FALLBACK?.trim().toLowerCase();
  if (v === "off" || v === "0" || v === "false" || v === "no") return "off";
  return hasAnthropicKey() ? "anthropic" : "off";
}

/** The model served on the direct Anthropic route. */
export function anthropicModel(): string {
  return process.env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-5-5";
}

/**
 * The direct route always goes to Anthropic. ANTHROPIC_BASE_URL is deliberately not read: tools and shells
 * often set it to a proxy (even to Fireworks), which would quietly route "direct" calls back through it.
 */
export function anthropicBaseUrl(): string {
  return "https://api.anthropic.com";
}

/** How long Nexus is skipped after an auth or payment failure (401/402/403/404). Default 10 minutes. */
export function nexusCooldownMs(): number {
  return positive("NEXUS_COOLDOWN_MS", 600_000);
}

/**
 * With a fallback armed, how long Nexus may take to answer with headers before the call moves on.
 * Streaming answers start at once, so this only catches a hung endpoint. Default 20 s.
 */
export function nexusConnectTimeoutMs(): number {
  return positive("NEXUS_CONNECT_TIMEOUT_MS", 20_000);
}

/** The Anthropic key: sent to Nexus for closed Claude models, and used directly on the fallback route. "" when not configured. Never logged. */
export function anthropicKey(): string {
  return process.env.ANTHROPIC_API_KEY?.trim() ?? "";
}

export function hasAnthropicKey(): boolean {
  return anthropicKey().length > 0;
}

/** Closed models are reached through Nexus with the Anthropic key; their ids start with this. */
const CLOSED_MODEL = /^claude-/i;

/**
 * The model a department asks Nexus for: NEXUS_MODEL_<DEPARTMENT>, else "auto" (Nexus picks).
 * A Claude model named without ANTHROPIC_API_KEY would be refused, so it asks Auto instead.
 */
export function modelFor(department: ModelDepartment): string {
  const named = process.env[MODEL_ENV[department]]?.trim();
  if (!named) return "auto";
  if (CLOSED_MODEL.test(named) && !hasAnthropicKey()) return "auto";
  return named;
}

export function isClosedModel(model: string): boolean {
  return CLOSED_MODEL.test(model);
}

function positive(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

export function timeoutMs(): number {
  return positive("NEXUS_TIMEOUT_MS", 180_000);
}

/** Ask Nexus for a JSON object response (response_format). On unless NEXUS_JSON_MODE=0. */
export function jsonMode(): boolean {
  return process.env.NEXUS_JSON_MODE !== "0";
}

/** Stream answers from Nexus (keeps long reasoning calls alive). On unless NEXUS_STREAM=0. */
export function streamMode(): boolean {
  return process.env.NEXUS_STREAM !== "0";
}

/** STUDIO_LIVE=off closes the live studio: model calls are refused and the app offers the samples. */
export function studioLive(): boolean {
  return !/^(off|0|false|no)$/i.test(process.env.STUDIO_LIVE?.trim() ?? "");
}

/** Per-IP hourly limits on live model work (per server instance). */
export function rateLimits(): { films: number; notes: number; calls: number } {
  return {
    films: positive("STUDIO_LIMIT_FILMS", 6),
    notes: positive("STUDIO_LIMIT_NOTES", 40),
    // Drawing and animation requests: a film makes roughly 15, retries included.
    calls: positive("STUDIO_LIMIT_CALLS", 150),
  };
}
