/**
 * List prices, USD per 1M tokens, for the models Nexus has served this studio, and the
 * "same tokens on Claude Opus 5.5" baseline Nexus itself uses for its estimated savings.
 *
 * Sources (checked 2026-12-16):
 * - Claude: Anthropic pricing (claude-api reference, cached 2026-11-03).
 * - Fireworks open models: https://fireworks.ai/pricing and the model pages.
 * Nexus's reported per-call cost matches these list prices for glm-5p3 and glm-5p3-flash
 * (checked against recorded receipts). Rows marked `confirmed: false` were not stated on a page.
 */
import type { Receipt } from "./contract";

export interface Price {
  input: number;
  output: number;
  cachedInput?: number;
  confirmed: boolean;
  source: string;
}

const FW = "https://fireworks.ai/pricing";
const ANT = "Anthropic pricing (claude-api reference)";

/** Matched by exact id first, then by the longest prefix (served ids carry dated suffixes). */
export const PRICES: Record<string, Price> = {
  "claude-opus-5-5": { input: 4, output: 20, cachedInput: 0.2, confirmed: true, source: ANT },
  "claude-sonnet-5-5": { input: 2, output: 10, cachedInput: 0.1, confirmed: true, source: ANT },
  // The serverless deepseek-v4p1-flash rate. Nexus serves dated "-ultrafast" deployments that it
  // bills higher (recorded costs run ~4x this), so for those the reported cost is the truth.
  "deepseek-v4p1-flash": { input: 0.3, output: 1.2, cachedInput: 0.006, confirmed: true, source: FW },
  "deepseek-v4p1-flash-1017-ultrafast": { input: 0.3, output: 1.2, cachedInput: 0.006, confirmed: false, source: `${FW} (serverless rate; ultrafast not listed)` },
  "deepseek-v4p1-flash-1214-ultrafast": { input: 0.3, output: 1.2, cachedInput: 0.006, confirmed: false, source: `${FW} (serverless rate; ultrafast not listed)` },
  "glm-5p3": { input: 1.4, output: 4.4, cachedInput: 0.26, confirmed: true, source: FW },
  "glm-5p3-flash": { input: 0.15, output: 0.5, cachedInput: 0.03, confirmed: true, source: FW },
  // Not listed anywhere; assumed at the glm-5p3 rate.
  "glm-5p3-fast": { input: 1.4, output: 4.4, cachedInput: 0.26, confirmed: false, source: `${FW} (not listed; glm-5p3 rate)` },
  "kimi-k3": { input: 3, output: 15, cachedInput: 0.3, confirmed: true, source: FW },
  // The model page states "+50% from standard"; no row of its own.
  "kimi-k3-fast": { input: 4.5, output: 22.5, cachedInput: 0.45, confirmed: false, source: "https://fireworks.ai/models/fireworks/kimi-k3 (+50%)" },
};

export const BASELINE_MODEL = "claude-opus-5-5";

/** The served model a receipt names; for "a → b" (a retry served by another model) the last one. */
export function servedModel(model: string): string {
  const parts = model.split("→");
  return parts[parts.length - 1].trim().replace(/^accounts\/[^/]+\/(models|routers)\//, "");
}

export function priceOf(model: string): Price | undefined {
  const id = servedModel(model);
  if (PRICES[id]) return PRICES[id];
  const key = Object.keys(PRICES)
    .filter((k) => id.startsWith(k))
    .sort((a, b) => b.length - a.length)[0];
  return key ? PRICES[key] : undefined;
}

interface Tokens {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
}

/** Cost of these tokens at a price; cached input (part of input) at the cached rate when known. */
export function costAt(price: Price, t: Tokens): number {
  const cached = Math.min(t.cachedInputTokens ?? 0, t.inputTokens);
  const fresh = t.inputTokens - cached;
  return (fresh * price.input + cached * (price.cachedInput ?? price.input) + t.outputTokens * price.output) / 1e6;
}

const hasTokens = (r: Receipt) => r.inputTokens + r.outputTokens > 0;

/** The reported cost, else the list-price cost of the tokens, else undefined. */
export function receiptCost(r: Receipt): number | undefined {
  if (typeof r.cost === "number") return r.cost;
  const p = hasTokens(r) ? priceOf(r.model) : undefined;
  return p ? costAt(p, r) : undefined;
}

export interface Savings {
  /** What the calls with token counts cost. */
  actual: number;
  /** The same tokens at Claude Opus 5.5 list prices. */
  baseline: number;
  /** 0..1 */
  saved: number;
  calls: number;
}

/**
 * Nexus's own estimate: the same tokens at Claude Opus 5.5 list prices minus the actual cost.
 * Only calls with token counts take part (fixture receipts without tokens are left out, not guessed).
 */
export function savings(receipts: Receipt[]): Savings | null {
  const base = PRICES[BASELINE_MODEL];
  let actual = 0;
  let baseline = 0;
  let calls = 0;
  for (const r of receipts) {
    if (r.provider === "code" || !hasTokens(r)) continue;
    const c = receiptCost(r);
    if (c === undefined) continue;
    actual += c;
    baseline += costAt(base, r);
    calls++;
  }
  if (!calls || baseline <= 0) return null;
  return { actual, baseline, saved: Math.max(0, 1 - actual / baseline), calls };
}

export type Family = "claude" | "deepseek" | "glm" | "kimi" | "other";

export function familyOf(model: string): Family {
  const id = servedModel(model).toLowerCase();
  if (id.startsWith("claude")) return "claude";
  if (id.startsWith("deepseek")) return "deepseek";
  if (id.startsWith("glm")) return "glm";
  if (id.startsWith("kimi")) return "kimi";
  return "other";
}
