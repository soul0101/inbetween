import { describe, expect, it } from "vitest";
import type { SceneDoc } from "@/studio/contract";
import { PAYOFF_TAIL, bodyEnd, captionEnd, paceScene, roomNeeded } from "./pacing";
import { KEY_HOLD, readSeconds } from "./validate";

const scene = (over: Partial<SceneDoc> = {}): SceneDoc => ({
  id: "scene-1",
  line: "Rosa bakes bread.",
  mentions: [],
  status: "ready",
  set: { wall: "#F7F3EA", floor: "#EDE7DA", shape: "none", shapeColor: "#E6DCC8", shapeX: 960 },
  duration: 8,
  actors: [{ id: "rosa", rig: "rosa", x: 900 }],
  clips: [
    { id: "c1", actor: "rosa", verb: "do", t0: 0.2, t1: 2.4, params: { motion: "present" } },
    { id: "c2", actor: "rosa", verb: "do", t0: 2.6, t1: 4.1, params: { motion: "nod" } },
    { id: "c3", actor: "rosa", verb: "emote", t0: 3, t1: 7.5, params: { emotion: "happy" } },
  ],
  camera: [],
  caption: { text: "Rosa bakes bread.", position: "bottom" },
  ...over,
});

describe("pacing by code", () => {
  it("ends KEY_HOLD after the last body clip and shortens what runs past the end", () => {
    const out = paceScene(scene());
    expect(out.duration).toBe(4.6);
    expect(bodyEnd(out) + KEY_HOLD).toBeCloseTo(out.duration, 6);
    // The face holds to the final stillness, not past it.
    expect(out.clips.find((c) => c.id === "c3")!.t1).toBe(4.1);
    for (const c of out.clips) expect(c.t1).toBeLessThanOrEqual(out.duration);
  });

  it("never ends before the caption's last word nor shorter than the line takes to read", () => {
    const line = "The whole street lines up outside the bakery to help her carry it in.";
    const out = paceScene(scene({ line, caption: { text: line, position: "bottom" } }));
    expect(out.duration).toBeGreaterThanOrEqual(readSeconds(line));
    expect(out.duration).toBeGreaterThanOrEqual(captionEnd(out) + KEY_HOLD - 1e-9);
    expect(out.duration).toBeLessThan(8);
  });

  it("the last scene holds its payoff longer; a scene is never lengthened", () => {
    expect(paceScene(scene(), { last: true }).duration).toBe(4.1 + PAYOFF_TAIL);
    const short = scene({ duration: 4, clips: [{ id: "c1", actor: "rosa", verb: "do", t0: 0.2, t1: 3.9, params: { motion: "present" } }] });
    expect(paceScene(short)).toBe(short);
  });

  it("a note that moves an action later gets the room it needs back", () => {
    const paced = paceScene(scene());
    expect(roomNeeded(paced)).toBeUndefined();
    const later = { ...paced, clips: paced.clips.map((c) => (c.id === "c2" ? { ...c, t0: 3.2, t1: 4.7 } : c)) };
    expect(roomNeeded(later)).toBe(5.2);
  });
});
