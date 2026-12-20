import raw from "./build.json";

/**
 * The build of Inbetween, from the real `nexus claude usage` table for this session (src/data/build.json).
 * Refresh: re-export the table and rewrite build.json; every count on screen is derived here.
 */
export type UsageRow = { id: string; model: string; calls: number };
export const USAGE: UsageRow[] = raw.rows;
export const TOTAL_CALLS: number = raw.total;

export const short = (id: string) => (id === "Parent" ? id : id.slice(0, 7) + "…");

export type LaneId = "opus" | "sonnet" | "haiku";
export const BUILD_LANES: { id: LaneId; model: string; name: string; did: string }[] = [
  { id: "opus", model: "claude-opus-5-5", name: "Claude Opus 5.5", did: "engine, visuals, video" },
  { id: "sonnet", model: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", did: "testing, research" },
  { id: "haiku", model: "claude-haiku-5-5", name: "Claude Haiku 5.5", did: "lookups" },
];

/** One per real subagent. */
export const AGENTS = USAGE.filter((r) => r.id !== "Parent").map((r) => ({
  ...r,
  lane: BUILD_LANES.find((l) => l.model === r.model)!.id,
}));

export const laneCount = (id: LaneId) => AGENTS.filter((a) => a.lane === id).length;

/** The orchestrator's own turns that Nexus Auto served with DeepSeek (both deepseek Parent rows). */
export const AUTO_ROWS = USAGE.filter((r) => r.id === "Parent" && r.model.startsWith("deepseek"));
export const AUTO_CALLS = AUTO_ROWS.reduce((a, r) => a + r.calls, 0);
