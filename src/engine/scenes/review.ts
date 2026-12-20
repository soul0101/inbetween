/**
 * Motion review scenes for /lab?review=<id>: each strip is 12 frames across a short window,
 * at film scale, to catch pops, slides and clipping by eye. The same docs feed the engine's
 * continuity tests.
 */
import type { SceneDoc } from "@/studio/contract";

const base = (id: string, duration: number, over: Partial<SceneDoc>): SceneDoc => ({
  id,
  line: "",
  mentions: [],
  status: "ready",
  set: { wall: "#F4EFE6", floor: "#E8E0D2", shape: "arch", shapeColor: "#E2D6C2", shapeX: 1300 },
  duration,
  actors: [],
  clips: [],
  camera: [],
  ...over,
});

export interface ReviewStrip {
  id: string;
  doc: SceneDoc;
  /** Window of the 12 frames, seconds. */
  from: number;
  to: number;
}

const walkIn = base("walk-in", 4, {
  actors: [{ id: "f", rig: "founder", facing: 1 }],
  clips: [{ id: "e", actor: "f", verb: "enter", t0: 0.2, t1: 2.2, params: { from: "left", x: 900 } }],
});
const give = base("give", 3.5, {
  actors: [
    { id: "f", rig: "founder", x: 760, facing: 1, prop: "coffee" },
    { id: "m", rig: "master", x: 1100, facing: -1 },
  ],
  clips: [{ id: "g", actor: "f", verb: "give", t0: 0.6, t1: 2.0, params: { to: "m" } }],
});
const carry = base("carry", 8, {
  actors: [
    { id: "h", rig: "hand", x: 640, facing: 1 },
    { id: "pg", rig: "story", x: 700 },
  ],
  clips: [
    { id: "l", actor: "h", verb: "hold", t0: 0.3, t1: 2.2, params: { prop: "pg", at: "overhead" } },
    { id: "m", actor: "h", verb: "move", t0: 2.5, t1: 4.6, params: { x: 1200 } },
    { id: "d", actor: "h", verb: "do", t0: 5, t1: 6.9, params: { motion: "putdown" } },
  ],
});
const gesture = (id: string, motion: string, prop?: string) =>
  base(id, 3, {
    actors: [{ id: "f", rig: "founder", x: 900, facing: 1, ...(prop ? { prop } : {}) }],
    clips: [{ id: "c", actor: "f", verb: "do", t0: 0.3, t1: 2.7, params: { motion } }],
  });
const backRow = base("back-row", 4, {
  actors: [
    { id: "f", rig: "founder", x: 760, facing: 1 },
    { id: "m", rig: "master", x: 1160, facing: -1 },
    { id: "e", rig: "editor", facing: -1, row: "back" },
  ],
  clips: [{ id: "w", actor: "e", verb: "enter", t0: 0.3, t1: 2.3, params: { from: "right", x: 960 } }],
});
const rows = base("rows", 5, {
  caption: { text: "The whole team cheers as the first users arrive.", position: "top" },
  actors: [
    { id: "a", rig: "founder", x: 600, facing: 1 },
    { id: "b", rig: "master", x: 800, facing: 1 },
    { id: "c", rig: "nexus", x: 1000, facing: -1 },
    { id: "d", rig: "producer", x: 1200, facing: -1 },
    { id: "e", rig: "editor", x: 700, facing: 1, row: "back" },
    { id: "g", rig: "hand", x: 900, facing: 1, row: "back" },
    { id: "k", rig: "editor", x: 1100, facing: -1, row: "back" },
  ],
  clips: [
    { id: "1", actor: "c", verb: "do", t0: 1, t1: 2.8, params: { motion: "cheer" } },
    { id: "2", actor: "g", verb: "do", t0: 1.4, t1: 3, params: { motion: "cheer" } },
  ],
});

const crowdCheer = base("crowd-cheer", 5, {
  caption: { text: "The whole team cheers as the first users arrive.", position: "top" },
  actors: [
    { id: "a", rig: "founder", x: 600, facing: 1 },
    { id: "b", rig: "master", x: 800, facing: 1 },
    { id: "c", rig: "nexus", x: 1000, facing: -1 },
    { id: "d", rig: "producer", x: 1200, facing: -1 },
    { id: "e", rig: "editor", x: 700, facing: 1, row: "back" },
    { id: "g", rig: "hand", x: 900, facing: 1, row: "back" },
    { id: "k", rig: "editor", x: 1100, facing: -1, row: "back" },
  ],
  clips: ["a", "b", "c", "d", "e", "g", "k"].map((actor, i) => ({ id: `c${i}`, actor, verb: "do" as const, t0: 0.8 + (i % 3) * 0.08, t1: 2.8, params: { motion: "cheer" } })),
});
const writePad = base("write-pad", 3, {
  actors: [{ id: "f", rig: "master", x: 900, facing: 1, prop: "story", hand: "L" }],
  clips: [{ id: "c", actor: "f", verb: "do", t0: 0.3, t1: 2.8, params: { motion: "write" } }],
});

export const REVIEW: ReviewStrip[] = [
  { id: "walk-stop", doc: walkIn, from: 1.4, to: 2.6 },
  { id: "give", doc: give, from: 0.7, to: 1.9 },
  { id: "lift", doc: carry, from: 0.3, to: 1.5 },
  { id: "carry", doc: carry, from: 2.5, to: 3.7 },
  { id: "putdown", doc: carry, from: 5.0, to: 6.2 },
  { id: "press", doc: gesture("press", "press"), from: 0.3, to: 1.5 },
  { id: "write", doc: gesture("write", "write", "coffee"), from: 0.4, to: 1.6 },
  { id: "type", doc: gesture("type", "type"), from: 0.4, to: 1.6 },
  { id: "cheer", doc: gesture("cheer", "cheer"), from: 0.3, to: 1.5 },
  { id: "talk-holding", doc: gesture("talk", "talk", "coffee"), from: 0.4, to: 1.6 },
  { id: "back-row", doc: backRow, from: 1.2, to: 2.4 },
  { id: "rows", doc: rows, from: 1.0, to: 2.2 },
  { id: "clap", doc: gesture("clap", "clap"), from: 0.6, to: 1.8 },
  { id: "react", doc: gesture("react", "react"), from: 0.3, to: 1.5 },
  { id: "think", doc: gesture("think", "think"), from: 0.8, to: 2.4 },
  { id: "write-bare", doc: gesture("write-bare", "write"), from: 0.6, to: 1.8 },
  { id: "write-pad", doc: writePad, from: 0.6, to: 1.8 },
  { id: "crowd-cheer", doc: crowdCheer, from: 1.1, to: 2.3 },
];
