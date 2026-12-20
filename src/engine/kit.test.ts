import { describe, expect, test } from "vitest";
import { MOTION_CATALOG } from "./catalog";
import { boneTransforms, jointWorld, skeletonGeometry } from "./fk";
import { buildProp, buildRig, buildSet, GROUND_Y, STAGE_UNIT_SCALE } from "./kit";
import { SAMPLE_CAST, SAMPLE_FILM, SAMPLE_PROPS, SAMPLE_SPECS } from "./kit/samples";
import { sampleMotion } from "./motion";
import { hasMotion } from "./motions";
import { bipedMotions } from "./motions/biped";
import { ENTER_STAGGER, evaluateScene, naturalWalkDuration, preparedClips, sampleCamera } from "./scene";
import { screenTest } from "./screentest";
import { svgBox } from "./svgbbox";
import type { CharacterSpec, HairStyle, TopStyle } from "./spec";
import type { Rig, Scene } from "./types";
import { composeScene, filmTimeline, locate } from "@/studio/compose";

/* Seeded PRNG so the "random" specs are the same every run. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
    return (s >>> 8) / 16777216;
  };
}
const HAIR: HairStyle[] = ["short", "side-part", "curly", "afro", "bob", "long", "bun", "ponytail", "cap", "beanie", "bald"];
const TOPS: TopStyle[] = ["tee", "shirt", "sweater", "hoodie", "jacket", "coat", "dress", "apron"];
const hex = (r: () => number) => `#${Math.floor(r() * 0xffffff).toString(16).padStart(6, "0")}`;

function randomSpec(r: () => number, i: number): CharacterSpec {
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const b = () => 0.85 + r() * 0.35;
  const attach = pick(["head", "neck", "chest", "hips", "handL", "handR"] as const);
  const at = { head: [0, -196], neck: [0, -158], chest: [8, -130], hips: [0, -92], handL: [-29, -89], handR: [29, -89] }[attach];
  return {
    build: { height: b(), width: b(), head: b(), limb: b() },
    skin: hex(r),
    hair: { style: HAIR[i % HAIR.length], color: hex(r) },
    face: { brows: r() > 0.5, glasses: pick(["none", "round", "square"] as const), beard: pick(["none", "stubble", "full"] as const) },
    top: { style: TOPS[i % TOPS.length], color: hex(r), sleeve: r() > 0.5 ? "long" : "short", trim: r() > 0.5 ? hex(r) : undefined },
    bottom: { style: pick(["trousers", "shorts", "skirt"] as const), color: hex(r) },
    shoes: hex(r),
    extras: [
      {
        id: "thing",
        label: "thing",
        attach,
        layer: r() > 0.5 ? "front" : "back",
        svg: `<rect x="${at[0] - 4}" y="${at[1] - 4}" width="8" height="8" rx="2" fill="#806040"/>`,
      },
    ],
  };
}

describe("character kit", () => {
  test("every sample builds and passes the screen test", () => {
    for (const [id, spec] of Object.entries(SAMPLE_SPECS)) {
      const r = screenTest(buildRig(id, id, spec));
      expect(r.failures, id).toEqual([]);
    }
  });
  test("randomised valid specs pass the screen test (every hair style and top)", () => {
    const r = rng(7);
    for (let i = 0; i < 24; i++) {
      const rig = buildRig(`r${i}`, `R${i}`, randomSpec(r, i));
      const rep = screenTest(rig, { samples: 10 });
      expect(rep.failures, `spec ${i}`).toEqual([]);
    }
  });
  test("builds are deterministic and use the house proportions", () => {
    const a = buildRig("f", "F", SAMPLE_SPECS.founder);
    expect(buildRig("f", "F", SAMPLE_SPECS.founder)).toEqual(a);
    expect(a.scale).toBe(STAGE_UNIT_SCALE);
    // Film look v5: a big readable head, about a fifth of the height.
    const head = svgBox(a.parts.find((p) => p.id === "head")!.svg);
    const ratio = (head.maxX - head.minX) / a.bounds.h;
    expect(ratio).toBeGreaterThan(1 / 5.5);
    expect(ratio).toBeLessThan(1 / 4);
  });
  test("short sleeves show skin forearms; garments differ in silhouette", () => {
    const tee = buildRig("t", "T", { ...SAMPLE_SPECS.founder, top: { style: "tee", color: "#556677", sleeve: "short" } });
    expect(tee.parts.find((p) => p.id === "forearm.L")!.svg).toContain(SAMPLE_SPECS.founder.skin);
    const coat = buildRig("c", "C", { ...SAMPLE_SPECS.founder, top: { style: "coat", color: "#556677", sleeve: "long" } });
    const hem = (rig: Rig) => svgBox(rig.parts.find((p) => p.id === "torso")!.svg).maxY;
    expect(hem(coat)).toBeGreaterThan(hem(tee) + 20);
  });
  test("extras are sanitised and bound to their attach point", () => {
    const spec: CharacterSpec = {
      ...SAMPLE_SPECS.founder,
      extras: [
        { id: "badge", label: "badge", attach: "chest", layer: "front", svg: '<circle cx="10" cy="-130" r="3" fill="#c33" onload="alert(1)"/><script>alert(1)</script>' },
        { id: "tool", label: "tool", attach: "handL", layer: "front", svg: '<rect x="-31" y="-95" width="4" height="14" style="x" href="javascript:1" fill="url(#g)"/>' },
      ],
    };
    const rig = buildRig("x", "X", spec);
    const badge = rig.parts.find((p) => p.id === "extra.badge")!;
    const tool = rig.parts.find((p) => p.id === "extra.tool")!;
    expect(badge.bone).toBe("acc.chest");
    expect(tool.bone).toBe("hand.L");
    for (const p of [badge, tool]) {
      expect(p.svg).not.toMatch(/script|onload|href|style|url\(/i);
    }
    expect(screenTest(rig, { samples: 8 }).failures).toEqual([]);
  });
  test("anchors sit on the hands, the mouth and the top of the hair", () => {
    const rig = buildRig("f", "F", SAMPLE_SPECS.founder);
    expect(rig.anchors.handL.x).toBeLessThan(0);
    expect(rig.anchors.handR.x).toBeGreaterThan(0);
    expect(rig.anchors.top.y).toBeLessThan(rig.anchors.mouth.y);
    expect(rig.anchors.top.y).toBeLessThanOrEqual(rig.bounds.y + 1);
  });
  test("props are placed at their grip or bottom centre; sets are flat layers", () => {
    const cup = buildProp("cup", "Cup", SAMPLE_PROPS.coffee);
    expect(cup.grip).toBe(true);
    expect(cup.bounds.x).toBe(-SAMPLE_PROPS.coffee.grip!.x);
    const pages = buildProp("p", "P", SAMPLE_PROPS.story);
    expect(pages.bounds.y + pages.bounds.h).toBe(0);
    const layers = buildSet({ wall: "#EFE9DC", floor: "#E3DAC8", shape: "arch", shapeColor: "#D2DDCB", shapeX: 1100 });
    expect(layers.map((l) => l.id)).toEqual(["set.wall", "set.shape", "set.floor"]);
    expect(layers.join("")).not.toMatch(/gradient|filter/);
  });
  test("skeleton overlay geometry has bones and joints", () => {
    const rig = buildRig("f", "F", SAMPLE_SPECS.founder);
    const g = skeletonGeometry(rig, sampleMotion(bipedMotions.wave, 0.6));
    expect(g.bones.length).toBeGreaterThan(14);
    expect(g.joints.some((j) => j.id === "hand.R")).toBe(true);
  });
});

/* ------------------------------------------------------------------ */

const walker = buildRig("w", "W", SAMPLE_SPECS.founder);
function walkScene(duration: number, dist = 900): Scene {
  return {
    id: `walk-${duration}`,
    duration: duration + 1.5,
    groundY: GROUND_Y,
    layers: [],
    camera: [],
    actors: [{ id: "a", rig: "w", x: 300 }],
    clips: [{ id: "m", actor: "a", verb: "move", t0: 0.5, t1: 0.5 + duration, params: { x: 300 + dist } }],
  };
}
function feet(scene: Scene, t: number) {
  const f = evaluateScene(scene, { w: walker }, t).actors[0];
  const bt = boneTransforms(walker, f.pose);
  const out = (["L", "R"] as const).map((s) => {
    const p = jointWorld(walker, bt, `foot.${s}`);
    // World angle of the foot: sum of the chain.
    const ang = ["hips", `leg.${s}.upper`, `leg.${s}.lower`, `foot.${s}`].reduce((a, b) => a + (f.pose.rot[b] ?? 0), 0);
    return { x: f.x + p.x * f.scale, y: p.y, ang, s: f.scale };
  });
  return out;
}

describe("walk", () => {
  test("no foot sliding at three speeds", () => {
    for (const dur of [5.5, 3, 1.6]) {
      const scene = walkScene(dur);
      let checked = 0;
      // The 0.12 s blends in and out of the walk are covered by the next test.
      let prev = feet(scene, 0.62);
      for (let t = 0.62; t <= 0.38 + dur; t += 1 / 120) {
        const cur = feet(scene, t);
        for (const i of [0, 1]) {
          const a = prev[i];
          const b = cur[i];
          const flat = Math.abs(a.ang) < 0.5 && Math.abs(b.ang) < 0.5;
          const down = Math.abs(a.y - walker.joints["foot.L"].y) < 0.6 && Math.abs(b.y - walker.joints["foot.L"].y) < 0.6;
          if (flat && down) {
            checked++;
            expect(Math.abs(b.x - a.x) / b.s, `dur ${dur} t ${t.toFixed(3)}`).toBeLessThan(0.45);
          }
        }
        prev = cur;
      }
      expect(checked, `dur ${dur}`).toBeGreaterThan(20);
    }
  });
  test("stride lengthens and a natural walk across half the stage takes about two seconds", () => {
    const t = naturalWalkDuration(walker, 960);
    expect(t).toBeGreaterThan(1.5);
    expect(t).toBeLessThan(2.5);
  });
  test("walk blends into idle without a foot pop", () => {
    const scene = walkScene(3);
    // From the start of the blend out of the walk (last 0.12 s) into idle.
    let prev = feet(scene, 3.38);
    for (let t = 3.38; t <= 4.4; t += 1 / 120) {
      const cur = feet(scene, t);
      for (const i of [0, 1]) expect(Math.abs(cur[i].x - prev[i].x) / cur[i].s, `t ${t.toFixed(3)}`).toBeLessThan(1.6);
      prev = cur;
    }
  });
  test("facing left mirrors the pose and moves the eyes, never the drawing", () => {
    const scene: Scene = { ...walkScene(2, -600), actors: [{ id: "a", rig: "w", x: 1300 }] };
    const f = evaluateScene(scene, { w: walker }, 1.5).actors[0];
    expect(f.facing).toBe(-1);
    expect(f.pose.channels.look).toBeLessThan(-0.5);
    expect(f.scale).toBeGreaterThan(0);
  });
});

describe("scene features", () => {
  const { scene, rigs } = composeScene(SAMPLE_FILM[1], SAMPLE_CAST);
  test("determinism: same t, deep-equal frame", () => {
    for (const t of [0, 1.1, 3.3, 5.5, 8.7]) expect(evaluateScene(scene, rigs, t)).toEqual(evaluateScene(scene, rigs, t));
  });
  test("simultaneous entrances are staggered by 80 ms", () => {
    const enters = preparedClips(scene).filter((c) => c.verb === "enter");
    expect(enters.map((c) => Math.round(c.t0 * 1000))).toEqual([200, 280, 360]);
    expect(ENTER_STAGGER).toBe(0.08);
  });
  test("a prop carried by three characters follows their hands overhead", () => {
    const f = evaluateScene(scene, rigs, 5.5);
    const pages = f.actors.find((a) => a.id === "pages")!;
    const hands = ["h1", "h2", "h3"].map((id) => f.actors.find((a) => a.id === id)!);
    const mean = hands.reduce((a, h) => a + h.x, 0) / 3;
    expect(Math.abs(pages.x - mean)).toBeLessThan(30);
    expect(pages.y).toBeLessThan(hands[0].y - 200 * hands[0].scale * 0.9);
    expect(pages.behind).toBe("h1");
    expect(pages.kind).toBe("prop");
  });
  test("prop entrances: invisible before, settled after", () => {
    const { scene: s1, rigs: r1 } = composeScene(SAMPLE_FILM[0], SAMPLE_CAST);
    const before = evaluateScene(s1, r1, 2.3).actors.find((a) => a.id === "cup")!;
    const after = evaluateScene(s1, r1, 3.5).actors.find((a) => a.id === "cup")!;
    expect(before.opacity).toBe(0);
    expect(after.opacity).toBe(1);
    expect(after.pose.root.sx).toBeCloseTo(1, 3);
    const dropped = evaluateScene(s1, r1, 2.5).actors.find((a) => a.id === "pages")!;
    expect(dropped.pose.root.dy).toBeCloseTo(0, 3);
    expect(dropped.shadow!.opacity).toBeGreaterThan(0);
  });
  test("contact shadows shrink when a character jumps", () => {
    const f0 = evaluateScene(scene, rigs, 6.95).actors.find((a) => a.id === "nexus")!;
    const fUp = evaluateScene(scene, rigs, 6.9 + 0.69).actors.find((a) => a.id === "nexus")!;
    expect(fUp.shadow!.rx).toBeLessThan(f0.shadow!.rx);
    expect(fUp.shadow!.opacity).toBeLessThan(f0.shadow!.opacity);
  });
  test("default camera: auto frame plus a gentle move (a push up to the headroom, or a small pan) that keeps the feet line", () => {
    const a = sampleCamera(scene, 0, rigs);
    const b = sampleCamera(scene, scene.duration, rigs);
    expect(b.zoom / a.zoom).toBeGreaterThan(0.999);
    expect(b.zoom / a.zoom).toBeLessThan(1.0901);
    expect(b.zoom / a.zoom > 1.019 || Math.abs(b.x - a.x) * b.zoom >= 40).toBe(true);
    for (const c of [a, b]) expect(540 + c.zoom * (scene.groundY! - c.y)).toBeCloseTo(864, 3);
  });
  test("captions v2: one chunk at a time, the spoken word on the tile, done before the end", () => {
    const f = evaluateScene(scene, rigs, 0.1);
    expect(f.caption!.words).toHaveLength(0);
    const g = evaluateScene(scene, rigs, 1.2);
    expect(g.caption!.words.length).toBeGreaterThan(0);
    expect(g.caption!.words.length).toBeLessThanOrEqual(3);
    expect(g.caption!.on).toBeGreaterThanOrEqual(0);
    for (const w of g.caption!.words) expect(w.text).toBe(w.text.toUpperCase());
  });
});

describe("compose and catalog", () => {
  test("composeScene builds rigs, props, set layers and the caption", () => {
    const { scene, rigs } = composeScene(SAMPLE_FILM[0], SAMPLE_CAST);
    expect(Object.keys(rigs)).toContain("founder");
    expect(Object.keys(scene.props!)).toEqual(expect.arrayContaining(["story", "coffee", "megaphone"]));
    expect(scene.layers.map((l) => l.id)).toEqual(["set.wall", "set.shape", "set.floor"]);
    expect(scene.groundY).toBe(GROUND_Y);
    expect(scene.caption?.text).toBe(SAMPLE_FILM[0].caption!.text);
  });
  test("actors whose cast item has no drawing are left out", () => {
    const cast = SAMPLE_CAST.map((c) => (c.id === "coffee" ? { ...c, spec: undefined } : c));
    const { scene } = composeScene(SAMPLE_FILM[0], cast);
    expect(scene.actors.some((a) => a.id === "cup")).toBe(false);
    expect(scene.clips.some((c) => c.actor === "cup")).toBe(false);
    expect(() => evaluateScene(scene, composeScene(SAMPLE_FILM[0], cast).rigs, 1)).not.toThrow();
  });
  test("filmTimeline and locate", () => {
    const tl = filmTimeline(SAMPLE_FILM);
    expect(tl.total).toBe(16);
    expect(tl.locate(0)).toEqual({ index: 0, id: "s1", local: 0 });
    expect(tl.locate(7.5)).toEqual({ index: 1, id: "s2", local: 0.5 });
    expect(locate(tl, 99)).toEqual({ index: 1, id: "s2", local: 9 });
    expect(filmTimeline([]).locate(1)).toBeNull();
  });
  test("every catalog motion exists in the library for its kind", () => {
    for (const m of MOTION_CATALOG) {
      expect(hasMotion(m.for === "prop" ? "prop" : "biped", m.id), m.id).toBe(true);
      expect(m.label.length).toBeGreaterThan(2);
    }
    const ids = MOTION_CATALOG.map((m) => m.id);
    for (const id of ["idle", "walk", "wave", "point", "talk", "nod", "shrug", "clap", "cheer", "jump", "react", "think", "lift", "carry", "give", "take", "present", "pop", "drop", "slide", "float", "pulse", "shake", "spin"]) {
      expect(ids).toContain(id);
    }
  });
});
