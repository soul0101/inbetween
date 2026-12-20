import raw from "./ledger.json";

/**
 * Jobs come from ledger.json (seeded from fixtures/oven/project.json receipts).
 * TODO(owner): refresh after a Claude-on run: `pnpm ledger ../fixtures/<project>/project.json`.
 */
export type Job = { label: string; department: string; model: string; modelId: string; family: string; ms: number; cost: number; opusCost: number; attempts: number };

export const JOBS: Job[] = raw.jobs as Job[];

/** One lane per model Nexus actually served, busiest first. */
export const LANES = Object.values(
  JOBS.reduce<Record<string, { model: string; family: string; n: number }>>((acc, j) => {
    acc[j.model] = acc[j.model] ?? { model: j.model, family: j.family, n: 0 };
    acc[j.model].n++;
    return acc;
  }, {}),
).sort((a, b) => b.n - a.n);

export const TOTALS = {
  jobs: JOBS.length,
  ms: JOBS.reduce((a, j) => a + j.ms, 0),
  cost: JOBS.reduce((a, j) => a + j.cost, 0),
  opus: JOBS.reduce((a, j) => a + j.opusCost, 0),
  models: new Set(JOBS.map((j) => j.model)).size,
};
