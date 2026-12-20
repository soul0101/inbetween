import { describe, expect, test } from "vitest";
import { boneTransforms } from "./fk";
import { SAMPLE_CAST, SAMPLE_FILM } from "./kit/samples";
import { REVIEW } from "./scenes/review";
import { evaluateScene, frameBoxes } from "./scene";
import { svgBox, transformBox } from "./svgbbox";
import type { Rig, ActorFrame } from "./types";
import { composeScene } from "@/studio/compose";
import type { CastItem, SceneDoc } from "@/studio/contract";
import demo from "../../fixtures/demo/project.json";
import ship from "../../fixtures/ship/project.json";

/** Founder carries the notebook across (the interface's case), with chest holds for each rig. */
const carry = (rig: string, prop: string): SceneDoc => ({
  id: `carry-${rig}-${prop}`,
  line: "",
  mentions: [],
  status: "ready",
  set: { wall: "#F7F3EA", floor: "#EDE7DA", shape: "none", shapeColor: "#E6DCC8", shapeX: 960 },
  duration: 7,
  actors: [
    { id: "f", rig, x: 640, facing: 1 },
    { id: "p", rig: prop, x: 720 },
    { id: "m", rig: "master", x: 1300, facing: -1 },
  ],
  clips: [
    { id: "h", actor: "f", verb: "hold", t0: 0.3, t1: 1.6, params: { prop: "p" } },
    { id: "w", actor: "f", verb: "move", t0: 1.8, t1: 3.4, params: { x: 1000 } },
    { id: "g", actor: "f", verb: "give", t0: 3.6, t1: 4.8, params: { to: "m", prop: "p" } },
  ],
  camera: [],
});

const RIGS = ["founder", "master", "nexus", "editor", "producer", "hand"];
const own: [SceneDoc, CastItem[]][] = [...SAMPLE_FILM, ...REVIEW.map((r) => r.doc), ...RIGS.flatMap((r) => [carry(r, "story"), carry(r, "coffee")])].map((d) => [d, SAMPLE_CAST]);
const fixtures = [demo, ship].flatMap((p) => (p.scenes as unknown as SceneDoc[]).map((d) => [d, p.cast as unknown as CastItem[]] as [SceneDoc, CastItem[]]));
const docs = [...own, ...fixtures];

/** The face (brows to chin) in screen space. */
function faceBox(rig: Rig, a: ActorFrame, cam: { x: number; y: number; zoom: number }) {
  const head = rig.parts.find((p) => p.id === "head");
  if (!head) return null;
  const m = boneTransforms(rig, a.pose)[head.bone];
  const b = transformBox(m, svgBox(head.svg));
  const top = b.minY + (b.maxY - b.minY) * 0.3;
  const X = (v: number) => 960 + cam.zoom * (a.x + v * a.scale - cam.x);
  const Y = (v: number) => 540 + cam.zoom * (a.y + v * a.scale - cam.y);
  const w = (b.maxX - b.minX) * 0.1;
  const xs = [X(b.minX + w), X(b.maxX - w)];
  // Brows to just above the chin line (a prop may touch the chin in passing).
  return { l: Math.min(...xs), r: Math.max(...xs), t: Y(top), b: Y(b.maxY - (b.maxY - b.minY) * 0.12) };
}

describe("held props", () => {
  test("a held, carried, given or put-down prop never covers the holder's face", () => {
    const bad: string[] = [];
    for (const [d, cast] of docs) {
      if (d.status !== "ready") continue;
      const { scene, rigs } = composeScene(d, cast);
      for (let t = 0; t <= scene.duration; t += 1 / 12) {
        const f = evaluateScene(scene, rigs, t, { shot: "wide" });
        const boxes = frameBoxes(scene, rigs, f);
        for (const a of f.actors) {
          const rig = rigs[a.rig];
          if (!rig || a.hidden) continue;
          // A lift passes the face on its way up (not a hold pose): skip its rising part.
          const lifting = scene.clips.some((c) => c.actor === a.id && c.verb === "hold" && c.params?.at === "overhead" && t >= c.t0 && t <= c.t0 + 0.75 * (c.t1 - c.t0));
          if (lifting) continue;
          // The handover itself: the prop travels from the giver's hand, which may be at a shorter taker's face.
          const receiving = scene.clips.some((c) => c.verb === "give" && c.params?.to === a.id && t >= c.t0 && t <= c.t1);
          if (receiving) continue;
          const face = faceBox(rig, a, f.camera);
          if (!face) continue;
          // The actor's own carried prop (outside its gestures).
          const own = a.prop ? scene.props?.[a.prop] : undefined;
          const gesturing = scene.clips.some((c) => c.actor === a.id && c.verb === "do" && c.t0 <= t && t <= c.t1);
          if (own && a.propAt && !gesturing) {
            const ps = own.scale ?? 1;
            const X = (v: number) => 960 + f.camera.zoom * (a.x + v * a.scale - f.camera.x);
            const Y = (v: number) => 540 + f.camera.zoom * (a.y + v * a.scale - f.camera.y);
            const xs = [X(a.propAt.x + own.bounds.x * ps), X(a.propAt.x + (own.bounds.x + own.bounds.w) * ps)];
            const pb = { l: Math.min(...xs), r: Math.max(...xs), t: Y(a.propAt.y + own.bounds.y * ps), b: Y(a.propAt.y + (own.bounds.y + own.bounds.h) * ps) };
            const ov = Math.min(pb.r, face.r) - Math.max(pb.l, face.l) > 2 && Math.min(pb.b, face.b) - Math.max(pb.t, face.t) > 2;
            if (ov) bad.push(`${d.id} ${a.id}/own ${a.prop} t=${t.toFixed(2)}`);
          }
          // Prop actors near this actor's hands (held).
          for (const p of f.actors) {
            if (rigs[p.rig] || p.hidden || (p.opacity ?? 1) < 0.5) continue;
            const pb = boxes.find((b) => b.id === p.id);
            if (!pb) continue;
            const held = scene.clips.some((c) => c.actor === a.id && (c.verb === "hold" || c.verb === "give") && c.t0 <= t && t <= (c.t1 ?? c.t0) + 4);
            if (!held) continue;
            // Still on the surface behind the holder (drawn before it by depth): it cannot cover the face.
            if (!p.over?.length && !p.behind && p.y < a.y - 1) continue;
            const ov = Math.min(pb.r, face.r) - Math.max(pb.l, face.l) > 2 && Math.min(pb.b, face.b) - Math.max(pb.t, face.t) > 2;
            if (ov) bad.push(`${d.id} ${a.id}/${p.id} t=${t.toFixed(2)}`);
          }
        }
      }
    }
    expect(bad, `${bad.length} frames`).toEqual([]);
  });
});
