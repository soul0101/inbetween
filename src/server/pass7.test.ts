// Direction pass 7: prop sizes capped and matched, bystanders follow a heavy mood, things that
// break, small boxes in the foreground.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MOTION_CATALOG, captionTiming } from "@/engine";
import type { PropSpec } from "@/engine/spec";
import type { CastItem, SceneDoc } from "@/studio/contract";
import { compileBlocking } from "./blocking";
import { checkDrawnProp } from "./departments/draw";
import { FRONT_BOXES_MAX, dressPlace } from "./places";
import { placeSystem } from "./prompts/draw";
import { CARRY_CM, UNITS_PER_CM, sizeProp } from "./propsize";
import { repairScene } from "./validate";

type Bakery = { script: string; cast: CastItem[]; scenes: SceneDoc[] };
const bakery = (): Bakery => JSON.parse(readFileSync(path.join(process.cwd(), "fixtures/pass6/bakery.json"), "utf8"));
function compile(p: Bakery, i: number, raw: unknown) {
  const base: SceneDoc = { ...p.scenes[i], actors: [], clips: [], camera: [] };
  const r = compileBlocking(raw, { base, cast: p.cast, index: i, last: i === p.scenes.length - 1 });
  const v = repairScene(r.scene, { base, cast: p.cast });
  return { notes: r.notes, scene: v.value, errors: v.errors };
}
const cmOf = (s: PropSpec) => ({ h: (s.height * (s.scale ?? 1)) / UNITS_PER_CM, w: (s.width * (s.scale ?? 1)) / UNITS_PER_CM });
const oven = (w: number, h: number): PropSpec => ({ svg: `<rect width="${w}" height="${h}" fill="#888"/>`, width: w, height: h });

describe("prop size", () => {
  it("a thing people carry or set down is at most about 110 cm tall and 120 cm wide", () => {
    const s = cmOf(sizeProp(oven(160, 180), 180, "floor").spec);
    expect(s.h).toBeLessThanOrEqual(CARRY_CM.height + 1);
    expect(s.w).toBeLessThanOrEqual(CARRY_CM.width + 1);
    const wide = cmOf(sizeProp(oven(300, 100), 250, "floor").spec);
    expect(wide.w).toBeLessThanOrEqual(CARRY_CM.width + 1);
  });

  it("two props of one kind in a film come out the same size within 10%", () => {
    const others = [
      { id: "old-oven", name: "Old Oven", kind: "prop" as const, features: [] },
      { id: "new-oven", name: "New Oven", kind: "prop" as const, features: [] },
      { id: "coffee-mug", name: "Coffee mug", kind: "prop" as const, features: [] },
    ];
    const old = checkDrawnProp(others[0], others)({ ...oven(140, 160), realCm: 90, use: "floor" }).value;
    const neu = checkDrawnProp(others[1], others)({ ...oven(160, 180), realCm: 180, use: "floor" }).value;
    const a = cmOf(old);
    const b = cmOf(neu);
    expect(Math.abs(a.h - b.h) / Math.max(a.h, b.h)).toBeLessThanOrEqual(0.1);
    expect(b.h).toBeLessThanOrEqual(CARRY_CM.height + 1);
  });

  it("only scenery and vehicles may be taller than a person", () => {
    const bus = cmOf(sizeProp(oven(400, 200), 300, "floor", { name: "Red bus" }).spec);
    expect(Math.max(bus.w, bus.h)).toBeGreaterThan(170);
    const crate = cmOf(sizeProp(oven(100, 200), 300, "floor", { name: "Big crate" }).spec);
    expect(crate.h).toBeLessThanOrEqual(CARRY_CM.height + 1);
  });
});

const scene3 = {
  start: ["rosa", "customers", "old-oven"],
  beats: [
    { kind: "action", seconds: 2.5, lineup: ["customers", "rosa", "old-oven"], acts: [{ who: "old-oven", does: "pulse" }, { who: "customers", does: "wave", to: "rosa" }] },
    { kind: "reaction", seconds: 2, lineup: ["customers", "rosa", "old-oven"], acts: [{ who: "rosa", does: "shrug" }, { who: "customers", does: "cheer", face: "happy" }] },
    { kind: "hold", seconds: 0.8, lineup: ["customers", "rosa", "old-oven"], acts: [] },
  ],
};

describe("bystanders follow a heavy mood", () => {
  it("Rosa looks worried: the customers do not grin, wave, cheer or clap; they look to her, worried", () => {
    const r = compile(bakery(), 2, scene3);
    expect(r.errors).toEqual([]);
    const doc = r.scene;
    const customers = doc.actors.filter((a) => a.rig === "customers").map((a) => a.id);
    expect(customers.length).toBeGreaterThan(0);
    const word = captionTiming(bakery().scenes[2].caption!.text, doc.duration).starts[7];
    for (const id of customers) {
      const mine = doc.clips.filter((c) => c.actor === id);
      expect(mine.some((c) => c.verb === "emote" && ["happy", "proud", "warm"].includes(String(c.params?.emotion))), id).toBe(false);
      expect(mine.some((c) => c.verb === "do" && ["cheer", "wave", "clap", "jump"].includes(String(c.params?.motion))), id).toBe(false);
      expect(mine.some((c) => c.verb === "emote" && c.params?.emotion === "worried" && c.t0 <= word + 0.01)).toBe(true);
    }
  });

  it("a positive line leaves them be: everyone cheers", () => {
    const r = compile(bakery(), 3, {
      start: ["rosa"],
      beats: [
        { kind: "action", seconds: 2.5, lineup: ["rosa", "neighbours", "new-oven"], acts: [{ who: "neighbours", does: "carry", prop: "new-oven" }] },
        { kind: "reaction", seconds: 2, lineup: ["rosa", "neighbours"], acts: [{ who: "rosa", does: "cheer" }, { who: "neighbours", does: "cheer" }] },
        { kind: "hold", seconds: 0.9, lineup: ["rosa", "neighbours"], acts: [] },
      ],
    });
    expect(r.scene.clips.some((c) => c.actor.startsWith("neighbours") && c.verb === "do" && c.params?.motion === "cheer")).toBe(true);
  });
});

describe("things that break", () => {
  const hasBreak = MOTION_CATALOG.some((m) => m.id === "break");

  it("the old oven breaks at its caption word and Rosa reacts, shocked, then worried", () => {
    const r = compile(bakery(), 2, scene3);
    expect(r.errors).toEqual([]);
    const doc = r.scene;
    const word = captionTiming(bakery().scenes[2].caption!.text, doc.duration).starts[3];
    const brk = doc.clips.find((c) => c.actor === "old-oven" && c.verb === "do" && (c.params?.motion === "break" || c.params?.motion === "shake"))!;
    expect(brk).toBeTruthy();
    expect(brk.t0).toBeCloseTo(word, 1);
    // nothing else the oven does after it breaks
    expect(doc.clips.filter((c) => c.actor === "old-oven" && c.verb === "do" && c.t0 > brk.t0)).toEqual([]);
    const react = doc.clips.find((c) => c.actor === "rosa" && c.verb === "do" && c.params?.motion === "react")!;
    expect(react.t0).toBeGreaterThanOrEqual(brk.t0);
    expect(react.t0).toBeLessThan(brk.t0 + 0.5);
    const faces = doc.clips.filter((c) => c.actor === "rosa" && c.verb === "emote").sort((a, b) => a.t0 - b.t0);
    const shocked = faces.find((c) => c.params?.emotion === "shocked" && c.t0 >= brk.t0 - 0.01)!;
    expect(shocked).toBeTruthy();
    expect(faces[faces.length - 1].params?.emotion).toBe("worried");
  });

  it("uses the engine's \"break\" motion", () => {
    expect(hasBreak).toBe(true);
    const doc = compile(bakery(), 2, scene3).scene;
    expect(doc.clips.some((c) => c.actor === "old-oven" && c.params?.motion === "break")).toBe(true);
  });
});

describe("front piece", () => {
  it("boxes stand in front only small; the prompt prefers a plant indoors", () => {
    const r = dressPlace({ kind: "interior", pieces: [{ id: "flour-boxes", kind: "boxes", label: "flour boxes", plane: "front", x: 1820, scale: 1.4 }] }, { tops: [] });
    const front = r.spec.pieces.find((q) => q.plane === "front")!;
    if (front.kind === "boxes") expect(front.scale ?? 1).toBeLessThanOrEqual(FRONT_BOXES_MAX);
    expect(placeSystem()).toMatch(/best a plant/);
  });
});

describe("compact rows", () => {
  it("bakery scene 4 (four bodies, two ovens) stands within about 1100 px, centred, the oven set down by the group", () => {
    const r = compile(bakery(), 3, {
      start: ["rosa", "old-oven"],
      beats: [
        { kind: "set-up", seconds: 1.5, lineup: ["rosa", "old-oven", "neighbours-1", "neighbours-2", "neighbours-3", "new-oven"], acts: [{ who: "new-oven", does: "slide" }, { who: "rosa", does: "wave", to: "neighbours-1" }] },
        { kind: "action", seconds: 2, lineup: ["rosa", "old-oven", "neighbours-1", "neighbours-2", "neighbours-3", "new-oven"], acts: [{ who: "neighbours-1", does: "lift", prop: "new-oven" }, { who: "neighbours-2", does: "lift", prop: "new-oven" }, { who: "neighbours-3", does: "lift", prop: "new-oven" }] },
        { kind: "reaction", seconds: 1.8, lineup: ["old-oven", "rosa", "neighbours-1", "new-oven", "neighbours-2", "neighbours-3"], acts: [{ who: "rosa", does: "cheer" }] },
        { kind: "hold", seconds: 0.8, lineup: ["old-oven", "rosa", "neighbours-1", "new-oven", "neighbours-2", "neighbours-3"], acts: [] },
      ],
    });
    expect(r.errors).toEqual([]);
    const doc = r.scene;
    const xs: number[] = [];
    for (const a of doc.actors) if (typeof a.x === "number") xs.push(a.x);
    for (const c of doc.clips) if ((c.verb === "move" || c.verb === "enter") && typeof c.params?.x === "number") xs.push(c.params.x as number);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(1100);
    expect(Math.abs((Math.max(...xs) + Math.min(...xs)) / 2 - 960)).toBeLessThan(200);
    const oven = doc.actors.find((a) => a.id === "new-oven")!.x!;
    const carriers = doc.clips.filter((c) => c.verb === "enter" && c.actor.startsWith("neighbours")).map((c) => Number(c.params?.x));
    expect(oven).toBeGreaterThanOrEqual(Math.min(...carriers) - 1);
    expect(oven).toBeLessThanOrEqual(Math.max(...carriers) + 1);
  });
});
