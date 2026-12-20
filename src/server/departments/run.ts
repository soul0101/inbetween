/**
 * One piece of department work: ask, parse, repair, validate; one retry that feeds the
 * validation errors back; then a clear failure. Produces one measured Receipt.
 */
import { randomUUID } from "node:crypto";
import type { Department, Receipt } from "@/studio/contract";
import { streamMode, type ModelDepartment } from "../env";
import { extractJson } from "../json";
import { getProvider, ProviderError, type CallMeta, type ChatMessage, type Provider } from "../providers";

export interface Deps {
  provider?: Provider;
  signal?: AbortSignal;
}

/**
 * `errors` must be fixed (the answer is retried, then the work fails); `soft` problems are worth one
 * retry but the value is usable as it is, so the best usable answer is kept if the retry is no better.
 */
export type Check<T> = (json: unknown) => { value: T; errors: string[]; soft?: string[] };

export interface Work<T> {
  department: ModelDepartment;
  target?: string;
  system: string;
  user: string;
  check: Check<T>;
  maxTokens?: number;
  temperature?: number;
  /** Semantic fields only (see providers/types.ts); built with the helpers in ./keys. */
  replayKey?: unknown;
}

/** A failure whose message is safe to show. */
export class DepartmentError extends Error {
  readonly retryable: boolean;
  readonly receipt?: Receipt;
  constructor(message: string, retryable: boolean, receipt?: Receipt) {
    super(message);
    this.name = "DepartmentError";
    this.retryable = retryable;
    this.receipt = receipt;
  }
}

const LABEL: Record<ModelDepartment, string> = {
  breakdown: "The breakdown",
  drawing: "The drawing department",
  animation: "The animation department",
  notes: "The notes department",
};

export function makeReceipt(department: Department, meta: Omit<CallMeta, "provider"> & { provider: Receipt["provider"] }, attempts: number, target?: string): Receipt {
  return {
    id: randomUUID(),
    department,
    provider: meta.provider,
    model: meta.model,
    ...(target ? { target } : {}),
    ms: Math.round(meta.ms),
    inputTokens: meta.inputTokens,
    outputTokens: meta.outputTokens,
    ...(meta.cachedInputTokens ? { cachedInputTokens: meta.cachedInputTokens } : {}),
    ...(meta.cost !== undefined ? { cost: meta.cost } : {}),
    attempts,
    ...(meta.fallbackFrom ? { fallbackFrom: meta.fallbackFrom } : {}),
    ...(meta.failoverFrom ? { failoverFrom: meta.failoverFrom, ...(meta.failoverReason ? { failoverReason: meta.failoverReason } : {}) } : {}),
    at: new Date().toISOString(),
  };
}

/** Sums measured numbers over attempts; the model is the one that served the last attempt (all of them if they differ). */
function combine(metas: CallMeta[]): CallMeta {
  const models = [...new Set(metas.map((m) => m.model))];
  const costs = metas.map((m) => m.cost);
  const cached = metas.reduce((s, m) => s + (m.cachedInputTokens ?? 0), 0);
  const fallbackFrom = metas.find((m) => m.fallbackFrom)?.fallbackFrom;
  const failover = metas.find((m) => m.failoverFrom);
  return {
    provider: metas[metas.length - 1].provider,
    model: models.length === 1 ? models[0] : metas.map((m) => m.model).join(" → "),
    ms: metas.reduce((s, m) => s + m.ms, 0),
    inputTokens: metas.reduce((s, m) => s + m.inputTokens, 0),
    outputTokens: metas.reduce((s, m) => s + m.outputTokens, 0),
    ...(cached ? { cachedInputTokens: cached } : {}),
    ...(fallbackFrom ? { fallbackFrom } : {}),
    ...(failover ? { failoverFrom: failover.failoverFrom, failoverReason: failover.failoverReason } : {}),
    cost: costs.every((c) => c !== undefined) ? costs.reduce((s, c) => s! + c!, 0) : undefined,
  };
}

export const MAX_ATTEMPTS = 2;

export async function runWork<T>(work: Work<T>, deps: Deps = {}): Promise<{ value: T; receipt: Receipt }> {
  const provider = deps.provider ?? getProvider();
  const messages: ChatMessage[] = [
    { role: "system", content: work.system },
    { role: "user", content: work.user },
  ];
  const metas: CallMeta[] = [];
  let lastErrors: string[] = [];
  let usable: { value: T } | undefined;
  // A request a named model refused and Auto then served counts as an attempt of its own.
  const tries = () => metas.length + metas.filter((m) => m.fallbackFrom).length;
  const receipt = () => (metas.length ? makeReceipt(work.department, combine(metas), tries(), work.target) : undefined);

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let text: string;
    try {
      const res = await provider.complete(
        { department: work.department, messages, maxTokens: work.maxTokens, temperature: work.temperature, replayKey: work.replayKey, attempt },
        { signal: deps.signal, stream: streamMode() },
      );
      metas.push(res.meta);
      text = res.text;
    } catch (err) {
      const msg = err instanceof ProviderError ? err.message : "The model call failed.";
      throw new DepartmentError(`${LABEL[work.department]} could not reach its model. ${msg}`, err instanceof ProviderError ? err.retryable : true, receipt());
    }
    const parsed = extractJson(text);
    if (parsed.ok) {
      const checked = work.check(parsed.value);
      const soft = checked.soft ?? [];
      if (checked.errors.length === 0 && (soft.length === 0 || attempt === MAX_ATTEMPTS)) return { value: checked.value, receipt: receipt()! };
      if (checked.errors.length === 0) usable = { value: checked.value };
      lastErrors = checked.errors.length ? checked.errors : soft;
    } else lastErrors = [parsed.error];
    if (process.env.STUDIO_DEBUG === "1") console.warn(`[studio] ${work.department} ${work.target ?? ""} attempt ${attempt} failed: ${lastErrors.slice(0, 6).join(" | ")}`);
    if (attempt < MAX_ATTEMPTS) {
      messages.push({ role: "assistant", content: text.slice(0, 12_000) || "(no answer)" });
      messages.push({
        role: "user",
        content:
          `Your answer failed validation:\n${lastErrors.slice(0, 12).map((e) => `- ${e}`).join("\n")}\n\n` +
          "Return the complete corrected JSON object only, with every problem fixed and nothing else changed.",
      });
    }
  }
  if (usable) return { value: usable.value, receipt: receipt()! };
  throw new DepartmentError(
    `${LABEL[work.department]} did not produce a valid result after ${MAX_ATTEMPTS} attempts: ${lastErrors.slice(0, 2).join("; ")}`,
    true,
    receipt(),
  );
}
