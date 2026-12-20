/**
 * The sample films: finished projects saved from real Nexus runs (`fixtures/<id>/project.json`),
 * each with the recorded answers of that run (`fixtures/replay` for "demo", else `fixtures/replay-<id>`).
 * Opening one loads the finished film with no model call; replaying one runs the studio's own
 * pipeline against the recorded answers at their recorded pace.
 */
import demo from "../../fixtures/demo/project.json";
import ship from "../../fixtures/ship/project.json";
import oven from "../../fixtures/oven/project.json";
import borrow from "../../fixtures/borrow/project.json";
import type { Project, Receipt } from "./contract";
import { savings, servedModel } from "./prices";

export const SAMPLE_IDS = ["oven", "borrow", "ship", "demo"] as const;
export type SampleId = (typeof SAMPLE_IDS)[number];

const PROJECTS: Record<SampleId, Project> = {
  oven: oven as unknown as Project,
  borrow: borrow as unknown as Project,
  ship: ship as unknown as Project,
  demo: demo as unknown as Project,
};

export function isSampleId(v: unknown): v is SampleId {
  return typeof v === "string" && (SAMPLE_IDS as readonly string[]).includes(v);
}

export interface Sample {
  id: SampleId;
  title: string;
  script: string;
  firstLine: string;
  scenes: number;
  /** Model calls in the recorded run (code steps excluded). */
  calls: number;
  /** What Nexus reported the run cost, in USD. */
  cost: number;
  /** The same tokens at Claude Opus 5.5 list prices, when every call had a price. */
  baseline: number | null;
  /** Served models, most used first. */
  models: string[];
}

const modelCalls = (rs: Receipt[]) => rs.filter((r) => r.provider !== "code");

export function sampleProject(id: SampleId): Project {
  return PROJECTS[id];
}

export function sampleOf(id: SampleId): Sample {
  const p = PROJECTS[id];
  const calls = modelCalls(p.receipts);
  const counts = new Map<string, number>();
  for (const r of calls) for (const m of r.model.split("→")) counts.set(servedModel(m), (counts.get(servedModel(m)) ?? 0) + 1);
  const script = p.script.trim();
  return {
    id,
    title: p.title,
    script,
    firstLine: script.split(/\n|(?<=[.!?])\s+/)[0] ?? "",
    scenes: p.scenes.length,
    calls: calls.length,
    cost: calls.reduce((s, r) => s + (r.cost ?? 0), 0),
    baseline: savings(p.receipts)?.baseline ?? null,
    models: [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([m]) => m),
  };
}

export const SAMPLES: Sample[] = SAMPLE_IDS.map(sampleOf);
