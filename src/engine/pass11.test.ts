import { describe, expect, test } from "vitest";
import { memberSpec, memberRigId } from "./kit";
import { SAMPLE_CAST, SAMPLE_SPECS } from "./kit/samples";
import { captionLayout, evaluateScene, frameBoxes, frameScene, FORE_FRAME } from "./scene";
import { svgBox } from "./svgbbox";
import type { Scene } from "./types";
import { composeScene } from "@/studio/compose";
import type { CastItem, SceneDoc } from "@/studio/contract";
import demo from "../../fixtures/demo/project.json";
import ship from "../../fixtures/ship/project.json";

const H = 1080;
const W = 1920;
const SET = { wall: "#F7F3EA", floor: "#EDE7DA", shape: "none", shapeColor: "#E6DCC8", shapeX: 960 } as SceneDoc["set"];
/** A big load (an oven: 150 tall at 0.73, about 285 px on stage). */
const OVEN: CastItem = {
  id: "oven",
  name: "Oven",
  kind: "prop",
  features: [],
  color: null,
  status: "ready",
  spec: { width: 120, height: 150, scale: 0.73, svg: '<rect x="4" y="4" width="112" height="142" rx="6" fill="#D9D9D9"/>' },
};
const CREW: CastItem = { id: "crew", name: "Neighbours", kind: "character", features: [], color: null, status: "ready", spec: SAMPLE_SPECS.nexus, count: 3 };
const CAST = [...SAMPLE_CAST, OVEN, CREW];

const doc = (id: string, d: Partial<SceneDoc>): SceneDoc => ({ id, line: "", mentions: [], status: "ready", set: SET, duration: 8, actors: [], clips: [], camera: [], ...d });

/** Modelled on the bakery's street queue: four in a row, the baker as an over-the-shoulder watcher. */
const queue = doc("queue", {
  caption: { text: "A long line of customers waits on the street outside.", position: "bottom" },
  actors: [
    { id: "founder", rig: "founder", x: 300, facing: 1, row: "fore" },
    ...[525, 815, 1105, 1395].map((x, i) => ({ id: `crew-${i + 1}`, rig: "crew", x, facing: (i < 2 ? 1 : -1) as 1 | -1 })),
  ],
  clips: [
    { id: "c1", actor: "crew-1", verb: "do", t0: 2.1, t1: 4.1, params: { motion: "point" } },
    { id: "c2", actor: "crew-3", verb: "emote", t0: 4.8, t1: 6.3, params: { emotion: "shocked" } },
    { id: "c3", actor: "founder", verb: "emote", t0: 5, t1: 6.3, params: { emotion: "warm" } },
  ],
});

/** Modelled on the bakery's new oven: three neighbours carry it in while the baker reacts. */
const ovenIn = doc("oven-in", {
  caption: { text: "The neighbours carry in a new oven and everyone cheers.", position: "bottom" },
  actors: [
    { id: "master", rig: "master", x: 430, facing: 1 },
    { id: "crew-1", rig: "crew" },
    { id: "crew-2", rig: "crew" },
    { id: "crew-3", rig: "crew" },
    { id: "oven", rig: "oven" },
  ],
  clips: [
    { id: "e1", actor: "crew-1", verb: "enter", t0: 0, t1: 1.5, params: { from: "right", x: 1000 } },
    { id: "e2", actor: "crew-2", verb: "enter", t0: 0.25, t1: 1.5, params: { from: "right", x: 1130 } },
    { id: "e3", actor: "crew-3", verb: "enter", t0: 0.5, t1: 1.5, params: { from: "right", x: 1260 } },
    { id: "eo", actor: "oven", verb: "enter", t0: 0.7, t1: 1.2, params: { style: "slide", from: "right", x: 1130 } },
    { id: "h1", actor: "crew-1", verb: "hold", t0: 2, t1: 3, params: { prop: "oven", at: "overhead" } },
    { id: "h2", actor: "crew-2", verb: "hold", t0: 2, t1: 3, params: { prop: "oven", at: "overhead" } },
    { id: "h3", actor: "crew-3", verb: "hold", t0: 2, t1: 3, params: { prop: "oven", at: "overhead" } },
    { id: "r", actor: "master", verb: "do", t0: 3.3, t1: 4.4, params: { motion: "react" } },
    { id: "r2", actor: "master", verb: "emote", t0: 3.3, t1: 4.4, params: { emotion: "shocked" } },
    { id: "m1", actor: "crew-1", verb: "move", t0: 3.4, t1: 4.6, params: { x: 760 } },
    { id: "m2", actor: "crew-2", verb: "move", t0: 3.4, t1: 4.6, params: { x: 890 } },
    { id: "m3", actor: "crew-3", verb: "move", t0: 3.4, t1: 4.6, params: { x: 1020 } },
  ],
});

const compose = (d: SceneDoc, cast: CastItem[] = CAST) => composeScene(d, cast);
const fixtures = [demo, ship].flatMap((p) => (p.scenes as unknown as SceneDoc[]).map((d) => [d, p.cast as unknown as CastItem[]] as const));

describe("fore row: over-the-shoulder figures anchored to the frame", () => {
  const cases = [[queue, CAST] as const, ...fixtures.filter(([d]) => d.actors.some((a) => a.row === "fore"))];
  test("head top 60-66% down, head and shoulders in frame, clear of the caption's words, 1.5-1.8x the main row", () => {
    expect(cases.length).toBeGreaterThan(1);
    for (const [d, cast] of cases) {
      const { scene, rigs } = composeScene(d, cast);
      const fr = frameScene(scene, rigs);
      for (let t = 0; t <= scene.duration; t += 0.25) {
        const f = evaluateScene(scene, rigs, t);
        const boxes = frameBoxes(scene, rigs, f);
        for (const a of f.actors.filter((q) => q.row === "fore")) {
          if ((a.opacity ?? 1) < 0.05) continue;
          const b = boxes.find((q) => q.id === a.id)!;
          const rig = rigs[a.rig];
          const at = `${d.id} ${a.id} t=${t.toFixed(2)}`;
          // charBox's top is the hair top (or a little above the head joint).
          expect(b.t / H, at).toBeGreaterThan(0.58);
          expect(b.t / H, at).toBeLessThan(0.68);
          expect(b.l, at).toBeGreaterThanOrEqual(0);
          expect(b.r, at).toBeLessThanOrEqual(W);
          // Shoulders (36% of the figure down from the top) above the frame's bottom edge.
          expect(b.t + 0.36 * -rig.bounds.y * a.scale, at).toBeLessThanOrEqual(H);
          const main = -rig.bounds.y * (a.scale / (fr.zoom * FORE_FRAME.k)) * fr.zoom;
          const k = (-rig.bounds.y * a.scale) / main;
          expect(k, at).toBeGreaterThanOrEqual(FORE_FRAME.kMin - 0.2);
          expect(k, at).toBeLessThanOrEqual(FORE_FRAME.kMax);
          const chunk = f.caption;
          if (chunk && captionLayout(scene)?.position === "bottom")
            for (const w of chunk.words) expect(b.r <= w.x || b.l >= w.x + (w.w ?? 0), `${at} under "${w.text}"`).toBe(true);
        }
      }
    }
  });
});

describe("wide framing keeps every main-row figure whole", () => {
  test("in frame with headroom, feet above the caption band (fixtures and the queue)", () => {
    for (const [d, cast] of [[queue, CAST] as const, [ovenIn, CAST] as const, ...fixtures]) {
      const { scene, rigs } = composeScene(d, cast);
      const lay = captionLayout(scene);
      const moving = (id: string, t: number) => scene.clips.some((c) => c.actor === id && ["enter", "exit", "move"].includes(c.verb) && c.t0 - 0.3 <= t && t <= c.t1 + 0.3);
      for (let t = 0.5; t <= scene.duration; t += 0.5) {
        const f = evaluateScene(scene, rigs, t, { shot: "wide" });
        for (const b of frameBoxes(scene, rigs, f)) {
          const a = f.actors.find((q) => q.id === b.id)!;
          if (a.kind === "prop" || a.row === "fore" || moving(a.id, t)) continue;
          const at = `${d.id} ${a.id} t=${t}`;
          expect(b.t, at).toBeGreaterThanOrEqual(0.04 * H);
          expect(b.l, at).toBeGreaterThanOrEqual(-1);
          expect(b.r, at).toBeLessThanOrEqual(W + 1);
          if (lay?.position === "bottom") expect(b.b, at).toBeLessThanOrEqual(lay.band.top);
        }
      }
    }
  });
});

describe("cuts never hide the story", () => {
  test("no cut away while others enter, walk, carry, lift or give, nor while the caption names them", () => {
    const { scene, rigs } = compose(ovenIn);
    const shots = frameScene(scene, rigs).shots ?? [];
    for (const s of shots) {
      for (const c of scene.clips) {
        if (c.actor === s.actor || c.t0 >= s.t1 || c.t1 <= s.t0) continue;
        expect(["enter", "exit", "move", "give", "hold"].includes(c.verb), `${s.kind} on ${s.actor} ${s.t0}-${s.t1} over ${c.id}`).toBe(false);
      }
    }
    // The baker's reaction (a close-up candidate) comes while the crew carries the oven across: stay wide.
    expect(shots.some((s) => s.actor === "master" && s.t0 < 4.4 && s.t1 > 3.3)).toBe(false);
  });

  test("a close-up only while everyone else holds still", () => {
    for (const [d, cast] of fixtures) {
      const { scene, rigs } = composeScene(d, cast);
      for (const s of frameScene(scene, rigs).shots ?? []) {
        if (s.kind !== "close") continue;
        for (const c of scene.clips) {
          if (c.actor === s.actor || c.t0 >= s.t1 || c.t1 <= s.t0) continue;
          expect(["emote", "face"].includes(c.verb), `${d.id} close on ${s.actor} over ${c.id} ${c.verb}`).toBe(true);
        }
      }
    }
  });
});

describe("a big load carried by a crew", () => {
  const { scene, rigs } = compose(ovenIn);
  test("goes low in front of the carriers, centred on them, under their faces", () => {
    let seen = 0;
    for (let t = 3.2; t <= 7.5; t += 0.25) {
      const f = evaluateScene(scene, rigs, t, { shot: "wide" });
      const oven = f.actors.find((a) => a.id === "oven")!;
      const crew = f.actors.filter((a) => a.id.startsWith("crew-"));
      expect(oven.over, `t=${t}`).toEqual(["crew-1", "crew-2", "crew-3"]);
      expect(oven.behind).toBeUndefined();
      seen++;
      const mid = crew.reduce((s, a) => s + a.x, 0) / crew.length;
      expect(Math.abs(oven.x - mid), `t=${t}`).toBeLessThan(40);
      const prop = scene.props!.oven;
      const top = oven.y + prop.bounds.y * oven.scale;
      const bottom = oven.y + (prop.bounds.y + prop.bounds.h) * oven.scale;
      for (const a of crew) {
        const rig = rigs[a.rig];
        const tall = -rig.bounds.y * a.scale;
        // Below the neck (faces clear), over the middle (hips), off the floor.
        expect(top, `${a.id} t=${t}`).toBeGreaterThan(a.y + rig.joints.neck.y * a.scale);
        expect(bottom, `${a.id} t=${t}`).toBeGreaterThan(a.y + rig.joints.hips.y * a.scale);
        expect(top, `${a.id} t=${t}`).toBeLessThan(a.y - tall * 0.4);
        expect(bottom, `${a.id} t=${t}`).toBeLessThan(a.y);
      }
    }
    expect(seen).toBeGreaterThan(10);
  });

  test("a small prop taken at chest by two is carried low in front; overhead stays overhead", () => {
    const d = (demo.scenes as unknown as SceneDoc[]).find((s) => s.id === "scene-4")!;
    const { scene: s4, rigs: r4 } = composeScene(d, demo.cast as unknown as CastItem[]);
    const f = evaluateScene(s4, r4, 6.5);
    const board = f.actors.find((a) => a.id === "drawn-character")!;
    expect(board.over?.length).toBe(2);
    const up: SceneDoc = {
      ...d,
      clips: d.clips.map((c) => (c.verb === "hold" && c.params?.prop === "drawn-character" ? { ...c, params: { ...c.params, at: "overhead" } } : c)),
    };
    const { scene: su, rigs: ru } = composeScene(up, demo.cast as unknown as CastItem[]);
    const b2 = evaluateScene(su, ru, 6.5).actors.find((a) => a.id === "drawn-character")!;
    expect(b2.over).toBeUndefined();
    expect(b2.behind).toBeDefined();
  });
});

describe("group members are different people in the same outfit", () => {
  test("memberSpec: member 0 is the group's spec; others vary hair, skin, build, keep garments and extras", () => {
    const base = SAMPLE_SPECS.master;
    expect(memberSpec(base, "crowd", 0)).toBe(base);
    const ms = [1, 2, 3, 4].map((i) => memberSpec(base, "crowd", i));
    expect(memberSpec(base, "crowd", 2)).toEqual(ms[1]);
    for (const m of ms) {
      expect(m.bottom).toEqual(base.bottom);
      expect(m.extras).toEqual(base.extras);
      expect(m.top.style).toBe(base.top.style);
      expect(m.shoes).toBe(base.shoes);
      expect(m.skin).not.toBe(base.skin);
      for (const k of ["height", "width", "head"] as const) expect(Math.abs(m.build[k] / base.build[k] - 1)).toBeLessThan(0.08);
      // The top's colour shifts a little in lightness only.
      const ch = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
      const d = ch(m.top.color).map((v, i) => v - ch(base.top.color)[i]);
      expect(Math.max(...d.map(Math.abs))).toBeLessThan(40);
    }
    const looks = new Set(ms.map((m) => `${m.hair.style}|${m.hair.color}|${m.skin}`));
    expect(looks.size).toBe(ms.length);
  });

  test("compose gives each member of a group its own rig", () => {
    const d = (demo.scenes as unknown as SceneDoc[]).find((s) => s.id === "scene-4")!;
    const { scene, rigs } = composeScene(d, demo.cast as unknown as CastItem[]);
    const hands = scene.actors.filter((a) => a.id.startsWith("quick-hands"));
    expect(new Set(hands.map((a) => a.rig)).size).toBe(hands.length);
    expect(hands.map((a) => a.rig)).toContain(memberRigId("quick-hands", 1));
    for (const a of hands) expect(rigs[a.rig]).toBeDefined();
  });
});

describe("floor props stand on their drawing's bottom", () => {
  test("the drawn bottom touches the ground line", () => {
    const d = doc("floor", { actors: [{ id: "cup", rig: "coffee", x: 900 }, { id: "f", rig: "founder", x: 600 }] });
    const { scene, rigs } = compose(d);
    const f = evaluateScene(scene, rigs, 1);
    const cup = f.actors.find((a) => a.id === "cup")!;
    const prop = (scene as Scene).props!.coffee;
    const ink = svgBox(prop.svg).maxY + 1.2;
    expect(cup.y + Math.min(prop.bounds.y + prop.bounds.h, ink) * cup.scale).toBeCloseTo(scene.groundY!, 3);
  });
});
