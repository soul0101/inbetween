import { describe, expect, test } from "vitest";
import { stowChannel } from "./kit";
import { SAMPLE_CAST } from "./kit/samples";
import { evaluateScene, layerTransform } from "./scene";
import { svgBox } from "./svgbbox";
import type { Prop } from "./types";
import ship from "../../fixtures/ship/project.json";
import { composeScene } from "@/studio/compose";
import type { SceneDoc } from "@/studio/contract";
import demo from "../../fixtures/demo/project.json";
import type { CastItem } from "@/studio/contract";

const SET = { wall: "#F7F3EA", floor: "#EDE7DA", shape: "none", shapeColor: "#E6DCC8", shapeX: 960 } as SceneDoc["set"];
const DESK_Y = 680;
/** The drawn bottom of a prop (outline included), in its own units. */
const ink = (prop: Prop) => Math.min(prop.bounds.y + prop.bounds.h, svgBox(prop.svg).maxY + 1.2);

/** Master starts with the cup in hand (`prop` names the cup actor, which the scene places on a desk). */
const putDown = (cupX: number, extra: SceneDoc["clips"] = []): SceneDoc => ({
  id: "surface",
  line: "",
  mentions: [],
  status: "ready",
  set: SET,
  duration: 6,
  actors: [
    { id: "m", rig: "master", x: 800, facing: 1, prop: "cup", hand: "R" },
    { id: "cup", rig: "coffee", x: cupX, y: DESK_Y },
    { id: "f", rig: "founder", x: 1200, facing: -1 },
  ],
  clips: [{ id: "pd", actor: "m", verb: "do", t0: 1, t1: 3, params: { motion: "putdown" } }, ...extra],
  camera: [],
});

const at = (d: SceneDoc, t: number) => {
  const { scene, rigs } = composeScene(d, SAMPLE_CAST);
  return { scene, f: evaluateScene(scene, rigs, t, { shot: "wide" }) };
};
const actor = (f: ReturnType<typeof evaluateScene>, id: string) => f.actors.find((a) => a.id === id)!;

describe("put-down onto a surface", () => {
  test("a prop held from the start lands on the desk at its own y and x, and is not drawn twice", () => {
    const d = putDown(860);
    const start = at(d, 0.5).f;
    expect(actor(start, "m").prop).toBe("coffee");
    expect(actor(start, "cup").hidden).toBe(true);
    const { scene, f } = at(d, 5.5);
    const cup = actor(f, "cup");
    const prop = scene.props!.coffee;
    expect(cup.y).toBeCloseTo(DESK_Y - ink(prop) * cup.scale, 3);
    expect(cup.x).toBeCloseTo(860, 3);
    expect(actor(f, "m").prop).toBeNull();
  });

  test("the hands lower to the desk, not the floor: a short drop and no deep crouch", () => {
    const d = putDown(860);
    const { scene } = at(d, 0);
    const rel = 1 + (21 / 46) * 2;
    const f = at(d, rel - 0.01).f;
    const cup = actor(f, "cup");
    const prop = scene.props!.coffee;
    const rest = DESK_Y - ink(prop) * cup.scale;
    expect(Math.abs(cup.y - rest)).toBeLessThan(40);
    expect(actor(f, "m").pose.root.dy).toBeLessThan(8);
    // Feet stay planted on the floor through the shallower crouch.
    for (let t = 1; t <= 3; t += 0.1) expect(Math.abs(actor(at(d, t).f, "m").pose.root.dy)).toBeLessThan(10);
  });

  test("out of reach, it lands at the holder's reach point (still at the surface height)", () => {
    const d = putDown(1500);
    const f = at(d, 5.5).f;
    const cup = actor(f, "cup");
    expect(Math.abs(cup.x - 800)).toBeLessThan(80);
    expect(cup.y).toBeLessThan(DESK_Y);
  });

  test("a give that ends in a put-down sets it on the surface", () => {
    const d: SceneDoc = {
      ...putDown(1140),
      actors: [
        { id: "m", rig: "master", x: 800, facing: 1, prop: "cup", hand: "R" },
        { id: "cup", rig: "coffee", x: 1140, y: DESK_Y },
        { id: "f", rig: "founder", x: 1080, facing: -1 },
      ],
      clips: [
        { id: "g", actor: "m", verb: "give", t0: 0.5, t1: 1.7, params: { to: "f", prop: "cup" } },
        { id: "pd", actor: "f", verb: "do", t0: 2.2, t1: 4.2, params: { motion: "putdown" } },
      ],
    };
    const { scene, f } = at(d, 5.8);
    const cup = actor(f, "cup");
    const prop = scene.props!.coffee;
    expect(cup.y).toBeCloseTo(DESK_Y - ink(prop) * cup.scale, 3);
    expect(cup.x).toBeCloseTo(1140, 3);
  });

  test("a floor put-down still crouches to the floor", () => {
    const d: SceneDoc = { ...putDown(860), actors: [{ id: "m", rig: "master", x: 800, facing: 1, prop: "coffee", hand: "R" }] };
    const f = at(d, 1 + (21 / 46) * 2 - 0.01).f;
    expect(actor(f, "m").pose.root.dy).toBeGreaterThan(20);
  });
});

describe("hand-held extras step aside for a held prop", () => {
  test("the extra in the holding hand fades out while it holds and back after the release", () => {
    const d = putDown(860);
    const { rigs } = composeScene(d, SAMPLE_CAST);
    expect(rigs.master.parts.find((p) => p.id === "extra.pencil")?.fade).toBe(stowChannel("R"));
    const ch = (t: number) => actor(at(d, t).f, "m").pose.channels[stowChannel("R")] ?? 0;
    expect(ch(0.5)).toBeCloseTo(1, 3);
    expect(ch(5.5)).toBe(0);
    // A fade of a few frames after the release, not a pop.
    const rel = 1 + (21 / 46) * 2;
    expect(ch(rel + 0.05)).toBeGreaterThan(0.1);
    expect(ch(rel + 0.05)).toBeLessThan(1);
  });

  test("demo scene 5: Nexus's clipboard is stowed while lifting the film overhead", () => {
    const doc = (demo.scenes as unknown as SceneDoc[]).find((s) => s.id === "scene-5")!;
    const { scene, rigs } = composeScene(doc, demo.cast as unknown as CastItem[]);
    const nexus = scene.actors.find((a) => a.id === "nexus")!;
    const handExtras = rigs[nexus.rig].parts.filter((p) => p.fade);
    expect(handExtras.length).toBeGreaterThan(0);
    const level = (t: number) => {
      const a = evaluateScene(scene, rigs, t).actors.find((q) => q.id === "nexus")!;
      return Math.min(...handExtras.map((p) => a.pose.channels[p.fade!] ?? 0));
    };
    expect(level(4.0)).toBe(0);
    expect(level(6.5)).toBeCloseTo(1, 3);
  });
});

describe("a prop resting on furniture sits on it at every framing", () => {
  test("demo scene 1 coffee and ship scene 4 launch button: drawn bottom on the desk top, wide to close", () => {
    const cases = [
      [demo, "scene-1", "coffee"],
      [ship, "scene-4", "launch-button"],
    ] as const;
    const zooms = new Set<number>();
    for (const [p, sid, pid] of cases) {
      const doc = (p.scenes as unknown as SceneDoc[]).find((s) => s.id === sid)!;
      const { scene, rigs } = composeScene(doc, p.cast as unknown as CastItem[]);
      const desk = scene.actors.find((a) => a.id === pid)!.y!;
      const floor = scene.layers.find((l) => l.plane === "floor")!;
      for (const shot of ["auto", "wide"] as const)
        for (let t = 0; t <= scene.duration; t += 0.25) {
          const f = evaluateScene(scene, rigs, t, { shot });
          const a = f.actors.find((q) => q.id === pid)!;
          if (a.hidden || (a.opacity ?? 1) < 1) continue;
          const cam = f.camera;
          zooms.add(Math.round(cam.zoom * 10) / 10);
          const tf = layerTransform(floor.depth, cam);
          const deskTop = 540 + tf.scale * (desk + tf.dy - 540);
          const bottom = 540 + cam.zoom * (a.y + ink(scene.props![a.rig]) * a.scale - cam.y);
          expect(Math.abs(bottom - deskTop), `${sid} ${pid} t=${t.toFixed(2)} ${shot} zoom ${cam.zoom.toFixed(2)}`).toBeLessThan(1);
        }
    }
    // Wide, medium and close all came up.
    expect(Math.max(...zooms) - Math.min(...zooms)).toBeGreaterThan(0.4);
  });
});
