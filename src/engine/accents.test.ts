import { describe, expect, test } from "vitest";
import { ACCENT, accentMarks } from "./accents";
import { SAMPLE_CAST } from "./kit/samples";
import { REVIEW } from "./scenes/review";
import { evaluateScene } from "./scene";
import { getMotion } from "./motions";
import type { Clip } from "./types";
import { composeScene } from "@/studio/compose";
import type { SceneDoc } from "@/studio/contract";

const doc = (over: Partial<SceneDoc>): SceneDoc => ({
  id: "acc",
  line: "",
  mentions: [],
  status: "ready",
  set: { wall: "#F4EFE6", floor: "#E8E0D2", shape: "none", shapeColor: "#E2D6C2", shapeX: 960 },
  duration: 4,
  actors: [{ id: "f", rig: "founder", x: 900, facing: 1 }],
  clips: [],
  camera: [],
  ...over,
});
const gesture = (motion: string, t0 = 0.5, over: Partial<SceneDoc> = {}) =>
  composeScene(doc({ id: `acc-${motion}-${t0}`, clips: [{ id: "c", actor: "f", verb: "do", t0, t1: t0 + 2.4, params: { motion } }], ...over }), SAMPLE_CAST);
const marksAt = (c: ReturnType<typeof composeScene>, t: number) => evaluateScene(c.scene, c.rigs, t).marks ?? [];
const F = 1 / 24;

describe("accent marks", () => {
  test("press: three ticks at the snap, nothing before it", () => {
    const c = gesture("press");
    expect(marksAt(c, 0.5 + 6 * F)).toHaveLength(0);
    const m = marksAt(c, 0.5 + 13 * F);
    expect(m).toHaveLength(1);
    expect(m[0].strokes).toHaveLength(3);
    expect(m[0].opacity).toBeGreaterThan(0.3);
    expect(marksAt(c, 0.5 + 24 * F)).toHaveLength(0);
  });

  test("clap marks each contact; cheer and react mark their peaks", () => {
    expect(marksAt(gesture("clap"), 0.5 + 11.5 * F).length).toBeGreaterThan(0);
    expect(marksAt(gesture("clap"), 0.5 + 16.5 * F)).toHaveLength(0);
    const cheer = marksAt(gesture("cheer"), 0.5 + 13 * F);
    expect(cheer[0].strokes).toHaveLength(4); // two over each raised hand
    expect(marksAt(gesture("react"), 0.5 + 7 * F)[0].strokes.length).toBe(3);
  });

  test("gives, walks and idles carry no marks", () => {
    const give = composeScene(
      doc({
        actors: [
          { id: "f", rig: "founder", x: 760, facing: 1, prop: "coffee" },
          { id: "m", rig: "master", x: 1100, facing: -1 },
        ],
        clips: [
          { id: "g", actor: "f", verb: "give", t0: 0.5, t1: 2, params: { to: "m" } },
          { id: "w", actor: "m", verb: "move", t0: 2.2, t1: 3.6, params: { x: 1400 } },
        ],
      }),
      SAMPLE_CAST,
    );
    for (let t = 0.4; t < 4; t += 0.05) expect(marksAt(give, t)).toHaveLength(0);
  });

  test("write lays strokes on a held pad one after another; without a pad the hand works alone", () => {
    const pad = composeScene(
      doc({ id: "pad", actors: [{ id: "f", rig: "master", x: 900, facing: 1, prop: "story", hand: "L" }], clips: [{ id: "c", actor: "f", verb: "do", t0: 0.5, t1: 3, params: { motion: "write" } }] }),
      SAMPLE_CAST,
    );
    const early = marksAt(pad, 0.5 + 1 * F);
    const later = marksAt(pad, 0.5 + 13 * F);
    expect(early.length).toBeGreaterThan(0);
    expect(later.length).toBeGreaterThan(early.length);
    expect(later.length).toBeLessThanOrEqual(4);
    expect(marksAt(gesture("write"), 1.2)).toHaveLength(0);
  });

  test("quiet during the scene's ease-in, fading with its ease-out", () => {
    const c = gesture("react", 0);
    expect(marksAt(c, 0.3)).toHaveLength(0);
    expect(ACCENT.quiet).toBeGreaterThanOrEqual(0.35);
    // The same clap frame, in a scene that is ending versus one that is not.
    const t = 1.0 + 12 * F;
    const ending = marksAt(gesture("clap", 1.0, { duration: t + 0.08 }), t)[0]?.opacity ?? 0;
    const running = marksAt(gesture("clap", 1.0), t)[0]?.opacity ?? 0;
    expect(running).toBeGreaterThan(0.2);
    expect(ending).toBeLessThan(running * 0.6);
  });

  test("never inside the caption band", () => {
    const c = gesture("cheer");
    const f = evaluateScene(c.scene, c.rigs, 0.5 + 13 * F);
    const motionOf = (template: string, clip: Clip) => (clip.verb === "do" ? getMotion(template, String(clip.params?.motion)) : null);
    const input = { scene: c.scene, rigs: c.rigs, actors: f.actors, camera: f.camera, t: f.t, motionOf };
    expect(accentMarks({ ...input, band: null }).length).toBeGreaterThan(0);
    expect(accentMarks({ ...input, band: { top: 0, bottom: 1080 } })).toHaveLength(0);
  });

  test("a group cheer is thinned and staggered; back-row marks are smaller", () => {
    const r = REVIEW.find((x) => x.id === "crowd-cheer")!;
    const c = composeScene(r.doc, SAMPLE_CAST);
    let most = 0;
    for (let t = 1; t < 2.6; t += 1 / 30) most = Math.max(most, new Set(marksAt(c, t).map((m) => m.actor)).size);
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(ACCENT.crowd);

    const rows = composeScene(
      doc({
        id: "rows-acc",
        actors: [
          { id: "f", rig: "founder", x: 800, facing: 1 },
          { id: "b", rig: "founder", x: 1100, facing: 1, row: "back" },
        ],
        clips: [
          { id: "1", actor: "f", verb: "do", t0: 0.5, t1: 2.9, params: { motion: "press" } },
          { id: "2", actor: "b", verb: "do", t0: 0.5, t1: 2.9, params: { motion: "press" } },
        ],
      }),
      SAMPLE_CAST,
    );
    const m = marksAt(rows, 0.5 + 13 * F);
    const front = m.find((x) => x.actor === "f")!;
    const back = m.find((x) => x.actor === "b")!;
    expect(back.width).toBeLessThan(front.width);
    expect(back.opacity).toBeLessThan(front.opacity);
  });

  test("marks are a pure function of (scene, t)", () => {
    const c = gesture("cheer");
    expect(marksAt(c, 1.03)).toEqual(marksAt(c, 1.03));
  });
});
