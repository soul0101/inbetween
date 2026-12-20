// Direction pass 6, from the live bakery run: no drawn foreground slabs, named feelings show,
// the lead never watches from the fore row, the main row clear of the corner piece, a group
// carries a big prop in, "add" notes add, and a street has life at its sides.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { captionTiming } from "@/engine";
import { drawPiece } from "@/engine/sets";
import type { PlaceSpec, SetPiece } from "@/engine/spec";
import type { CastItem, SceneDoc } from "@/studio/contract";
import { compileBlocking, rowBounds } from "./blocking";
import { asksToAdd, checkNote } from "./departments/note";
import { namedFeelings } from "./faces";
import { CLEAR, DRAWN_SCALE_MAX, dressPlace, pieceRule, placeProblems, propWords } from "./places";
import { placeSystem } from "./prompts/draw";
import { repairScene } from "./validate";

type Bakery = { script: string; cast: CastItem[]; scenes: SceneDoc[] };
const bakery = (): Bakery => JSON.parse(readFileSync(path.join(process.cwd(), "fixtures/pass6/bakery.json"), "utf8"));
const placeOf = (p: Bakery, id: string) => p.cast.find((c) => c.id === id) as CastItem & { spec: PlaceSpec };
const blank = (s: SceneDoc): SceneDoc => ({ ...s, actors: [], clips: [], camera: [] });

/** Compiles a scene of the bakery film from a hand-written blocking like the model's. */
function compile(p: Bakery, i: number, raw: unknown) {
  const base = blank(p.scenes[i]);
  const r = compileBlocking(raw, { base, cast: p.cast, index: i, last: i === p.scenes.length - 1 });
  const v = repairScene(r.scene, { base, cast: p.cast });
  return { notes: r.notes, scene: v.value, errors: v.errors };
}

const holdFrom = (doc: { duration: number; clips: { t1: number; verb: string }[] }) => Math.max(...doc.clips.filter((c) => c.verb === "emote").map((c) => c.t1));

describe("front plane", () => {
  const cobbles = (): PlaceSpec => {
    const street = placeOf(bakery(), "street").spec;
    return { ...street, pieces: street.pieces.map((q) => ({ ...q })) };
  };

  it("a drawn piece never stands in front: the street's cobblestones go to the floor or mid, and a catalog piece takes the corner", () => {
    const r = dressPlace(cobbles(), { tops: [] });
    const front = r.spec.pieces.filter((q) => q.plane === "front");
    expect(front).toHaveLength(1);
    expect(front[0].kind).not.toBe("drawn");
    expect(pieceRule(front[0].kind)!.planes).toContain("front");
    for (const q of r.spec.pieces.filter((q) => q.kind === "drawn")) {
      expect(["floor", "mid"]).toContain(q.plane);
      expect(q.scale ?? 1).toBeLessThanOrEqual(DRAWN_SCALE_MAX);
    }
    expect(placeProblems(r.spec)).toEqual([]);
  });

  it("drawn pieces anywhere are clamped so they cannot dominate the frame", () => {
    const svg = '<rect x="0" y="0" width="300" height="200" fill="#888"/>';
    const r = dressPlace(
      { kind: "interior", pieces: [{ id: "slab", kind: "drawn", label: "slab", plane: "floor", x: 300, scale: 1.6, width: 300, height: 200, svg }] },
      { tops: [] },
    );
    const slab = r.spec.pieces.find((q) => q.kind === "drawn");
    if (slab) expect(slab.scale ?? 1).toBeLessThanOrEqual(DRAWN_SCALE_MAX);
  });

  it("the draw prompt says so", () => {
    const sys = placeSystem();
    expect(sys).toMatch(/never goes on the "front" plane/);
    expect(sys).toMatch(new RegExp(`scale is at most ${DRAWN_SCALE_MAX}`));
  });
});

describe("feelings the line names", () => {
  it("reads who and what", () => {
    expect(namedFeelings("Her old oven breaks and Rosa looks worried.")).toEqual([{ emotion: "worried", word: 7, at: 35, everyone: false }]);
    const f = namedFeelings("The neighbours carry in a new oven and everyone cheers.");
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ emotion: "happy", everyone: true });
  });

  it("Rosa looks worried: worried from the caption word to the final stillness", () => {
    const p = bakery();
    const r = compile(p, 2, {
      start: ["customers", "rosa"],
      beats: [
        { kind: "action", seconds: 2.5, lineup: ["customers", "rosa", "old-oven"], acts: [{ who: "old-oven", does: "pulse" }] },
        { kind: "reaction", seconds: 2, lineup: ["customers", "rosa", "old-oven"], acts: [{ who: "rosa", does: "react" }, { who: "customers", does: "nod" }] },
        { kind: "hold", seconds: 0.8, lineup: ["customers", "rosa", "old-oven"], acts: [] },
      ],
    });
    expect(r.errors).toEqual([]);
    const doc = r.scene;
    const word = captionTiming(p.scenes[2].caption!.text, doc.duration).starts[7];
    const rosa = doc.clips.filter((c) => c.actor === "rosa" && c.verb === "emote");
    const worried = rosa.find((c) => c.params?.emotion === "worried")!;
    expect(worried.t0).toBeCloseTo(Math.min(word, worried.t1 - 1.2), 1);
    expect(worried.t0).toBeLessThanOrEqual(word + 0.01);
    // nothing changes her face after it starts, and it holds to the stillness
    expect(rosa.filter((c) => c.t0 > worried.t0)).toEqual([]);
    expect(worried.t1).toBeGreaterThan(doc.duration - 1.5);
    expect(worried.t1).toBeLessThan(doc.duration);
  });

  it("everyone cheers: every character present is happy from the word on", () => {
    const p = bakery();
    const r = compile(p, 3, {
      start: ["rosa"],
      beats: [
        { kind: "action", seconds: 2.5, lineup: ["rosa", "neighbours", "new-oven"], acts: [{ who: "neighbours", does: "carry", prop: "new-oven" }] },
        { kind: "reaction", seconds: 2, lineup: ["rosa", "neighbours"], acts: [{ who: "rosa", does: "cheer" }, { who: "neighbours", does: "cheer" }] },
        { kind: "hold", seconds: 0.9, lineup: ["rosa", "neighbours"], acts: [] },
      ],
    });
    expect(r.errors).toEqual([]);
    const doc = r.scene;
    const word = captionTiming(p.scenes[3].caption!.text, doc.duration).starts[9];
    for (const id of ["rosa", "neighbours-1", "neighbours-2", "neighbours-3"]) {
      const mine = doc.clips.filter((c) => c.actor === id && c.verb === "emote");
      const happy = mine.find((c) => c.params?.emotion === "happy" && c.t0 <= word + 0.01 && c.t1 >= holdFrom(doc) - 0.01);
      expect(happy, id).toBeTruthy();
      expect(mine.filter((c) => c.t0 > happy!.t0)).toEqual([]);
    }
  });
});

describe("the lead and the rows", () => {
  it("the lead is never a fore-row watcher, and sits out a scene that is about others", () => {
    const p = bakery();
    const r = compile(p, 1, {
      start: [],
      beats: [
        { kind: "action", seconds: 2.5, lineup: ["rosa", "customers"], acts: [{ who: "customers", does: "enter" }] },
        { kind: "reaction", seconds: 2, lineup: ["rosa", "customers"], acts: [{ who: "rosa", does: "nod" }] },
        { kind: "hold", seconds: 0.8, lineup: ["rosa", "customers"], acts: [] },
      ],
    });
    expect(r.errors).toEqual([]);
    const rosa = r.scene.actors.find((a) => a.id === "rosa");
    expect(rosa?.row).not.toBe("fore");
    expect(rosa).toBeUndefined();
  });

  it("a lead the line names is never in the fore row", () => {
    const p = bakery();
    const r = compile(p, 2, {
      start: ["rosa", "customers"],
      beats: [
        { kind: "action", seconds: 2.5, lineup: ["customers", "rosa", "old-oven"], acts: [{ who: "old-oven", does: "pulse" }] },
        { kind: "hold", seconds: 0.8, lineup: ["customers", "rosa", "old-oven"], acts: [] },
      ],
    });
    expect(r.scene.actors.find((a) => a.id === "rosa")!.row).not.toBe("fore");
  });

  it("the main row stands clear of the foreground piece's box", () => {
    const p = bakery();
    const place = placeOf(p, "bakery");
    const plant = place.spec.pieces.find((q) => q.plane === "front")!;
    const box = drawPiece(plant, { interior: true }).box;
    const b = rowBounds(place);
    expect(b.max).toBeLessThanOrEqual(box.x - 60);
    const r = compile(p, 2, {
      start: ["customers", "rosa"],
      beats: [
        { kind: "action", seconds: 2.5, lineup: ["customers", "rosa", "old-oven"], acts: [{ who: "old-oven", does: "pulse" }] },
        { kind: "hold", seconds: 0.8, lineup: ["customers", "rosa", "old-oven"], acts: [] },
      ],
    });
    expect(r.errors).toEqual([]);
    const chars = new Set(["rosa", "customers"]);
    for (const a of r.scene.actors.filter((a) => chars.has(a.rig) && a.row !== "fore")) {
      const xs = [a.x, ...r.scene.clips.filter((c) => c.actor === a.id && (c.verb === "move" || c.verb === "enter")).map((c) => Number(c.params?.x))].filter((v): v is number => typeof v === "number");
      for (const v of xs) expect(v, a.id).toBeLessThan(box.x - 60);
    }
  });
});

describe("a group carries a big prop in", () => {
  it("the neighbours enter together from one side holding the oven and set it down on the floor", () => {
    const p = bakery();
    const r = compile(p, 3, {
      start: ["rosa"],
      beats: [
        { kind: "action", seconds: 2.5, lineup: ["rosa", "neighbours", "new-oven"], acts: [{ who: "neighbours", does: "carry", prop: "new-oven" }] },
        { kind: "reaction", seconds: 2, lineup: ["rosa", "neighbours"], acts: [{ who: "rosa", does: "cheer" }] },
        { kind: "hold", seconds: 0.9, lineup: ["rosa", "neighbours"], acts: [] },
      ],
    });
    expect(r.errors).toEqual([]);
    const doc = r.scene;
    const carriers = ["neighbours-1", "neighbours-2", "neighbours-3"];
    const enters = doc.clips.filter((c) => c.verb === "enter" && carriers.includes(c.actor));
    expect(enters).toHaveLength(3);
    expect(new Set(enters.map((c) => c.params?.from)).size).toBe(1);
    expect(new Set(enters.map((c) => c.t0)).size).toBe(1);
    // holding the oven from the first step
    for (const id of carriers) {
      const hold = doc.clips.find((c) => c.actor === id && c.verb === "hold" && c.params?.prop === "new-oven")!;
      expect(hold.t0).toBe(enters[0].t0);
      // carried low in front, not overhead (the engine's big-prop carry)
      expect(hold.params?.at).toBe("chest");
    }
    // the oven never enters (or stands) on its own, and is declared on the floor where it is set down
    expect(doc.clips.some((c) => c.actor === "new-oven" && c.verb === "enter")).toBe(false);
    const oven = doc.actors.find((a) => a.id === "new-oven")!;
    expect(oven).toBeTruthy();
    expect(oven.y).toBeUndefined();
    const put = doc.clips.filter((c) => carriers.includes(c.actor) && c.verb === "do" && c.params?.motion === "putdown");
    expect(put.length).toBeGreaterThan(0);
    expect(put[0].t0).toBeGreaterThanOrEqual(enters[0].t1 - 0.01);
  });
});

describe("notes that add", () => {
  it("knows an add note", () => {
    expect(asksToAdd("add a shelf with bread")).toBe(true);
    expect(asksToAdd("another plant by the door")).toBe(true);
    expect(asksToAdd("make the wall green")).toBe(false);
  });

  it("an add note refused as 'already there' is sent back; a 'no room' refusal stands", () => {
    const p = bakery();
    const ctx = { scope: { kind: "scene" as const, sceneId: "scene-1", focus: { plane: "wall" as const, label: "Wall" } }, cast: p.cast, scene: p.scenes[0], text: "add a shelf with bread" };
    const already = checkNote(ctx)({ refused: "The wall already has bread shelves." });
    expect(already.errors.join(" ")).toMatch(/ADD/);
    const noRoom = checkNote(ctx)({ refused: "There is no room on the wall for another shelf." });
    expect(noRoom.errors).toEqual([]);
    // an ordinary note that is already true is still refused politely
    const plain = checkNote({ ...ctx, text: "the wall has bread shelves" })({ refused: "The wall already has bread shelves." });
    expect(plain.errors).toEqual([]);
  });

  it("an add note that changes nothing is sent back", () => {
    const p = bakery();
    const ctx = { scope: { kind: "scene" as const, sceneId: "scene-1" }, cast: p.cast, scene: p.scenes[0], text: "add a shelf with bread" };
    const r = checkNote(ctx)({ changes: [{ summary: "The wall has bread shelves", ops: [{ target: { kind: "scene", id: "scene-1" }, op: "replace", path: "/duration", value: p.scenes[0].duration }] }] });
    expect(r.errors.join(" ")).toMatch(/ADD/);
  });
});

describe("streets have life at the sides", () => {
  it("an exterior with only shopfronts gets ground pieces at both sides, clear of the centre", () => {
    const sp = (kind: SetPiece["kind"], plane: SetPiece["plane"], x: number): SetPiece => ({ id: `${kind}-${x}`, kind, label: kind, plane, x });
    const r = dressPlace({ kind: "exterior", pieces: [sp("shopfront", "mid", 300), sp("shopfront", "mid", 960), sp("shopfront", "mid", 1600), sp("bush", "front", 100)] }, { tops: [] });
    const ground = r.spec.pieces.filter((q) => q.plane === "floor");
    expect(ground.some((q) => q.x < CLEAR.from)).toBe(true);
    expect(ground.some((q) => q.x > CLEAR.to)).toBe(true);
    expect(ground.every((q) => q.x < CLEAR.from || q.x > CLEAR.to)).toBe(true);
    expect(placeProblems(r.spec)).toEqual([]);
  });
});

describe("live bakery run follow-ups", () => {
  it("a group that arrives and lifts the oven a beat later carries it in from their entrance, then sets it down", () => {
    const p = bakery();
    // The model's blocking from the live run: the oven slides in on its own, the lift comes a beat later.
    const r = compile(p, 3, {
      start: ["rosa", "old-oven"],
      holding: {},
      beats: [
        { kind: "set-up", seconds: 1.5, lineup: ["rosa", "old-oven", "neighbours-1", "neighbours-2", "neighbours-3", "new-oven"], acts: [{ who: "new-oven", does: "slide" }, { who: "rosa", does: "wave", to: "neighbours-1" }, { who: "neighbours-1", does: "nod", to: "rosa" }] },
        { kind: "action", seconds: 2, lineup: ["rosa", "old-oven", "neighbours-1", "neighbours-2", "neighbours-3", "new-oven"], acts: [{ who: "neighbours-1", does: "lift", prop: "new-oven" }, { who: "neighbours-2", does: "lift", prop: "new-oven" }, { who: "neighbours-3", does: "lift", prop: "new-oven" }, { who: "rosa", does: "clap" }] },
        { kind: "reaction", seconds: 1.8, lineup: ["old-oven", "rosa", "neighbours-1", "new-oven", "neighbours-2", "neighbours-3"], acts: [{ who: "rosa", does: "cheer" }, { who: "neighbours-1", does: "cheer" }] },
        { kind: "hold", seconds: 0.8, lineup: ["old-oven", "rosa", "neighbours-1", "new-oven", "neighbours-2", "neighbours-3"], acts: [] },
      ],
    });
    expect(r.errors).toEqual([]);
    const doc = r.scene;
    expect(doc.clips.some((c) => c.actor === "new-oven" && c.verb === "enter")).toBe(false);
    const enters = doc.clips.filter((c) => c.verb === "enter" && c.actor.startsWith("neighbours"));
    expect(new Set(enters.map((c) => c.t0)).size).toBe(1);
    for (const e of enters) expect(doc.clips.some((c) => c.actor === e.actor && c.verb === "hold" && c.params?.prop === "new-oven" && c.params?.at === "chest" && c.t0 === e.t0)).toBe(true);
    expect(doc.clips.some((c) => c.verb === "do" && c.params?.motion === "putdown" && c.actor.startsWith("neighbours"))).toBe(true);
    expect(doc.actors.find((a) => a.id === "new-oven")?.x).toBeTypeOf("number");
  });

  it("a set piece that is one of the film's props is dropped (no drawn oven beside the oven prop)", () => {
    expect(propWords(["Old oven", "New oven"])).toEqual(["oven"]);
    const svg = '<rect x="0" y="0" width="120" height="150" fill="#555"/>';
    const r = dressPlace(
      { kind: "interior", pieces: [{ id: "oven", kind: "drawn", label: "oven", plane: "floor", x: 1600, width: 120, height: 150, svg }, { id: "counter", kind: "counter", label: "counter", plane: "floor", x: 340 }] },
      { tops: [], avoid: ["oven"] },
    );
    expect(r.spec.pieces.some((q) => q.label === "oven")).toBe(false);
    expect(r.fixes.join(" ")).toMatch(/prop of the film/);
  });
});
