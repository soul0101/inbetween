// Notes with a focus (a plane or piece picked in the layers list) and place patches.
import { beforeAll, describe, expect, it } from "vitest";
import type { CastItem, PlaceItem, SceneDoc, Scope } from "@/studio/contract";
import { animateAnswer, cast, sceneBase } from "./__fixtures__/answers";
import { fakeProvider } from "./__fixtures__/helpers";
import { animate } from "./departments/animate";
import { focusRule, noteTargets, settleChanges } from "./departments/note";
import { noteKey } from "./departments/keys";
import { noteUser } from "./prompts/note";
import { costumeTops, defaultPlace } from "./places";
import { scopeSchema } from "./schemas";

const place: PlaceItem = { id: "studio", name: "Studio", kind: "place", features: [], color: null, status: "ready", spec: defaultPlace({ name: "Studio", features: [] }, costumeTops(cast())) };
let built: SceneDoc;
beforeAll(async () => {
  const s = sceneBase({ status: "ready", duration: 7, actors: [{ id: "founder", rig: "founder", facing: 1 }] });
  built = (await animate(s, cast(), "", 1, 5, { provider: fakeProvider([animateAnswer()]) })).scene;
});
const scene = (): SceneDoc => ({ ...structuredClone(built), place: "studio", caption: { text: built.line, position: "bottom" } });
const allCast = (): CastItem[] => [...cast(), place];
const ctx = (focus: Scope extends infer S ? (S extends { focus?: infer F } ? F : never) : never) => {
  const s = scene();
  return { scope: { kind: "scene" as const, sceneId: s.id, focus }, cast: allCast(), scene: s };
};
const window = () => place.spec!.pieces.find((p) => p.kind === "window")!;

describe("scope focus", () => {
  it("is kept by the scope schema", () => {
    const r = scopeSchema.parse({ kind: "scene", sceneId: "s1", focus: { plane: "wall", piece: "window", label: "Wall · Window" } });
    expect(r).toMatchObject({ focus: { plane: "wall", piece: "window" } });
    expect(scopeSchema.parse({ kind: "character", castId: "a", focus: { plane: "wall", label: "Wall" } })).toMatchObject({ focus: { plane: "wall" } });
  });

  it("joins the note replay key only when present", () => {
    expect(noteKey({ kind: "scene", sceneId: "s1" }, "x")).not.toHaveProperty("focus");
    expect(noteKey({ kind: "scene", sceneId: "s1", focus: { plane: "wall", label: "Wall" } }, "x")).toHaveProperty("focus");
  });

  it("routes a wall-plane note to the place first", () => {
    const c = ctx({ plane: "wall", label: "Wall" });
    expect(noteTargets(c)).toEqual([{ kind: "cast", id: "studio" }]);
    expect(focusRule(c.scope, place)?.primary).toBe("place");
  });

  it("adds a whiteboard on the wall plane through the place's pieces", () => {
    const c = ctx({ plane: "wall", label: "Wall" });
    const r1 = settleChanges([{ summary: "A whiteboard hangs on the wall", ops: [{ target: { kind: "cast", id: "studio" }, op: "add", path: "/spec/pieces/-", value: { id: "board", kind: "whiteboard", plane: "wall", x: 1500, y: 260 } }] }], c);
    // The default studio's wall is full at the right: the note is told so, to make room.
    expect(r1.errors.join(" ")).toMatch(/no free place/);
    const frame = place.spec!.pieces.findIndex((p) => p.kind === "frame");
    const r2 = settleChanges([{ summary: "A whiteboard replaces the picture", ops: [
      { target: { kind: "cast", id: "studio" }, op: "remove", path: `/spec/pieces/${frame}` },
      { target: { kind: "cast", id: "studio" }, op: "add", path: "/spec/pieces/-", value: { id: "board", kind: "whiteboard", plane: "wall", x: 1500, y: 260 } },
    ] }], c);
    expect(r2.errors).toEqual([]);
    const r = r2;
    const after = r.docs.get("cast:studio") as PlaceItem;
    expect(after.spec!.pieces.some((p) => p.kind === "whiteboard")).toBe(true);
    // The pieces op becomes one replace of the dressed list.
    expect(r.changes[0].ops).toHaveLength(1);
    expect(r.changes[0].ops[0]).toMatchObject({ op: "replace", path: "/spec/pieces" });
  });

  it("adds a piece with no focus too (the re-sorted list is not misread)", () => {
    const c = { scope: { kind: "scene" as const, sceneId: scene().id }, cast: allCast(), scene: scene() };
    const r = settleChanges([{ summary: "A clock hangs high", ops: [{ target: { kind: "cast", id: "studio" }, op: "add", path: "/spec/pieces/-", value: { id: "wall-clock", kind: "clock", plane: "wall", x: 1850, y: 150 } }] }], c);
    expect(r.errors).toEqual([]);
    expect((r.docs.get("cast:studio") as PlaceItem).spec!.pieces.filter((p) => p.kind === "clock").length).toBeGreaterThanOrEqual(1);
  });

  it("makes a selected window bigger", () => {
    const w = window();
    const idx = place.spec!.pieces.indexOf(w);
    const c = ctx({ plane: "wall", piece: w.id, label: "Wall · Window" });
    expect(focusRule(c.scope, place)?.hint).toContain(w.id);
    const r = settleChanges([{ summary: "The window is bigger", ops: [{ target: { kind: "cast", id: "studio" }, op: "add", path: `/spec/pieces/${idx}/scale`, value: 1.3 }] }], c);
    expect(r.errors).toEqual([]);
    const after = (r.docs.get("cast:studio") as PlaceItem).spec!.pieces.find((p) => p.id === w.id)!;
    expect(after.scale ?? 1).toBeGreaterThan(w.scale ?? 1);
  });

  it("refuses scene paths when the focus is a place plane", () => {
    const c = ctx({ plane: "wall", label: "Wall" });
    const r = settleChanges([{ summary: "Longer", ops: [{ target: { kind: "scene", id: scene().id }, op: "replace", path: "/duration", value: 6 }] }], c);
    expect(r.errors.join(" ")).toMatch(/outside this note's scope|may not be changed/);
  });

  it("a wall focus may repaint the wall but not the ground", () => {
    const c = ctx({ plane: "wall", label: "Wall" });
    const bad = settleChanges([{ summary: "Grass floor", ops: [{ target: { kind: "cast", id: "studio" }, op: "replace", path: "/spec/ground/pattern", value: "grass" }] }], c);
    expect(bad.errors.join(" ")).toMatch(/may not be changed/);
    const ok = settleChanges([{ summary: "Panelled wall", ops: [{ target: { kind: "cast", id: "studio" }, op: "replace", path: "/spec/wall/pattern", value: "panels" }] }], c);
    expect(ok.errors).toEqual([]);
  });

  it("a light focus sets only the scene's time", () => {
    const c = ctx({ plane: "light", label: "Light" });
    expect(noteTargets(c)[0]).toEqual({ kind: "scene", id: scene().id });
    const ok = settleChanges([{ summary: "It is night", ops: [{ target: { kind: "scene", id: scene().id }, op: "add", path: "/time", value: "night" }] }], c);
    expect(ok.errors).toEqual([]);
    expect((ok.docs.get(`scene:${scene().id}`) as SceneDoc).time).toBe("night");
    const bad = settleChanges([{ summary: "Longer", ops: [{ target: { kind: "scene", id: scene().id }, op: "replace", path: "/duration", value: 6 }] }], c);
    expect(bad.errors.join(" ")).toMatch(/may not be changed/);
  });

  it("a captions focus may only move the caption", () => {
    const c = ctx({ plane: "captions", label: "Captions" });
    expect(noteTargets(c)).toEqual([{ kind: "scene", id: scene().id }]);
    const ok = settleChanges([{ summary: "Caption at the top", ops: [{ target: { kind: "scene", id: scene().id }, op: "replace", path: "/caption/position", value: "top" }] }], c);
    expect(ok.errors).toEqual([]);
    const bad = settleChanges([{ summary: "New words", ops: [{ target: { kind: "scene", id: scene().id }, op: "replace", path: "/caption/text", value: "hi" }] }], c);
    expect(bad.errors.join(" ")).toMatch(/may not be changed/);
  });

  it("a cast focus on an actor adds that actor's rig and keeps scene rules", () => {
    const s = scene();
    const a = s.actors[0];
    const c = { scope: { kind: "scene" as const, sceneId: s.id, focus: { plane: "cast", piece: a.id, label: "Cast" } }, cast: allCast(), scene: s };
    expect(focusRule(c.scope, place)).toBeUndefined();
    expect(noteTargets(c)).toContainEqual({ kind: "cast", id: a.rig });
  });

  it("tells the model what was picked", () => {
    const s: Scope = { kind: "scene", sceneId: "s1", focus: { plane: "wall", piece: "window", label: "Wall · Window" } };
    expect(noteUser(s, "make it bigger", [], [], "HINT")).toContain('picked "Wall · Window"');
  });

  it("a wall colour asked for in a note wins over the costume contrast (only value and saturation clamp)", () => {
    const c = ctx({ plane: "wall", label: "Wall" });
    const top = costumeTops(cast())[0];
    const r = settleChanges([{ summary: "The wall is painted like her jacket", ops: [{ target: { kind: "cast", id: "studio" }, op: "replace", path: "/spec/wall/color", value: top }] }], c);
    expect(r.errors).toEqual([]);
    const wall = (r.docs.get("cast:studio") as PlaceItem).spec!.wall!.color;
    const hue = (hex: string) => {
      const [r0, g0, b0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      const mx = Math.max(r0, g0, b0), mn = Math.min(r0, g0, b0), d = mx - mn;
      if (!d) return 0;
      const h = mx === r0 ? ((g0 - b0) / d) % 6 : mx === g0 ? (b0 - r0) / d + 2 : (r0 - g0) / d + 4;
      return (h * 60 + 360) % 360;
    };
    expect(Math.abs(hue(wall) - hue(top))).toBeLessThan(8);
  });
});
