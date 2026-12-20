import { describe, expect, test } from "vitest";
import { SAMPLE_CAST } from "./kit/samples";
import { cameraAt, evaluateScene, frameScene, keyBeat, moveKind, secondaryClips } from "./scene";
import { IDLE_FILL, isSecondary } from "./secondary";
import { composeScene } from "@/studio/compose";
import type { SceneDoc } from "@/studio/contract";

const SET = { wall: "#F7F3EA", floor: "#EDE7DA", shape: "none", shapeColor: "#E6DCC8", shapeX: 960 } as SceneDoc["set"];
const doc = (id: string, d: Partial<SceneDoc> = {}): SceneDoc => ({
  id,
  line: "",
  mentions: [],
  status: "ready",
  set: SET,
  duration: 7,
  actors: [
    { id: "founder", rig: "founder", x: 700, facing: 1 },
    { id: "nexus", rig: "nexus", x: 1200, facing: -1 },
  ],
  clips: [
    { id: "w", actor: "founder", verb: "do", t0: 1, t1: 3.2, params: { motion: "wave" } },
    { id: "n", actor: "nexus", verb: "do", t0: 4.2, t1: 5.4, params: { motion: "nod" } },
  ],
  camera: [],
  caption: { text: "The founder waves and Nexus nods back.", position: "bottom" },
  ...d,
});

describe("idle fill: secondary motion owned by code", () => {
  const { scene } = composeScene(doc("scene-1"), SAMPLE_CAST);
  const fills = secondaryClips(scene);

  test("fills only an actor's own gaps, with a margin, and stays out of the scene's clips", () => {
    expect(fills.length).toBeGreaterThan(0);
    for (const f of fills) {
      expect(isSecondary(f)).toBe(true);
      for (const c of scene.clips.filter((q) => q.actor === f.actor && q.verb !== "emote")) {
        expect(f.t1 <= c.t0 - IDLE_FILL.margin + 1e-6 || f.t0 >= c.t1 + IDLE_FILL.margin - 1e-6, `${f.id} over ${c.id}`).toBe(true);
      }
      expect(f.t1).toBeLessThanOrEqual(scene.duration - IDLE_FILL.tail + 1e-6);
    }
    expect(scene.clips.some(isSecondary)).toBe(false);
  });

  test("a listener leans toward whoever acts; nobody stands idle long", () => {
    // The founder's wave is the key action: nexus answers it (a nod on the key word) or leans toward it.
    const lean = fills.find((f) => f.actor === "nexus" && ["idle.attend", "nod"].includes(String(f.params?.motion)) && f.t0 < 1.8);
    expect(lean).toBeDefined();
    // nexus faces left (-1) toward the founder on its left: no mirror needed.
    if (lean!.params?.motion === "idle.attend") expect(lean!.params?.mirror).toBe(false);
    for (const id of ["founder", "nexus"]) {
      const busy = [...scene.clips.filter((c) => c.actor === id && c.verb !== "emote"), ...fills.filter((f) => f.actor === id)].sort((p, q) => p.t0 - q.t0);
      let from = 0;
      let longest = 0;
      for (const c of busy) {
        longest = Math.max(longest, c.t0 - from);
        from = Math.max(from, c.t1);
      }
      longest = Math.max(longest, scene.duration - IDLE_FILL.tail - from);
      expect(longest, id).toBeLessThan(IDLE_FILL.min + 2 * IDLE_FILL.margin);
    }
  });

  test("a fill moves the body but never counts as acting (others do not turn to it, no cut lands on it)", () => {
    const { scene: sc, rigs } = composeScene(doc("scene-1"), SAMPLE_CAST);
    const f = secondaryClips(sc).find((q) => q.params?.motion === "idle.shift" || q.params?.motion === "idle.attend")!;
    const t = (f.t0 + f.t1) / 2;
    const frame = evaluateScene(sc, rigs, t);
    expect(frame.actors.find((a) => a.id === f.actor)!.active).toEqual([]);
    expect(evaluateScene(sc, rigs, t)).toEqual(frame);
  });

  test("a caption word that names an idle actor gets a small nod", () => {
    const d = doc("scene-1", {
      caption: { text: "Then Nexus smiles at the founder.", position: "bottom" },
      clips: [{ id: "w", actor: "founder", verb: "do", t0: 3.2, t1: 5, params: { motion: "wave" } }],
    });
    const nods = secondaryClips(composeScene(d, SAMPLE_CAST).scene).filter((f) => f.params?.motion === "nod");
    expect(nods.some((f) => f.actor === "nexus" && f.params?.amplitude === IDLE_FILL.nodAmplitude)).toBe(true);
  });
});

describe("camera by code when the scene has no keys", () => {
  test("consecutive scenes take turns: drift, push, pan", () => {
    expect(["scene-1", "scene-2", "scene-3"].map((id) => moveKind({ id }))).toEqual(["push", "pan", "drift"]);
  });

  test("the camera is already moving in the first 0.3 s and keeps the feet line", () => {
    for (const id of ["scene-1", "scene-2", "scene-3"]) {
      const { scene, rigs } = composeScene(doc(id), SAMPLE_CAST);
      const fr = frameScene(scene, rigs);
      const a = cameraAt(scene, fr, 0);
      const b = cameraAt(scene, fr, 0.3);
      const moved = Math.abs(b.x - a.x) * b.zoom + Math.abs(b.zoom - a.zoom) * 1920;
      expect(moved, id).toBeGreaterThan(1.5);
      for (const c of [a, b]) expect(540 + c.zoom * (scene.groundY! - c.y), id).toBeCloseTo(fr.feet, 3);
    }
  });

  test("authored camera keys switch the code move off", () => {
    const { scene, rigs } = composeScene(doc("scene-2", { camera: [{ t: 0, x: 960, y: 540, zoom: 1 }] }), SAMPLE_CAST);
    expect(frameScene(scene, rigs).move).toBeUndefined();
  });

  test("the key beat is the strongest action (a reaction over a nod)", () => {
    const d = doc("scene-1", {
      clips: [
        { id: "n", actor: "nexus", verb: "do", t0: 1, t1: 2.2, params: { motion: "nod" } },
        { id: "r", actor: "founder", verb: "do", t0: 2.6, t1: 3.8, params: { motion: "react" } },
      ],
    });
    const { scene, rigs } = composeScene(d, SAMPLE_CAST);
    expect(keyBeat(scene, rigs)).toMatchObject({ actor: "founder", t0: 2.6 });
  });
});
