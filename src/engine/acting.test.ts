import { describe, expect, test } from "vitest";
import { SAMPLE_CAST } from "./kit/samples";
import { emotionOf, EMOTIONS, GAZE_MAX, LIDS_MAX } from "./acting";
import { evaluateScene } from "./scene";
import { composeScene } from "@/studio/compose";
import type { SceneDoc } from "@/studio/contract";
import demo from "../../fixtures/demo/project.json";
import ship from "../../fixtures/ship/project.json";

const doc = (clips: SceneDoc["clips"]): SceneDoc => ({
  id: "act",
  line: "",
  mentions: [],
  status: "ready",
  set: { wall: "#F7F3EA", floor: "#EDE7DA", shape: "none", shapeColor: "#E6DCC8", shapeX: 960 },
  duration: 4,
  actors: [
    { id: "a", rig: "founder", x: 700, facing: 1 },
    { id: "b", rig: "master", x: 1200, facing: -1 },
  ],
  clips,
  camera: [],
});

describe("acting", () => {
  test("an emote is face only: the body pose is the same as without it", () => {
    const plain = composeScene(doc([]), SAMPLE_CAST);
    for (const emotion of ["surprise", "happy", "proud", "thinking", "determined"]) {
      const withEmote = composeScene(doc([{ id: "e", actor: "a", verb: "emote", t0: 0.5, t1: 3, params: { emotion } }]), SAMPLE_CAST);
      for (const t of [1, 1.6, 2.4]) {
        const p = evaluateScene(plain.scene, plain.rigs, t).actors.find((x) => x.id === "a")!.pose;
        const q = evaluateScene(withEmote.scene, withEmote.rigs, t).actors.find((x) => x.id === "a")!.pose;
        expect(q.rot, `${emotion} t=${t}`).toEqual(p.rot);
      }
    }
    expect(emotionOf("surprise")).toBe("shocked");
  });
  test("faces stay awake: lids at least 80% open unless blinking, sad or thinking; gaze within a third", () => {
    expect(EMOTIONS.determined.lids ?? 0).toBeLessThanOrEqual(LIDS_MAX);
    for (const p of [demo, ship]) {
      for (const d of p.scenes as unknown as SceneDoc[]) {
        const { scene, rigs } = composeScene(d, p.cast as never);
        for (let t = 0; t <= scene.duration; t += 0.25) {
          for (const a of evaluateScene(scene, rigs, t).actors) {
            const c = a.pose.channels;
            if (!rigs[a.rig] || c.lids === undefined) continue;
            expect(Math.abs(c.eyeX), `${d.id} ${a.id} t=${t}`).toBeLessThanOrEqual(GAZE_MAX + 1e-9);
            expect(Math.abs(c.eyeY), `${d.id} ${a.id} t=${t}`).toBeLessThanOrEqual(GAZE_MAX * 1.4 + 1e-9);
            const mood = scene.clips.some((k) => k.actor === a.id && ((k.verb === "emote" && ["sad", "thinking", "think"].includes(String(k.params?.emotion))) || (k.verb === "do" && k.params?.motion === "think")) && k.t0 - 0.3 <= t && t <= k.t1 + 0.3);
            if (!mood && c.lids > LIDS_MAX + 1e-9) {
              // Only a blink closes them further.
              expect(c.lids > 0.3, `${d.id} ${a.id} t=${t} lids ${c.lids}`).toBe(true);
            }
          }
        }
      }
    }
  });
});
