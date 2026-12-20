import { describe, expect, test } from "vitest";
import { anchorWorld, boneTransforms } from "./fk";
import { SAMPLE_CAST, SAMPLE_FILM } from "./kit/samples";
import { REVIEW } from "./scenes/review";
import { captionLayout, evaluateScene, frameBoxes, frameScene, SHOTS } from "./scene";
import { composeScene } from "@/studio/compose";
import type { SceneDoc } from "@/studio/contract";

const docs: SceneDoc[] = [...SAMPLE_FILM, ...REVIEW.map((r) => r.doc)];

describe("shot variety", () => {
  test("some scenes cut; cuts are deterministic, at least 1.2 s apart and clear of both ends", () => {
    let cuts = 0;
    for (const d of docs) {
      const { scene, rigs } = composeScene(d, SAMPLE_CAST);
      const fr = frameScene(scene, rigs);
      const shots = fr.shots ?? [];
      cuts += shots.length;
      let last = 0;
      for (const sh of shots) {
        expect(sh.t0 - last, d.id).toBeGreaterThanOrEqual(SHOTS.minShot - 1e-9);
        expect(sh.t1 - sh.t0, d.id).toBeGreaterThanOrEqual(SHOTS.minShot - 1e-9);
        expect(scene.duration - sh.t1, d.id).toBeGreaterThanOrEqual(SHOTS.minShot - 1e-9);
        last = sh.t1;
      }
      expect(evaluateScene(scene, rigs, shots[0]?.t0 ?? 1)).toEqual(evaluateScene(scene, rigs, shots[0]?.t0 ?? 1));
    }
    expect(cuts).toBeGreaterThan(0);
  });
  test("a medium or close never crops the acting hands or a held prop", () => {
    for (const d of docs) {
      const { scene, rigs } = composeScene(d, SAMPLE_CAST);
      for (const sh of frameScene(scene, rigs).shots ?? []) {
        for (let t = sh.t0; t < sh.t1; t += 1 / 12) {
          const f = evaluateScene(scene, rigs, t);
          const a = f.actors.find((x) => x.id === sh.actor)!;
          const rig = rigs[a.rig];
          const bt = boneTransforms(rig, a.pose);
          const X = (v: number) => 960 + f.camera.zoom * (v - f.camera.x);
          const Y = (v: number) => 540 + f.camera.zoom * (v - f.camera.y);
          for (const an of [rig.anchors.handL, rig.anchors.handR, rig.anchors.top]) {
            const p = anchorWorld(rig, bt, an);
            const x = X(a.x + p.x * a.scale);
            const y = Y(a.y + p.y * a.scale);
            if (an !== rig.anchors.top && sh.kind === "close" && y > 1080) continue; // resting hands below a close-up
            expect(x, `${d.id} ${sh.kind} t=${t.toFixed(2)}`).toBeGreaterThan(0);
            expect(x).toBeLessThan(1920);
            expect(y, `${d.id} ${sh.kind} t=${t.toFixed(2)}`).toBeGreaterThan(0);
            if (an === rig.anchors.top && scene.caption?.position === "bottom") expect(y).toBeLessThan(1080 * 0.815 - 70);
          }
        }
      }
    }
  });
});

const base = (over: Partial<SceneDoc>): SceneDoc => ({
  id: "p7",
  line: "",
  mentions: [],
  status: "ready",
  set: { wall: "#F7F3EA", floor: "#EDE7DA", shape: "none", shapeColor: "#E6DCC8", shapeX: 960 },
  duration: 8,
  actors: [],
  clips: [],
  camera: [],
  caption: { text: "Two of them and a story on the floor.", position: "bottom" },
  ...over,
});

describe("pass 7 staging rules", () => {
  test("a happy or proud emote is a close-up only with a big motion or as the last beat", () => {
    const d = base({
      actors: [
        { id: "a", rig: "founder", x: 700, facing: 1 },
        { id: "b", rig: "nexus", x: 1200, facing: -1 },
      ],
      clips: [
        { id: "c1", actor: "a", verb: "emote", t0: 1.4, t1: 2.2, params: { emotion: "proud" } },
        { id: "c2", actor: "b", verb: "do", t0: 3.6, t1: 5, params: { motion: "wave" } },
        { id: "c3", actor: "a", verb: "emote", t0: 6.2, t1: 6.6, params: { emotion: "proud" } },
      ],
    });
    const { scene, rigs } = composeScene(d, SAMPLE_CAST);
    const shots = frameScene(scene, rigs).shots ?? [];
    expect(shots.some((s) => s.t0 === 1.4)).toBe(false);
    expect(shots.some((s) => s.actor === "b" && s.kind === "medium")).toBe(true);
  });
  test("captions stay at the bottom; the wide framing stands floor props above the band", () => {
    const d = base({
      actors: [
        { id: "a", rig: "founder", x: 640, facing: 1 },
        { id: "reel", rig: "story", x: 960 },
      ],
    });
    const { scene, rigs } = composeScene(d, SAMPLE_CAST);
    expect(scene.caption?.position).toBe("bottom");
    const band = captionLayout(scene)!.band;
    const f = evaluateScene(scene, rigs, 1, { shot: "wide" });
    const reel = frameBoxes(scene, rigs, f).find((b) => b.id === "reel")!;
    expect(reel.b).toBeLessThanOrEqual(band.top);
  });
});
