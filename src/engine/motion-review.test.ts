/**
 * Film-scale continuity: the review scenes (the same ones /lab?review=<id> draws as strips) sampled at
 * 60 fps, checking that nothing pops, slides or jumps between hands.
 */
import { describe, expect, test } from "vitest";
import { anchorWorld, boneTransforms, jointWorld } from "./fk";
import { GROUND_Y } from "./kit";
import { SAMPLE_CAST } from "./kit/samples";
import { REVIEW } from "./scenes/review";
import { BACK_ROW, evaluateScene, frameScene, SCENE_IN, SCENE_OUT } from "./scene";
import type { ActorFrame, Rig, Scene, Vec2 } from "./types";
import { composeScene } from "@/studio/compose";
import type { SceneDoc } from "@/studio/contract";

const FPS = 60;
const strip = (id: string) => {
  const r = REVIEW.find((x) => x.id === id)!;
  return { ...composeScene(r.doc, SAMPLE_CAST), r };
};
const times = (from: number, to: number) => Array.from({ length: Math.round((to - from) * FPS) + 1 }, (_, i) => from + i / FPS);

const world = (a: ActorFrame, p: Vec2): Vec2 => ({ x: a.x + a.scale * p.x, y: a.y + a.scale * p.y });
function hands(rig: Rig, a: ActorFrame) {
  const bt = boneTransforms(rig, a.pose);
  return { L: world(a, anchorWorld(rig, bt, rig.anchors.handL)), R: world(a, anchorWorld(rig, bt, rig.anchors.handR)) };
}
function feet(rig: Rig, a: ActorFrame) {
  const bt = boneTransforms(rig, a.pose);
  return { L: world(a, jointWorld(rig, bt, "foot.L")), R: world(a, jointWorld(rig, bt, "foot.R")) };
}
/** Where a prop is drawn: its own actor, or the holder's grip. */
function propAt(actors: ActorFrame[], id: string): Vec2 | null {
  const own = actors.find((a) => a.id === id);
  if (own && !own.hidden) return { x: own.x, y: own.y };
  const holder = actors.find((a) => a.kind !== "prop" && a.propAt && (a.prop === id || a.prop?.startsWith(id)));
  return holder ? world(holder, holder.propAt!) : own ? { x: own.x, y: own.y } : null;
}
const step = (a: Vec2, b: Vec2) => Math.hypot(b.x - a.x, b.y - a.y);

describe("motion review at film scale", () => {
  test("every review strip composes and evaluates", () => {
    for (const r of REVIEW) {
      const { scene, rigs } = composeScene(r.doc, SAMPLE_CAST);
      for (const t of times(r.from, r.to).filter((_, i) => i % 6 === 0)) expect(evaluateScene(scene, rigs, t).actors.length).toBeGreaterThan(0);
    }
  });

  test("hands never jump between frames (no limb swaps, no pops)", () => {
    // 60 fps, stage px. Placed moves stay under 36 px a frame; a cheer throws the arms up on purpose (fast
    // but smooth). A swap or pop shows as a step far bigger than the frames either side of it.
    // Film look v5 arms are longer (shoulders lower, bigger reach): the give scoop and the put-down travel further.
    const cap: Record<string, number> = { cheer: 90, give: 50, putdown: 46 };
    for (const id of ["walk-stop", "give", "lift", "carry", "putdown", "press", "write", "type", "cheer", "talk-holding", "back-row"]) {
      const { scene, rigs, r } = strip(id);
      const series = new Map<string, number[]>();
      let prev: Record<string, ReturnType<typeof hands>> = {};
      for (const t of times(r.from - 0.3, r.to + 0.3)) {
        const f = evaluateScene(scene, rigs, t);
        const next: typeof prev = {};
        for (const a of f.actors) {
          if (a.kind === "prop") continue;
          const h = hands(rigs[a.rig], a);
          next[a.id] = h;
          const p = prev[a.id];
          if (!p) continue;
          for (const s of ["L", "R"] as const) {
            const k = `${a.id}.${s}`;
            if (!series.has(k)) series.set(k, []);
            series.get(k)!.push(step(p[s], h[s]));
          }
        }
        prev = next;
      }
      for (const [k, d] of series) {
        expect(Math.max(...d), `${id} ${k}`).toBeLessThan(cap[id] ?? 36);
        for (let i = 1; i < d.length - 1; i++) expect(d[i], `${id} ${k} spike at ${i}`).toBeLessThan(2.2 * Math.max(d[i - 1], d[i + 1]) + 8);
      }
    }
  });

  test("a held prop stays in the hands: no frame-to-frame jumps through gives, lifts and put-downs", () => {
    for (const [id, prop] of [["give", "coffee"], ["lift", "pg"], ["carry", "pg"], ["putdown", "pg"], ["write", "coffee"], ["talk-holding", "coffee"]] as const) {
      const { scene, rigs, r } = strip(id);
      let prev: Vec2 | null = null;
      let worst = 0;
      for (const t of times(r.from, r.to)) {
        const p = propAt(evaluateScene(scene, rigs, t).actors, prop);
        if (p && prev) worst = Math.max(worst, step(prev, p));
        if (p) prev = p;
      }
      expect(worst, id).toBeLessThan(id === "putdown" ? 46 : 36);
    }
  });

  test("feet do not slide while walking: the planted foot stays put on the floor", () => {
    for (const id of ["walk-stop", "back-row", "carry"]) {
      const { scene, rigs, r } = strip(id);
      const actor = r.doc.clips[0].actor === "pg" ? "h" : r.doc.clips.find((c) => c.verb === "enter" || c.verb === "move")!.actor;
      let prev: { L: Vec2; R: Vec2 } | null = null;
      let worst = 0;
      for (const t of times(r.from, r.to)) {
        const a = evaluateScene(scene, rigs, t).actors.find((x) => x.id === actor)!;
        const ft = feet(rigs[a.rig], a);
        if (prev) {
          const low = Math.max(ft.L.y, ft.R.y);
          for (const s of ["L", "R"] as const) {
            // A foot on the floor in both frames (within 1.5 px of the lowest) is planted.
            if (ft[s].y > low - 1.5 && prev[s].y > Math.max(prev.L.y, prev.R.y) - 1.5 && Math.abs(ft.L.y - ft.R.y) > 3) worst = Math.max(worst, Math.abs(ft[s].x - prev[s].x));
          }
        }
        prev = ft;
      }
      expect(worst, id).toBeLessThan(id === "back-row" ? 3.5 : 3);
    }
  });

  test("type keeps the elbows at the sides (no wide chicken-wing)", () => {
    const { scene, rigs } = strip("type");
    for (const t of [0.6, 0.9, 1.2]) {
      const a = evaluateScene(scene, rigs, t).actors.find((x) => x.id === "f")!;
      const rig = rigs[a.rig];
      const bt = boneTransforms(rig, a.pose);
      const sh = jointWorld(rig, bt, "arm.R.upper");
      const el = jointWorld(rig, bt, "arm.R.lower");
      const elL = jointWorld(rig, bt, "arm.L.lower");
      const shL = jointWorld(rig, bt, "arm.L.upper");
      expect(Math.abs(el.x) - Math.abs(sh.x)).toBeLessThan(14);
      expect(Math.abs(elL.x) - Math.abs(shL.x)).toBeLessThan(14);
    }
  });

  test("through a put-down from overhead the load stays between the hands until it is let go", () => {
    const { scene, rigs } = strip("putdown");
    const release = 5 + (21 / 46) * 1.9;
    for (const t of times(5, release - 0.05)) {
      const f = evaluateScene(scene, rigs, t);
      const a = f.actors.find((x) => x.id === "h")!;
      const h = hands(rigs[a.rig], a);
      const p = propAt(f.actors, "pg")!;
      const lo = Math.min(h.L.x, h.R.x) - 6;
      const hi = Math.max(h.L.x, h.R.x) + 6;
      expect(p.x, `t=${t.toFixed(2)}`).toBeGreaterThan(lo);
      expect(p.x, `t=${t.toFixed(2)}`).toBeLessThan(hi);
    }
  });
});

/* ------------------------------------------------------------------ */

const doc = (over: Partial<SceneDoc>): SceneDoc => ({
  id: "x",
  line: "",
  mentions: [],
  status: "ready",
  set: { wall: "#F4EFE6", floor: "#E8E0D2", shape: "none", shapeColor: "#E2D6C2", shapeX: 960 },
  duration: 5,
  actors: [],
  clips: [],
  camera: [],
  ...over,
});
const at = (scene: Scene, rigs: Record<string, Rig>, t: number, id: string) => evaluateScene(scene, rigs, t).actors.find((a) => a.id === id)!;

describe("depth rows", () => {
  test("a back-row actor stands higher on the floor, smaller, muted, with its own shadow", () => {
    const { scene, rigs } = composeScene(
      doc({ actors: [{ id: "a", rig: "founder", x: 800, facing: 1 }, { id: "b", rig: "founder", x: 1000, facing: 1, row: "back" }] }),
      SAMPLE_CAST,
    );
    const a = at(scene, rigs, 2, "a");
    const b = at(scene, rigs, 2, "b");
    expect(a.y - b.y).toBe(BACK_ROW.lift);
    expect(BACK_ROW.lift).toBeGreaterThanOrEqual(40);
    expect(BACK_ROW.lift).toBeLessThanOrEqual(50);
    expect(b.scale / a.scale).toBeCloseTo(BACK_ROW.scale, 5);
    expect(BACK_ROW.scale).toBeGreaterThanOrEqual(0.85);
    expect(BACK_ROW.scale).toBeLessThanOrEqual(0.9);
    expect(b.row).toBe("back");
    expect(a.row).toBeUndefined();
    expect(b.shadow).toBeTruthy();
    expect(b.shadow!.y ?? b.y).toBeLessThan(a.shadow!.y ?? a.y);
  });

  test("rows are spaced separately: a back-row actor may stand in the gap between two front-row actors", () => {
    const { scene } = composeScene(
      doc({
        actors: [
          { id: "a", rig: "founder", x: 860, facing: 1 },
          { id: "b", rig: "master", x: 1060, facing: -1 },
          { id: "c", rig: "editor", x: 960, facing: 1, row: "back" },
        ],
      }),
      SAMPLE_CAST,
    );
    const x = Object.fromEntries((scene.actors ?? []).map((a) => [a.id, a.x!]));
    expect(x.c).toBeGreaterThan(x.a);
    expect(x.c).toBeLessThan(x.b);
    // Without rows the same three are pushed apart into one line.
    const flat = composeScene(
      doc({
        id: "flat",
        actors: [
          { id: "a", rig: "founder", x: 860, facing: 1 },
          { id: "b", rig: "master", x: 1060, facing: -1 },
          { id: "c", rig: "editor", x: 960, facing: 1 },
        ],
      }),
      SAMPLE_CAST,
    ).scene;
    const fx = Object.fromEntries((flat.actors ?? []).map((a) => [a.id, a.x!]));
    expect(fx.b - fx.a).toBeGreaterThan(x.b - x.a);
  });

  test("seven characters in two rows frame the tallest at half the frame height or more", () => {
    const { scene, rigs } = strip("rows");
    const fr = frameScene(scene, rigs);
    const f = evaluateScene(scene, rigs, 2.5);
    let tallest = 0;
    for (const a of f.actors) {
      const rig = rigs[a.rig];
      if (!rig) continue;
      tallest = Math.max(tallest, rig.bounds.h * a.scale * f.camera.zoom);
    }
    expect(tallest / 1080).toBeGreaterThanOrEqual(0.5);
    // Both rows are in view.
    const half = 960 / fr.zoom;
    for (const a of f.actors) {
      expect(a.x).toBeGreaterThan(f.camera.x - half);
      expect(a.x).toBeLessThan(f.camera.x + half);
    }
  });

  test("back-row actors draw behind the front row", () => {
    const { scene, rigs } = strip("rows");
    const ids = evaluateScene(scene, rigs, 2).actors;
    const back = ids.filter((a) => a.row === "back");
    const front = ids.filter((a) => a.row !== "back" && a.kind !== "prop");
    // drawOrder sorts by feet y: every back-row actor stands above every front-row one.
    for (const b of back) for (const a of front) expect(b.y).toBeLessThan(a.y);
  });

  test("entrances, gives and carries work in the back row", () => {
    const { scene, rigs } = composeScene(
      doc({
        duration: 6,
        actors: [
          { id: "a", rig: "founder", x: 760, facing: 1, row: "back", prop: "coffee" },
          { id: "b", rig: "master", x: 1000, facing: -1, row: "back" },
          { id: "c", rig: "editor", facing: 1, row: "back" },
        ],
        clips: [
          { id: "e", actor: "c", verb: "enter", t0: 0.2, t1: 2, params: { from: "left", x: 560 } },
          { id: "g", actor: "a", verb: "give", t0: 2.4, t1: 3.6, params: { to: "b" } },
          { id: "m", actor: "b", verb: "move", t0: 4, t1: 5.5, params: { x: 1300 } },
        ],
      }),
      SAMPLE_CAST,
    );
    const c0 = at(scene, rigs, 0.2, "c");
    const c1 = at(scene, rigs, 2.5, "c");
    expect(c0.x).toBeLessThan(c1.x - 200);
    expect(c1.y).toBe(GROUND_Y - BACK_ROW.lift);
    const b = at(scene, rigs, 5.8, "b");
    expect(b.propAt).toBeTruthy();
    expect(b.x).toBeGreaterThan(1200);
    expect(b.y).toBe(GROUND_Y - BACK_ROW.lift);
  });
});

describe("scene in and out", () => {
  const make = () =>
    composeScene(
      doc({
        id: "inout",
        caption: { text: "A soft cut.", position: "top" },
        set: { wall: "#F4EFE6", floor: "#E8E0D2", shape: "arch", shapeColor: "#E2D6C2", shapeX: 1200 },
        actors: [
          { id: "a", rig: "founder", x: 700, facing: 1 },
          { id: "b", rig: "master", x: 1100, facing: -1 },
          { id: "c", rig: "editor", facing: -1 },
        ],
        clips: [{ id: "e", actor: "c", verb: "enter", t0: 0, t1: 1.6, params: { from: "right", x: 1400 } }],
      }),
      SAMPLE_CAST,
    );

  test("actors on stage at t=0 rise and fade in, staggered, inside the first 0.4 s", () => {
    const { scene, rigs } = make();
    const a0 = at(scene, rigs, 0, "a");
    expect(a0.opacity ?? 1).toBeLessThan(0.05);
    const mid = evaluateScene(scene, rigs, 0.12).actors;
    const oa = mid.find((x) => x.id === "a")!.opacity ?? 1;
    const ob = mid.find((x) => x.id === "b")!.opacity ?? 1;
    expect(oa).toBeGreaterThan(ob); // left to right
    const rest = at(scene, rigs, 2, "a");
    expect(at(scene, rigs, 0.1, "a").y).toBeGreaterThan(rest.y);
    expect(SCENE_IN.each + SCENE_IN.spread).toBeLessThanOrEqual(0.4);
    for (const id of ["a", "b"]) expect(at(scene, rigs, 0.4, id).opacity ?? 1).toBe(1);
  });

  test("an actor entering from off stage is not faded (it walks in)", () => {
    const { scene, rigs } = make();
    expect(at(scene, rigs, 0.05, "c").opacity ?? 1).toBe(1);
  });

  test("the set shape settles in; wall and floor are there from the first frame", () => {
    const { scene, rigs } = make();
    const f0 = evaluateScene(scene, rigs, 0);
    const shape = f0.layers.find((l) => l.id === "set.shape")!;
    expect(shape.opacity).toBe(0);
    for (const id of ["set.wall", "set.floor"]) expect(f0.layers.find((l) => l.id === id)!.opacity).toBeUndefined();
    expect(evaluateScene(scene, rigs, 0.4).layers.find((l) => l.id === "set.shape")!.opacity).toBeUndefined();
  });

  test("actors, props and caption ease out over the last 0.22 s; wall and floor stay", () => {
    const { scene, rigs } = make();
    const d = scene.duration;
    expect(SCENE_OUT).toBeGreaterThanOrEqual(0.2);
    expect(SCENE_OUT).toBeLessThanOrEqual(0.25);
    expect(at(scene, rigs, d - SCENE_OUT - 0.01, "a").opacity ?? 1).toBe(1);
    const late = evaluateScene(scene, rigs, d - 0.01);
    for (const a of late.actors) expect(a.opacity ?? 1).toBeLessThan(0.1);
    for (const w of late.caption?.words ?? []) expect(w.opacity).toBeLessThan(0.1);
    for (const l of late.layers) expect(l.opacity).toBeUndefined();
  });

  test("the soft cut has no flash: opacity changes smoothly at 30 fps", () => {
    const { scene, rigs } = make();
    let prev: number | null = null;
    for (let t = 0; t <= 0.5; t += 1 / 30) {
      const o = at(scene, rigs, t, "a").opacity ?? 1;
      if (prev !== null) expect(o - prev).toBeLessThan(0.5);
      prev = o;
    }
  });
});
