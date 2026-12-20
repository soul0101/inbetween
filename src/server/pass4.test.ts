// Direction pass 4: props on surfaces, light rules, fore watchers clear of corner pieces, places
// dressed for the script's world.
import { describe, expect, it } from "vitest";
import type { PlaceSpec, SetPiece } from "@/engine/spec";
import type { CastItem, PlaceItem } from "@/studio/contract";
import { founder, helper, mug as mugItem, sceneBase } from "./__fixtures__/answers";
import { fakeProvider } from "./__fixtures__/helpers";
import { FORE_X, compileBlocking, foreSpots } from "./blocking";
import { PAYOFF_WARM_MIN, checkBreakdown } from "./departments/breakdown";
import { darkCalledFor, drawPlace } from "./departments/draw";
import { SURFACE_KINDS, dressPlace, placeProblems } from "./places";
import { BREAKDOWN_SYSTEM } from "./prompts/breakdown";
import { placeSystem, placeUser } from "./prompts/draw";
import { repairScene } from "./validate";
import { SMALL_PROP_H, seatProps, sitsOnSurface, surfaceSpots } from "./surfaces";

const sp = (kind: SetPiece["kind"], plane: SetPiece["plane"], x: number, y?: number, id: string = kind): SetPiece => ({ id, kind, label: kind, plane, x, ...(y !== undefined ? { y } : {}) });
const office = (pieces: SetPiece[]): PlaceSpec => ({ kind: "interior", time: "day", wall: { color: "#7FA3A8", pattern: "plain", accent: "#5E8288" }, ground: { color: "#A8784E", pattern: "boards" }, view: "city", pieces });
/** A mug drawn about 90 px tall on stage. */
const mug = (): CastItem => {
  const m = mugItem();
  return { ...m, spec: { ...m.spec!, scale: 0.4 } };
};
const cast = (): CastItem[] => [founder(), helper(), mug()];
const placeItem = (spec: PlaceSpec, id = "office"): PlaceItem => ({ id, name: "Office", kind: "place", features: [], color: null, status: "ready", spec });

describe("surfaces", () => {
  it("a desk's top is its surface; a table's rims; nothing on a bookcase", () => {
    const spots = surfaceSpots(office([sp("desk", "floor", 300), sp("table", "floor", 1600), sp("bookcase", "floor", 1800)]));
    const desk = spots.find((s) => s.piece === "desk")!;
    expect(desk.x).toBe(300);
    // the desk stands on the floor line at y 828 and its top is 176 above it
    expect(desk.y).toBeGreaterThan(630);
    expect(desk.y).toBeLessThan(670);
    expect(spots.filter((s) => s.piece === "table")).toHaveLength(2);
    expect(spots.some((s) => s.piece === "bookcase")).toBe(false);
  });

  it("small props sit side by side on one surface while there is room", () => {
    const seats = seatProps([{ id: "a", width: 40 }, { id: "b", width: 40 }, { id: "c", width: 200 }], [{ piece: "desk", x: 300, y: 650, room: 140 }]);
    expect(seats.get("a")!.y).toBe(650);
    expect(seats.get("b")!.x).toBeGreaterThan(seats.get("a")!.x + 40);
    expect(seats.has("c")).toBe(false);
  });

  it("a prop drawn under SMALL_PROP_H sits on a surface; a big standing one does not", () => {
    const small = cast().find((c) => c.id === "mug")!;
    expect(sitsOnSurface(small)).toBe(true);
    const big = { ...small, spec: { ...(small.spec as object), height: 400, scale: 1 } } as CastItem;
    expect(sitsOnSurface(big)).toBe(false);
    expect(SMALL_PROP_H).toBe(150);
  });

  it("blocking puts a small standing prop on the desk (x and y) and keeps it out of the cast's slots", () => {
    const place = placeItem(office([sp("window", "wall", 330, 300), sp("desk", "floor", 1600)]));
    const raw = {
      start: ["founder", "mug"],
      beats: [
        { kind: "action", seconds: 2, lineup: ["founder", "mug"], acts: [{ who: "founder", does: "pick-up", prop: "mug" }] },
        { kind: "hold", seconds: 0.8, lineup: ["founder"], acts: [] },
      ],
    };
    const r = compileBlocking(raw, { base: sceneBase({ line: "She picks up the mug.", place: "office" }), cast: [...cast(), place], index: 1 });
    const mug = (r.scene.actors as { id: string; x?: number; y?: number }[]).find((a) => a.id === "mug")!;
    expect(mug.y).toBeDefined();
    expect(Math.abs(mug.x! - 1600)).toBeLessThan(80);
    // she walks to the desk to pick it up
    const walk = (r.scene.clips as { actor: string; verb: string; params?: { x?: number } }[]).find((c) => c.actor === "founder" && (c.verb === "move" || c.verb === "enter"));
    expect(walk?.params?.x).toBeGreaterThan(1300);
  });

  it("a small prop held from the start and put down later is declared on the nearest surface; the holder walks there first", () => {
    const place = placeItem(office([sp("window", "wall", 330, 300), sp("desk", "floor", 1600), sp("table", "floor", 300)]));
    const raw = {
      start: ["founder"],
      holding: { founder: "mug" },
      beats: [
        { kind: "action", seconds: 2, lineup: ["founder"], acts: [{ who: "founder", does: "point" }] },
        { kind: "action", seconds: 2, lineup: ["founder"], acts: [{ who: "founder", does: "putdown" }] },
        { kind: "hold", seconds: 0.8, lineup: ["founder"], acts: [] },
      ],
    };
    const r = compileBlocking(raw, { base: sceneBase({ line: "She puts the mug down.", place: "office" }), cast: [...cast(), place], index: 1 });
    type A = { id: string; rig: string; x?: number; y?: number; prop?: string };
    type C = { actor: string; verb: string; t0: number; params?: { x?: number; motion?: string } };
    const actors = r.scene.actors as A[];
    const clips = r.scene.clips as C[];
    const founder = actors.find((a) => a.id === "founder")!;
    const mugActor = actors.find((a) => a.id === "mug")!;
    // the holder's prop names the declared prop actor, which stands on a surface
    expect(founder.prop).toBe("mug");
    expect(mugActor.rig).toBe("mug");
    expect(mugActor.y).toBeDefined();
    const spots = surfaceSpots(place.spec);
    const spot = spots.find((p) => p.x === mugActor.x && p.y === mugActor.y);
    expect(spot).toBeDefined();
    // the nearest surface to where she stands, and she is within reach (180 px) at the put-down
    const putdown = clips.find((c) => c.actor === "founder" && c.params?.motion === "putdown")!;
    const lastMove = clips.filter((c) => c.actor === "founder" && (c.verb === "move" || c.verb === "enter") && c.t0 < putdown.t0).pop();
    const standX = lastMove?.params?.x ?? founder.x!;
    expect(Math.abs(standX - spot!.x)).toBeLessThanOrEqual(180);
    const startX = founder.x!;
    const nearest = [...spots].sort((p, q) => Math.abs(p.x - startX) - Math.abs(q.x - startX))[0];
    expect(spot!.piece).toBe(nearest.piece);
    // and the scene passes the studio's own checks with the prop actor kept on the surface
    const checked = repairScene(r.scene, { base: sceneBase({ line: "She puts the mug down.", place: "office" }), cast: [...cast(), place] });
    expect(checked.errors).toEqual([]);
    expect(checked.value.actors.find((a) => a.id === "mug")).toMatchObject({ x: mugActor.x, y: mugActor.y });
    expect(checked.value.actors.find((a) => a.id === "founder")?.prop).toBe("mug");
  });

  it("a put-down with no surface in the place keeps the floor form (no prop actor declared)", () => {
    const place = placeItem(office([sp("window", "wall", 330, 300), sp("bookcase", "floor", 1700)]));
    const raw = { start: ["founder"], holding: { founder: "mug" }, beats: [{ kind: "action", seconds: 2, lineup: ["founder"], acts: [{ who: "founder", does: "putdown" }] }] };
    const r = compileBlocking(raw, { base: sceneBase({ line: "She puts the mug down.", place: "office" }), cast: [...cast(), place], index: 1 });
    expect((r.scene.actors as { id: string }[]).some((a) => a.id === "mug")).toBe(false);
  });

  it("without a surface in the place, the prop stays where blocking stands it (on the floor)", () => {
    const place = placeItem(office([sp("window", "wall", 330, 300), sp("bookcase", "floor", 1700)]));
    const raw = { start: ["founder", "mug"], beats: [{ kind: "action", seconds: 2, lineup: ["founder", "mug"], acts: [{ who: "founder", does: "point", to: "mug" }] }] };
    const r = compileBlocking(raw, { base: sceneBase({ line: "She points at the mug.", place: "office" }), cast: [...cast(), place], index: 1 });
    expect((r.scene.actors as { id: string; y?: number }[]).find((a) => a.id === "mug")?.y).toBeUndefined();
  });

  it("set dressing adds a surface when the film has props and the place has none", () => {
    const bare = { kind: "interior", wall: { color: "#7FA3A8" }, pieces: [sp("window", "wall", 330, 300), sp("clock", "wall", 960, 200), sp("frame", "wall", 1600, 260), sp("bookcase", "floor", 1700), sp("plant", "floor", 200)] };
    expect(dressPlace(bare, { tops: [] }).spec.pieces.some((p) => SURFACE_KINDS.has(p.kind))).toBe(false);
    const with_ = dressPlace(bare, { tops: [], needsSurface: true }).spec;
    expect(with_.pieces.some((p) => p.plane === "floor" && SURFACE_KINDS.has(p.kind))).toBe(true);
    expect(placeProblems(with_)).toEqual([]);
    const street = dressPlace({ kind: "exterior", pieces: [sp("building", "mid", 250), sp("tree", "mid", 1640), sp("bush", "front", 100)] }, { tops: [], needsSurface: true }).spec;
    expect(street.pieces.some((p) => p.plane === "floor" && SURFACE_KINDS.has(p.kind))).toBe(true);
  });
});

describe("light", () => {
  it("dusk and night only when the script's words call for them", () => {
    const answer = { kind: "interior", time: "dusk", wall: { color: "#7FA3A8" }, pieces: [] };
    expect(dressPlace(answer, { tops: [], darkAllowed: false }).spec.time).toBe("day");
    expect(dressPlace({ ...answer, time: "night" }, { tops: [], darkAllowed: false }).spec.time).toBe("morning");
    expect(dressPlace(answer, { tops: [], darkAllowed: true }).spec.time).toBe("dusk");
    expect(darkCalledFor("They work late at night.\nThe end.")).toBe(true);
    expect(darkCalledFor("Maya's team has one week to ship their new app.")).toBe(false);
  });

  it("colour script: four or more scenes in one place and no time in any line: the payoff turns golden", () => {
    const person = { id: "maya", name: "Maya", kind: "character", features: ["teal jacket"], count: 1 };
    const place = { id: "office", name: "Office", kind: "place", features: ["rows of desks"] };
    const scene = { place: "office", mentions: [{ castId: "maya", phrase: "Maya" }] };
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `Maya works on step ${i + 1}.`);
    const four = checkBreakdown(lines(PAYOFF_WARM_MIN))({ title: "T", cast: [person, place], scenes: Array(PAYOFF_WARM_MIN).fill(scene) });
    expect(four.value.scenes.map((s) => s.time)).toEqual([undefined, undefined, undefined, "golden"]);
    const three = checkBreakdown(lines(3))({ title: "T", cast: [person, place], scenes: Array(3).fill(scene) });
    expect(three.value.scenes.every((s) => !s.time)).toBe(true);
    const said = [...lines(3), "Maya works late at night."];
    const night = checkBreakdown(said)({ title: "T", cast: [person, place], scenes: Array(4).fill(scene) });
    expect(night.value.scenes.map((s) => s.time)).toEqual([undefined, undefined, undefined, "night"]);
  });
});

describe("fore watchers clear the corner pieces", () => {
  it("stand just past a foreground piece's drawn box, the clearer side first", () => {
    const plain = foreSpots(undefined);
    expect(plain).toEqual([FORE_X.left, FORE_X.right]);
    const plantLeft = placeItem(office([sp("plant", "front", 90)]));
    const [first, second] = foreSpots(plantLeft);
    // the left plant's box reaches x 413: the right side is clearer, then the left past the plant
    expect(first).toBe(FORE_X.right);
    expect(second).toBeGreaterThan(413 + 100);
  });
});

describe("places fit the script's world (prompt and dressing, offline)", () => {
  it("the breakdown prompt names places for the script's own world, never borrowed", () => {
    expect(BREAKDOWN_SYSTEM).toMatch(/named for THIS script's world/);
    expect(BREAKDOWN_SYSTEM).toMatch(/"Office"/);
    expect(BREAKDOWN_SYSTEM).toMatch(/never borrow features/);
  });

  it("the place prompt asks for the script's world, bright light and a surface; its examples are an office and a street", () => {
    const sys = placeSystem();
    expect(sys).toMatch(/Dress it for this script's world/);
    expect(sys).toMatch(/"morning" or "day" unless/);
    expect(sys).toMatch(/somewhere to sit/);
    expect(sys).toMatch(/^office: /m);
    expect(sys).toMatch(/^street: /m);
    expect(sys).not.toMatch(/drawing desks/);
  });

  it("a studio gets the library studio as its closest example; an office and a street rely on the system examples", () => {
    expect(placeUser({ name: "Studio", features: ["drawing desks"] }, "x", [], [])).toMatch(/A studio from the library/);
    expect(placeUser({ name: "Office", features: [] }, "x", [], [])).not.toMatch(/from the library/);
    expect(placeUser({ name: "City Street", features: [] }, "x", [], [])).not.toMatch(/from the library/);
  });

  it("three answers (a studio, an office, a street) dress into usable places with a surface", async () => {
    const answers: Record<string, unknown> = {
      studio: { kind: "interior", time: "dusk", wall: { color: "#B07A5A", pattern: "panels" }, pieces: [sp("window", "wall", 360, 300), sp("easel", "floor", 300), sp("desk", "floor", 1600), sp("plant", "front", 90)] },
      office: { kind: "interior", time: "day", wall: { color: "#8FA3B8", pattern: "plain" }, pieces: [sp("window", "wall", 1500, 300), sp("whiteboard", "wall", 400, 280), sp("screen", "wall", 960, 200), sp("desk", "floor", 300), sp("server", "floor", 1700), sp("chair", "front", 1840)] },
      street: { kind: "exterior", time: "day", pieces: [sp("shopfront", "mid", 300), sp("building", "mid", 1600), sp("streetlamp", "floor", 1450), sp("bush", "front", 100)] },
    };
    const script = "Maya's team has one week to ship their new app.\nShe walks down the street.";
    for (const [id, answer] of Object.entries(answers)) {
      const item: PlaceItem = { id, name: id, kind: "place", features: [], color: null, status: "proposed" };
      const out = await drawPlace(item, script, [{ id: "app", name: "App", kind: "prop", features: [] }], { provider: fakeProvider([JSON.stringify(answer)]) });
      expect(placeProblems(out.spec), id).toEqual([]);
      expect(["morning", "day", "golden"], id).toContain(out.spec.time);
      expect(out.spec.pieces.some((p) => p.plane === "floor" && SURFACE_KINDS.has(p.kind)), id).toBe(true);
      expect(out.spec.kind, id).toBe(id === "street" ? "exterior" : "interior");
    }
  });
});
