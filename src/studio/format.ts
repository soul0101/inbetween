import type { Department, Project, Receipt } from "./contract";
import { receiptCost } from "./prices";

export const DEPARTMENT_LABEL: Record<Department, string> = {
  breakdown: "Breakdown",
  drawing: "Drawing",
  skeleton: "Skeletons",
  animation: "Animation",
  notes: "Notes",
};

export const DEPARTMENT_ORDER: Department[] = ["breakdown", "drawing", "skeleton", "animation", "notes"];

/** Measured milliseconds in plain units: 380 ms, 2.4 s, 41 s, 1 min 12 s. */
export function formatMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = ms / 1000;
  if (s < 10) return `${s.toFixed(1).replace(/\.0$/, "")} s`;
  if (s < 60) return `${Math.round(s)} s`;
  const m = Math.floor(s / 60);
  const r = Math.round(s - m * 60);
  return r ? `${m} min ${r} s` : `${m} min`;
}

/** The cast name or "Scene N" a receipt was for. */
export function targetName(project: Project, target?: string): string {
  if (!target) return "";
  const c = project.cast.find((x) => x.id === target);
  if (c) return c.name;
  const i = project.scenes.findIndex((s) => s.id === target);
  if (i >= 0) return `Scene ${i + 1}`;
  return target;
}

/** Dollars in two significant figures: $0.029, $0.0076, $1.2. */
export function formatCost(usd: number | undefined): string {
  if (usd === undefined || !Number.isFinite(usd)) return "";
  if (usd === 0) return "$0";
  return `$${Number(usd.toPrecision(2))}`;
}

/** A comparison total such as the Opus baseline: cents matter above a dollar ($1.36, not $1.4). */
export function formatTotal(usd: number | undefined): string {
  if (usd === undefined || !Number.isFinite(usd)) return "";
  return usd >= 1 ? `$${usd.toFixed(2)}` : formatCost(usd);
}

export interface ModelUse {
  model: string;
  provider: Receipt["provider"];
  /** Calls this model served. */
  calls: number;
  /** Their measured time added up. */
  ms: number;
  /** Their cost (reported, else list price of their tokens); undefined when none is known. */
  cost?: number;
}

export interface CreditRow {
  department: Department;
  label: string;
  /** Models exactly as reported, in first-seen order, with how many calls each served. */
  models: ModelUse[];
  /** True when every receipt is deterministic code, not a model. */
  code: boolean;
  /** Sum of measured time over all calls (work time; calls can overlap). */
  ms: number;
  /** From the first call starting to the last one ending (elapsed time). */
  wallMs: number;
  /** Sum of reported cost; undefined when no receipt reports one. */
  cost?: number;
  count: number;
}

const endOf = (r: Receipt) => Date.parse(r.at);

/**
 * Elapsed time: the length of the union of the calls' intervals (at - ms .. at). Calls that ran
 * side by side count once, and idle time between separate runs (say, two notes) is not counted.
 */
export function wallClock(rs: Receipt[]): number {
  const spans = rs
    .map((r) => [endOf(r) - r.ms, endOf(r)] as const)
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b))
    .sort((x, y) => x[0] - y[0]);
  if (spans.length < rs.length) return rs.reduce((a, r) => a + r.ms, 0);
  let total = 0;
  let cur: [number, number] | null = null;
  for (const [a, b] of spans) {
    if (cur && a <= cur[1]) cur[1] = Math.max(cur[1], b);
    else {
      if (cur) total += cur[1] - cur[0];
      cur = [a, b];
    }
  }
  if (cur) total += cur[1] - cur[0];
  return total;
}

function row(department: Department, rs: Receipt[]): CreditRow {
  const models: ModelUse[] = [];
  for (const r of rs) {
    const m = models.find((x) => x.model === r.model && x.provider === r.provider);
    const c = receiptCost(r);
    if (m) {
      m.calls++;
      m.ms += r.ms;
      if (c !== undefined) m.cost = (m.cost ?? 0) + c;
    } else models.push({ model: r.model, provider: r.provider, calls: 1, ms: r.ms, ...(c !== undefined ? { cost: c } : {}) });
  }
  const costs = rs.filter((r) => receiptCost(r) !== undefined);
  return {
    department,
    label: DEPARTMENT_LABEL[department],
    models,
    code: rs.every((r) => r.provider === "code"),
    ms: rs.reduce((a, r) => a + r.ms, 0),
    wallMs: wallClock(rs),
    cost: costs.length ? costs.reduce((a, r) => a + (receiptCost(r) ?? 0), 0) : undefined,
    count: rs.length,
  };
}

/** Credits grouped by department; departments without receipts are left out. */
export function credits(receipts: Receipt[]): CreditRow[] {
  return DEPARTMENT_ORDER.flatMap((d) => {
    const rs = receipts.filter((r) => r.department === d);
    return rs.length ? [row(d, rs)] : [];
  });
}

/** All departments together. */
export function creditTotal(receipts: Receipt[]): Omit<CreditRow, "department" | "label"> | null {
  if (!receipts.length) return null;
  const all: Partial<CreditRow> = row("breakdown", receipts);
  delete all.department;
  delete all.label;
  return all as Omit<CreditRow, "department" | "label">;
}

const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

/** A receipt as a job in plain words: "Read the script", "Design Rosa", "Stage scene 3", "Note: red apron". */
export function jobName(project: Project, r: Receipt): string {
  switch (r.department) {
    case "breakdown":
      return "Read the script";
    case "drawing":
      return `Design ${targetName(project, r.target) || "the cast"}`;
    case "skeleton":
      return `Rig ${targetName(project, r.target)}`;
    case "animation": {
      const i = project.scenes.findIndex((s) => s.id === r.target);
      return i >= 0 ? `Stage scene ${i + 1}` : "Stage a scene";
    }
    case "notes": {
      const note = project.notes.find((n) => n.served && n.served.model === r.model && n.served.ms === r.ms);
      return note ? `Note: ${clip(note.text.trim().replace(/\s+/g, " "), 34)}` : "Take a note";
    }
  }
}
