import { describe, expect, test } from "vitest";
import { boneTransforms } from "./fk";
import { GROUND_Y } from "./kit";
import { SAMPLE_CAST, SAMPLE_FILM } from "./kit/samples";
import { captionLayout, evaluateScene, frameBoxes, frameScene, guardPropSizes, posterTime, PROP_LIMITS, setWindow } from "./scene";
import { spaceActors } from "./staging";
import { anchorWorld } from "./fk";
import { MOTION_CATALOG } from "./catalog";
import type { Scene } from "./types";
import { composeScene } from "@/studio/compose";
import type { CastItem, SceneDoc } from "@/studio/contract";

/* Scenes shaped like the ones models write (see fixtures/demo): trivial camera keys, odd x. */
const cast = SAMPLE_CAST;
const doc = (over: Partial<SceneDoc>): SceneDoc => ({
  id: "x",
  line: "",
  mentions: [],
  status: "ready",
  set: { wall: "#F7F3EA", floor: "#EDE7DA", shape: "arch", shapeColor: "#E6DCC8", shapeX: 1450 },
  duration: 6,
  actors: [],
  clips: [],
  camera: [
    { t: 0, x: 960, y: 540, zoom: 1 },
    { t: 6, x: 864, y: 556, zoom: 1.06, ease: "inOutSine" },
  ],
  caption: { text: "A founder's story, and no one to animate it.", position: "bottom" },
  ...over,
});
const lone = doc({
  actors: [{ id: "founder", rig: "founder", facing: 1, prop: "coffee" }],
  clips: [
    { id: "c1", actor: "founder", verb: "enter", t0: 0, t1: 1.7, params: { from: "left", x: 640 } },
    { id: "c2", actor: "founder", verb: "do", t0: 1.9, t1: 3.7, params: { motion: "present" } },
    { id: "c3", actor: "founder", verb: "do", t0: 3.9, t1: 5.5, params: { motion: "shrug" } },
  ],
});
const crowd = doc({
  duration: 6.3,
  camera: [],
  caption: { text: "A crowd of quick hands makes them move.", position: "top" },
  set: { wall: "#F7F4EE", floor: "#EEE8DD", shape: "window", shapeColor: "#E3D8C4", shapeX: 250 },
  actors: [
    { id: "q1", rig: "hand", facing: 1 },
    { id: "q2", rig: "hand", facing: -1 },
    { id: "q3", rig: "hand", facing: 1 },
    { id: "q4", rig: "hand", facing: -1 },
    { id: "reel", rig: "story", x: 1020 },
  ],
  clips: [
    { id: "c1", actor: "q1", verb: "enter", t0: 0, t1: 1, params: { from: "left", x: 780 } },
    { id: "c2", actor: "q2", verb: "enter", t0: 0.4, t1: 1.6, params: { from: "right", x: 1260 } },
    { id: "c3", actor: "q3", verb: "enter", t0: 0.8, t1: 2, params: { from: "left", x: 940 } },
    { id: "c4", actor: "q4", verb: "enter", t0: 1.2, t1: 2.2, params: { from: "right", x: 1100 } },
    { id: "c5", actor: "q1", verb: "do", t0: 2.3, t1: 4.3, params: { motion: "point" } },
    { id: "c9", actor: "q3", verb: "do", t0: 4.6, t1: 5.8, params: { motion: "cheer" } },
  ],
});
const giveDoc = doc({
  duration: 4,
  actors: [
    { id: "founder", rig: "founder", x: 700, facing: 1, prop: "coffee" },
    { id: "master", rig: "master", x: 1100, facing: -1 },
  ],
  clips: [
    { id: "c1", actor: "founder", verb: "give", t0: 0.8, t1: 2.2, params: { to: "master" } },
    { id: "c2", actor: "master", verb: "do", t0: 2.4, t1: 3.5, params: { motion: "nod" } },
  ],
});
const ALL = [lone, crowd, giveDoc, ...SAMPLE_FILM];

function times(scene: Scene, n = 24) {
  return Array.from({ length: n + 1 }, (_, i) => (scene.duration * i) / n);
}

describe("auto-framing", () => {
  test("a lone character fills about two thirds of the frame height, feet just above the bottom caption", () => {
    const { scene, rigs } = composeScene(lone, cast);
    const f = evaluateScene(scene, rigs, 3);
    const b = frameBoxes(scene, rigs, f).find((x) => x.id === "founder")!;
    const tall = (b.b - b.t) / 1080;
    expect(tall).toBeGreaterThan(0.62);
    expect(tall).toBeLessThan(0.75);
    const band = captionLayout(scene)!.band;
    expect(b.b).toBeLessThanOrEqual(band.top);
    expect(b.b / 1080).toBeGreaterThan(0.72);
    // Centred, not stranded at the stage edge.
    expect(Math.abs((b.l + b.r) / 2 - 960)).toBeLessThan(120);
  });
  test("a group of four fits the width with margins", () => {
    const { scene, rigs } = composeScene(crowd, cast);
    // In the wide shot (shot variety may cut closer on a beat).
    const fr = frameScene(scene, rigs);
    const t = Array.from({ length: 30 }, (_, i) => 3 + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 0.1).find((x) => !fr.shots?.some((sh) => x >= sh.t0 && x < sh.t1))!;
    const f = evaluateScene(scene, rigs, t);
    const boxes = frameBoxes(scene, rigs, f).filter((b) => b.id.startsWith("q"));
    expect(Math.min(...boxes.map((b) => b.l))).toBeGreaterThan(1920 * 0.06);
    expect(Math.max(...boxes.map((b) => b.r))).toBeLessThan(1920 * 0.94);
  });
  test("nothing at rest is ever cut by the wide shot, in every scene", () => {
    for (const d of ALL) {
      const { scene, rigs } = composeScene(d, cast);
      const fr = frameScene(scene, rigs);
      if (fr.track) continue;
      for (const t of times(scene)) {
        if (fr.shots?.some((sh) => t >= sh.t0 && t < sh.t1)) continue;
        const f = evaluateScene(scene, rigs, t);
        const X = (v: number) => 960 + f.camera.zoom * (v - f.camera.x);
        expect(X(fr.content.left), `${d.id} t=${t}`).toBeGreaterThan(-1);
        expect(X(fr.content.right), `${d.id} t=${t}`).toBeLessThan(1921);
      }
    }
  });
  test("captions never cover a face or a body (top band clear; bottom band below the knees)", () => {
    for (const d of ALL) {
      const { scene, rigs } = composeScene(d, cast);
      const lay = captionLayout(scene);
      if (!lay) continue;
      const fr = frameScene(scene, rigs);
      for (const t of times(scene, 48)) {
        // Medium and close shots crop the body by design; the shot tests keep faces and hands clear.
        if (fr.shots?.some((sh) => t >= sh.t0 && t < sh.t1)) continue;
        const f = evaluateScene(scene, rigs, t);
        for (const b of frameBoxes(scene, rigs, f)) {
          if (b.r < 0 || b.l > 1920) continue;
          // Floor props: never under a bottom caption (the caption moves to the top instead).
          if (!rigs[f.actors.find((a) => a.id === b.id)?.rig ?? ""]) {
            if (lay.position === "bottom" && b.r > 960 - 620 && b.l < 960 + 620) expect(b.b <= lay.band.top || b.t >= lay.band.bottom, `${d.id} prop ${b.id} t=${t.toFixed(2)}`).toBe(true);
            continue;
          }
          // A bottom caption may sit over the lower legs (style frame), never above the knees.
          const clear = lay.position === "top" ? b.t > lay.band.bottom : b.b - 0.3 * (b.b - b.t) < lay.band.top;
          expect(clear, `${d.id} ${b.id} t=${t.toFixed(2)} ${lay.position}`).toBe(true);
        }
      }
    }
  });
  test("authored keys are read relative to the frame and clamped", () => {
    const { scene, rigs } = composeScene(lone, cast);
    const fr = frameScene(scene, rigs);
    const end = evaluateScene(scene, rigs, scene.duration).camera;
    expect(end.zoom).toBeGreaterThan(fr.zoom);
    expect(end.zoom).toBeLessThanOrEqual(fr.maxZoom + 1e-9);
  });
  test("entrances start just outside the framed view, so they stay brisk", () => {
    const { scene, rigs } = composeScene(crowd, cast);
    const f = evaluateScene(scene, rigs, 0.4);
    const q2 = frameBoxes(scene, rigs, f).find((b) => b.id === "q2");
    // At its first frame the entering character is off frame, but close to the edge.
    expect(q2 === undefined || q2.l >= 1920).toBe(true);
    const a = f.actors.find((x) => x.id === "q2")!;
    const edge = f.camera.x + 960 / f.camera.zoom;
    expect(a.x).toBeGreaterThan(edge);
    expect(a.x - edge).toBeLessThan(160);
  });
  test("the set shape is fitted inside the framed view (shapeX is a hint)", () => {
    for (const d of ALL) {
      const { scene, rigs } = composeScene(d, cast);
      const win = setWindow(scene, rigs);
      const wall = scene.layers.find((l) => l.id === "set.shape");
      if (!wall) continue;
      const m = wall.svg.match(/translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)/);
      if (!m) continue;
      const [cx, , k] = m.slice(1).map(Number);
      const half = (d.set.shape === "window" ? 260 : 330) * k;
      expect(cx - half, d.id).toBeGreaterThanOrEqual(win.left - 1);
      expect(cx + half, d.id).toBeLessThanOrEqual(win.right + 1);
    }
  });
  test("the wall/floor split stays put relative to the actors (planes pinned at the floor line)", () => {
    const { scene, rigs } = composeScene(lone, cast);
    for (const t of [0.5, 3, 6]) {
      const f = evaluateScene(scene, rigs, t);
      // Every plane scales by zoom^depth but keeps the floor line (y 816) where the actors see it.
      const floorOnActors = 540 + f.camera.zoom * (816 - f.camera.y);
      for (const l of f.layers) expect(540 + (l.scale ?? 1) * (816 + l.dy - 540)).toBeCloseTo(floorOnActors, 6);
    }
  });
});

describe("staging", () => {
  test("standing characters keep a clear gap and stay off floor props they do not handle", () => {
    const { scene, rigs } = composeScene(crowd, cast);
    const f = evaluateScene(scene, rigs, 3);
    const boxes = frameBoxes(scene, rigs, f);
    // Centres at least a body width plus the gap apart (gestures may reach past a neighbour).
    const qa = f.actors.filter((a) => a.id.startsWith("q")).sort((a, b) => a.x - b.x);
    for (let i = 1; i < qa.length; i++) expect((qa[i].x - qa[i - 1].x) / qa[i].scale, `${qa[i - 1].id}|${qa[i].id}`).toBeGreaterThan(72);
    const reel = boxes.find((b) => b.id === "reel")!;
    const centres = qa.map((a) => 960 + f.camera.zoom * (a.x - f.camera.x));
    for (const c of centres) expect(c < reel.l || c > reel.r).toBe(true);
  });
  test("a give happens within arm's reach", () => {
    const { scene, rigs } = composeScene(giveDoc, cast);
    const f = evaluateScene(scene, rigs, 1.5);
    const a = f.actors.find((x) => x.id === "founder")!;
    const b = f.actors.find((x) => x.id === "master")!;
    const units = Math.abs(a.x - b.x) / a.scale;
    expect(units).toBeGreaterThan(105);
    expect(units).toBeLessThan(142);
  });
  test("carriers of one load may stand close; well-spaced scenes are left alone", () => {
    const { scene: s2 } = composeScene(SAMPLE_FILM[1], cast);
    const h = ["h1", "h2", "h3"].map((id) => s2.clips.find((c) => c.actor === id && c.verb === "enter")!.params!.x as number);
    expect(h[1] - h[0]).toBeLessThan(200);
    const spaced: Scene = { id: "s", duration: 3, layers: [], camera: [], actors: [{ id: "a", rig: "founder", x: 400 }, { id: "b", rig: "master", x: 1400 }], clips: [] };
    expect(spaceActors(spaced, composeScene(lone, cast).rigs)).toBe(spaced);
  });
  test("idle characters breathe out of phase and glance at whoever acts", () => {
    const { scene, rigs } = composeScene(giveDoc, cast);
    const at = (t: number, id: string) => evaluateScene(scene, rigs, t).actors.find((a) => a.id === id)!;
    // Master is idle during the give... and looks toward the founder (screen left).
    const m = at(1.6, "master");
    expect(m.active).toEqual(expect.arrayContaining([expect.stringContaining("take")]));
    const f = at(3, "founder");
    expect(f.active).toEqual([]);
    expect((f.pose.channels.look ?? 0) + (f.pose.channels.gaze ?? 0)).toBeCloseTo(0.9, 1);
    // Never frozen: an idle figure's pose changes over half a second.
    const p0 = boneTransforms(rigs.founder, at(3, "founder").pose);
    const p1 = boneTransforms(rigs.founder, at(3.5, "founder").pose);
    expect(JSON.stringify(p0)).not.toEqual(JSON.stringify(p1));
  });
  test("prop size guard: hand-held at most 60 units, floor at most 150, group carries exempt", () => {
    const big: CastItem[] = cast.map((c) => (c.kind === "prop" && c.id === "coffee" ? { ...c, spec: { ...c.spec!, scale: 5 } } : c));
    const { scene } = composeScene(lone, big);
    const cup = scene.props!.coffee;
    expect(Math.max(cup.bounds.w, cup.bounds.h) * (cup.scale ?? 1)).toBeLessThanOrEqual(PROP_LIMITS.hand + 1e-9);
    const { scene: c } = composeScene(crowd, cast);
    const story = c.props!.story;
    expect(Math.max(story.bounds.w, story.bounds.h) * (story.scale ?? 1)).toBeLessThanOrEqual(PROP_LIMITS.floor + 1e-9);
    const { scene: s2 } = composeScene(SAMPLE_FILM[1], cast);
    expect(s2.props!.story.scale ?? 1).toBe(1);
    expect(guardPropSizes({ id: "e", duration: 1, layers: [], camera: [], actors: [], clips: [] })).toEqual({});
  });
  test("posterTime picks a settled moment in the middle of the scene", () => {
    for (const d of ALL) {
      const { scene, rigs } = composeScene(d, cast);
      const t = posterTime(scene);
      expect(t / scene.duration).toBeGreaterThanOrEqual(0.4 - 1e-9);
      expect(t / scene.duration).toBeLessThanOrEqual(0.6 + 1e-9);
      const f = evaluateScene(scene, rigs, t);
      expect(frameBoxes(scene, rigs, f).some((b) => b.r > 0 && b.l < 1920)).toBe(true);
    }
    const { scene: s2 } = composeScene(SAMPLE_FILM[1], cast);
    const f = evaluateScene(s2, composeScene(SAMPLE_FILM[1], cast).rigs, posterTime(s2));
    expect(f.actors.filter((a) => a.kind !== "prop").length).toBe(6);
  });
  test("ground and feet line constants", () => {
    const { scene, rigs } = composeScene(lone, cast);
    expect(frameScene(scene, rigs).ground).toBe(GROUND_Y);
  });
});

/* ------------------------------------------------------------------ */

const one = (over: Partial<SceneDoc>): SceneDoc => doc({ camera: [], caption: undefined, set: { wall: "#F7F3EA", floor: "#EDE7DA", shape: "none", shapeColor: "#E6DCC8", shapeX: 960 }, ...over });
const handAt = (scene: Scene, rigs: ReturnType<typeof composeScene>["rigs"], t: number, id: string) => {
  const a = evaluateScene(scene, rigs, t).actors.find((x) => x.id === id)!;
  const rig = rigs[a.rig];
  const bt = boneTransforms(rig, a.pose);
  return { a, L: anchorWorld(rig, bt, rig.anchors.handL), R: anchorWorld(rig, bt, rig.anchors.handR) };
};

describe("holding and gesturing", () => {
  test("a prop is held in the back hand by default, leaving the front hand to point", () => {
    const { scene, rigs } = composeScene(
      one({ actors: [{ id: "f", rig: "founder", x: 900, facing: 1, prop: "coffee" }], clips: [{ id: "p", actor: "f", verb: "do", t0: 0.5, t1: 2.5, params: { motion: "point" } }] }),
      cast,
    );
    const { a, L, R } = handAt(scene, rigs, 1.5, "f");
    expect(a.propAt!.x).toBeCloseTo(L.x, 1);
    expect(R.x).toBeGreaterThan(55);
  });
  test("when the gesturing hand holds something the gesture moves to the free hand", () => {
    const { scene, rigs } = composeScene(
      one({ actors: [{ id: "f", rig: "founder", x: 900, facing: 1, prop: "coffee", hand: "R" }], clips: [{ id: "p", actor: "f", verb: "do", t0: 0.5, t1: 2.5, params: { motion: "point" } }] }),
      cast,
    );
    const { a, L, R } = handAt(scene, rigs, 1.5, "f");
    expect(a.propAt!.x).toBeCloseTo(R.x, 1);
    expect(L.x).toBeLessThan(-55);
  });
  test("an auto hold follows the back hand through a turn", () => {
    const { scene, rigs } = composeScene(
      one({ actors: [{ id: "f", rig: "founder", x: 900, facing: 1, prop: "coffee" }], clips: [{ id: "t", actor: "f", verb: "face", t0: 1, t1: 1.6, params: { dir: "left" } }] }),
      cast,
    );
    expect(handAt(scene, rigs, 0.5, "f").a.propAt!.x).toBeLessThan(0);
    expect(handAt(scene, rigs, 3, "f").a.propAt!.x).toBeGreaterThan(0);
  });
  test("cheering with a prop raises it in the hand instead of pinning the arm", () => {
    const { scene, rigs } = composeScene(
      one({ actors: [{ id: "f", rig: "founder", x: 900, facing: 1, prop: "coffee" }], clips: [{ id: "c", actor: "f", verb: "do", t0: 0.5, t1: 2.5, params: { motion: "cheer" } }] }),
      cast,
    );
    const { a } = handAt(scene, rigs, 1.3, "f");
    expect(a.propAt!.y).toBeLessThan(-180);
  });
  test("putdown sets a held prop on the floor as its own actor", () => {
    const { scene, rigs } = composeScene(
      one({ actors: [{ id: "f", rig: "founder", x: 900, facing: 1, prop: "coffee" }], clips: [{ id: "d", actor: "f", verb: "do", t0: 1, t1: 2.9, params: { motion: "putdown" } }] }),
      cast,
    );
    const before = evaluateScene(scene, rigs, 0.8);
    expect(before.actors.find((a) => a.id === "f")!.prop).toBe("coffee");
    expect(before.actors.find((a) => a.id === "f.coffee")!.hidden).toBe(true);
    const after = evaluateScene(scene, rigs, 4);
    expect(after.actors.find((a) => a.id === "f")!.prop).toBeNull();
    const cup = after.actors.find((a) => a.id === "f.coffee")!;
    expect(cup.hidden).toBeFalsy();
    expect(cup.opacity).toBe(1);
    const box = frameBoxes(scene, rigs, after).find((b) => b.id === "f.coffee")!;
    const feet = frameBoxes(scene, rigs, after).find((b) => b.id === "f")!.b;
    expect(Math.abs(box.b - feet)).toBeLessThan(3);
  });
  test("lift then putdown returns a floor prop to the floor", () => {
    const { scene, rigs } = composeScene(
      one({
        duration: 6,
        actors: [{ id: "f", rig: "founder", x: 800, facing: 1 }, { id: "pg", rig: "story", x: 820 }],
        clips: [
          { id: "h", actor: "f", verb: "hold", t0: 0.5, t1: 2.4, params: { prop: "pg", at: "overhead" } },
          { id: "d", actor: "f", verb: "do", t0: 3, t1: 4.9, params: { motion: "putdown" } },
        ],
      }),
      cast,
    );
    const held = evaluateScene(scene, rigs, 2.8).actors.find((a) => a.id === "f")!;
    expect(held.prop).toBe("story");
    expect(held.propAt!.y).toBeLessThan(-190);
    const end = evaluateScene(scene, rigs, 5.8);
    const down = frameBoxes(scene, rigs, end).find((b) => b.id === "pg")!;
    const feet = frameBoxes(scene, rigs, end).find((b) => b.id === "f")!.b;
    expect(Math.abs(down.b - feet)).toBeLessThan(3);
  });
  test("new motions are in the catalog", () => {
    const byId = Object.fromEntries(MOTION_CATALOG.map((m) => [m.id, m]));
    expect(byId.press.label).toBe("presses");
    expect(byId.write.label).toBe("draws");
    expect(byId.type.label).toBe("types");
    expect(byId.putdown.label).toBe("puts down");
  });
});

describe("following camera", () => {
  const wide = one({
    duration: 8,
    actors: [
      { id: "a", rig: "founder", x: 250, facing: 1 },
      { id: "b", rig: "master", x: 1650, facing: -1 },
      { id: "c", rig: "editor", x: 1800, facing: -1 },
    ],
    clips: [
      { id: "1", actor: "a", verb: "do", t0: 0.2, t1: 3, params: { motion: "talk" } },
      { id: "2", actor: "b", verb: "do", t0: 4.5, t1: 7.8, params: { motion: "present" } },
    ],
  });
  test("a widely spread cast follows the acting group instead of shrinking everyone", () => {
    const { scene, rigs } = composeScene(wide, cast);
    expect(frameScene(scene, rigs).track).toBeDefined();
    const early = evaluateScene(scene, rigs, 1);
    const late = evaluateScene(scene, rigs, 7.5);
    expect(early.camera.x).toBeLessThan(late.camera.x - 600);
    for (const [f, id] of [[early, "a"], [late, "b"]] as const) {
      const b = frameBoxes(scene, rigs, f).find((x) => x.id === id)!;
      expect(b.l).toBeGreaterThan(0);
      expect(b.r).toBeLessThan(1920);
      expect((b.b - b.t) / 1080).toBeGreaterThan(0.45);
    }
    // Gentle: no jump between frames.
    let prev = evaluateScene(scene, rigs, 0).camera.x;
    for (let t = 1 / 30; t <= 8; t += 1 / 30) {
      const x = evaluateScene(scene, rigs, t).camera.x;
      expect(Math.abs(x - prev)).toBeLessThan(25);
      prev = x;
    }
  });
});
