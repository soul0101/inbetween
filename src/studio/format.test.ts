import { describe, expect, it } from "vitest";
import type { Receipt } from "./contract";
import { creditTotal, credits, formatCost, wallClock } from "./format";

const r = (department: Receipt["department"], model: string, endS: number, ms: number, extra: Partial<Receipt> = {}): Receipt => ({
  id: `${department}-${endS}`,
  department,
  provider: "nexus",
  model,
  ms,
  inputTokens: 0,
  outputTokens: 0,
  attempts: 1,
  at: new Date(Date.UTC(2026, 0, 1, 0, 0, endS)).toISOString(),
  ...extra,
});

describe("credits", () => {
  it("counts calls per model and keeps work time apart from elapsed time", () => {
    const rs = [
      r("drawing", "a", 10, 4000, { cost: 0.01 }),
      r("drawing", "b", 11, 5000, { cost: 0.002 }),
      r("drawing", "a", 12, 3000, { cost: 0.001 }),
      r("skeleton", "house-kit", 12, 100, { provider: "code" }),
    ];
    const [drawing, skeleton] = credits(rs);
    expect(drawing.models).toMatchObject([
      { model: "a", provider: "nexus", calls: 2, ms: 7000 },
      { model: "b", provider: "nexus", calls: 1, ms: 5000, cost: 0.002 },
    ]);
    expect(drawing.models[0].cost).toBeCloseTo(0.011);
    expect(drawing.ms).toBe(12000);
    expect(drawing.wallMs).toBe(6000); // 6..12 s
    expect(drawing.cost).toBeCloseTo(0.013);
    expect(skeleton.code).toBe(true);
    expect(skeleton.cost).toBeUndefined();
  });

  it("does not count idle time between separate runs as elapsed", () => {
    expect(wallClock([r("notes", "a", 10, 2000), r("notes", "a", 100, 3000)])).toBe(5000);
    expect(creditTotal([])).toBeNull();
  });

  it("formats cost in two significant figures", () => {
    expect(formatCost(0.0291084)).toBe("$0.029");
    expect(formatCost(0.0076188)).toBe("$0.0076");
    expect(formatCost(undefined)).toBe("");
  });
});
