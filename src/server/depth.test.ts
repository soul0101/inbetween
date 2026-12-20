import { describe, expect, it } from "vitest";
import type { CastItem } from "@/studio/contract";
import { cast, founder, helper, mug, sceneBase } from "./__fixtures__/answers";
import { GROUP_LAG, UPSTAGE_STEP, compileBlocking, depthXs, spacingFor, staggerXs } from "./blocking";
import { MIN_GAP } from "./validate";

type A = { id: string; x?: number; row?: string };
type C = { actor: string; verb: string; t0: number; params?: Record<string, unknown> };
const crowd = (): CastItem => ({ ...helper(), id: "crowd", name: "Crowd", count: 3 }) as CastItem;
const go = (raw: unknown, c: CastItem[] = cast()) => compileBlocking(raw, { base: sceneBase({ mentions: [{ castId: "founder", start: 0, end: 3 }] }), cast: c, index: 1 });
const scene = (ids: string[], acts: unknown[]) => ({
  start: ids,
  beats: [
    { kind: "action", seconds: 2, lineup: ids, acts },
    { kind: "hold", seconds: 0.8, lineup: ids, acts: [] },
  ],
});

describe("depth staggering", () => {
  it("depthXs puts an upstage figure half a step from its neighbours, centred", () => {
    const xs = depthXs([false, true, false], [0, 0, 0]);
    const s = spacingFor(2);
    expect(xs[1] - xs[0]).toBe(Math.round(UPSTAGE_STEP * s));
    expect(xs[2] - xs[1]).toBe(Math.round(UPSTAGE_STEP * s));
    expect((xs[0] + xs[2]) / 2).toBeCloseTo(960, 0);
  });

  it("depthXs keeps same-row members MIN_GAP apart when squeezed", () => {
    const back = [false, true, false, true, false, true, false];
    const xs = depthXs(back, back.map(() => 0), 600, 1300);
    for (const row of [true, false]) {
      const mine = xs.filter((_, i) => back[i] === row);
      for (let i = 1; i < mine.length; i++) expect(mine[i] - mine[i - 1]).toBeGreaterThanOrEqual(MIN_GAP);
    }
  });

  it("staggerXs places back-row figures between front neighbours in lineup order, inside the bounds", () => {
    expect(staggerXs([false, true, false], [700, 1100])).toEqual([900]);
    const [x] = staggerXs([false, false, true], [1000, 1300], { min: 200, max: 1400 });
    expect(x).toBeLessThanOrEqual(1400);
    expect(x).toBeGreaterThan(1000);
  });

  it("a group stands as a loose cluster: the lead downstage, some members upstage, never two in a row", () => {
    const c = [founder(), { ...crowd() } as CastItem, mug()];
    const ids = ["founder", "crowd-1", "crowd-2", "crowd-3"];
    const r = go(scene(ids, [{ who: "founder", does: "talk" }, ...ids.slice(1).map((who) => ({ who, does: "nod" }))]), c);
    const actors = r.scene.actors as A[];
    const back = actors.filter((a) => a.row === "back").map((a) => a.id);
    expect(back.length).toBeGreaterThanOrEqual(1);
    expect(back).not.toContain("founder");
    const order = actors.filter((a) => ids.includes(a.id)).sort((p, q) => p.x! - q.x!).map((a) => a.id);
    for (let i = 1; i < order.length; i++) expect(back.includes(order[i]) && back.includes(order[i - 1])).toBe(false);
  });

  it("whoever hands something over stays at the receiver's depth", () => {
    const raw = { ...scene(["founder", "helper"], [{ who: "founder", does: "give", to: "helper" }]), holding: { founder: "mug" } };
    const actors = go(raw).scene.actors as A[];
    expect(actors.filter((a) => a.row === "back")).toEqual([]);
  });

  it("group members start a little apart and play at slightly different sizes", () => {
    // Three bodies (no foreground watchers): both members of a pair cheer.
    const c = [founder(), { ...crowd(), count: 2 } as CastItem, mug()];
    const ids = ["founder", "crowd-1", "crowd-2"];
    const r = go(scene(ids, ids.slice(1).map((who) => ({ who, does: "cheer" }))), c);
    const cheers = (r.scene.clips as C[]).filter((q) => q.params?.motion === "cheer");
    expect(cheers.length).toBe(2);
    expect(new Set(cheers.map((q) => q.t0)).size).toBe(cheers.length);
    const lags = cheers.map((q) => q.t0).sort((a, b) => a - b);
    expect(lags[1] - lags[0]).toBeGreaterThan(0);
    expect(lags[0]).toBeGreaterThanOrEqual(GROUP_LAG.min);
    const amps = cheers.map((q) => Number(q.params?.amplitude ?? 1));
    for (const a of amps) expect(Math.abs(a - 1)).toBeLessThanOrEqual(0.1 + 1e-9);
  });
});
