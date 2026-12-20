/**
 * Motion library for the biped template, FRONT VIEW (see ./author.ts for conventions).
 *
 * Craft numbers (24 fps): anticipation 3-6 frames at 10-15 % reverse travel; overshoot
 * 5-15 % settling in 6-10 frames; follow-through 2-4 frames per child bone; key poses held
 * 12+ frames; moves eased (never linear); hands travel on arcs because keys are joint angles.
 */
import { inOutSine, outQuad } from "../easing";
import { bake, k, restPose, sampleKeys } from "../motion";
import type { EaseName, Keyframe, Motion, Pose, Vec2 } from "../types";
import { NOMINAL_GEOMETRY } from "../kit/house";
import { ANKLE_Y, build, F, psToPose, RELAXED, ps, solveLegs, SIDES, type PS, type Side } from "./author";

export { mirrorPose } from "./author";

const NJ = NOMINAL_GEOMETRY.joints;
const ARM_LAG = { "arm.L.lower": 2, "arm.R.lower": 2, "hand.L": 3, "hand.R": 3, head: 2, neck: 1 };
const mod1 = (v: number) => v - Math.floor(v);
const lerp = (a: number, b: number, w: number) => a + (b - a) * w;

function curve(keys: [number, number, EaseName?][]): (s: number) => number {
  const kf: Keyframe[] = keys.map(([t, value, ease]) => ({ t, value, ease }));
  return (s) => sampleKeys(kf, s);
}

/* ------------------------------------------------------------------ */
/* Holding poses (shared by hold overlays, lift, carry, give, take)    */
/* ------------------------------------------------------------------ */

/** Both hands overhead (carrying something above the head). */
// Hands wide and high enough that a load clears the film-look head and hair (the load rests above the hair, gripped at its sides).
export const HOLD_UP: PS = { L: [-27, -216], R: [27, -216], hL: 14, hR: 14 };
/** Both hands in front of the chest. */
export const HOLD_CHEST: PS = { L: [-11, -122], R: [11, -122], hL: -10, hR: -10 };
/** Both hands low in front, at the hips: a big load carried by several, in front of their middles. */
export const HOLD_LOW: PS = { L: [-25, -88, "out"], R: [25, -88, "out"], hL: -6, hR: -6 };
/** One hand (R, the lead hand) raised in front of the body. */
/** One hand carries at the waist (a prop held higher covers the bigger head). */
export const HOLD_ONE: PS = { R: [14, -110, "out"], hR: -12 };

/* ------------------------------------------------------------------ */
/* Idle: breathing, blinks, weight shift (feet planted)                */
/* ------------------------------------------------------------------ */

const IDLE_F = 96; // 4 s
export const idle: Motion = build(
  "idle",
  IDLE_F,
  true,
  [
    { f: 0, p: ps(RELAXED, { dx: 0, sy: 1, hips: 0, spine: 0, head: 0 }) },
    { f: 24, p: ps(RELAXED, { aL: [-1, -9], dx: -2.4, sy: 1.014, hips: 1.8, spine: -2.2, head: 2 }) },
    { f: 48, p: ps(RELAXED, { dx: -1.6, sy: 1, hips: 1.2, spine: -1.4, head: 0.6 }) },
    { f: 72, p: ps(RELAXED, { aR: [-1, -9], dx: 1.2, sy: 1.014, hips: -1, spine: 1.2, head: -1.6 }) },
    { f: 96, p: ps(RELAXED, { dx: 0, sy: 1, hips: 0, spine: 0, head: 0 }) },
  ],
  {
    plant: "splay",
    lag: { "arm.L.lower": 3, "arm.R.lower": 3, head: 4 },
    channels: {
      blink: [
        [0, 0, "step"],
        [26, 1, "step"],
        [29, 0, "step"],
        [76, 1, "step"],
        [78, 0, "step"],
        [81, 1, "step"],
        [84, 0, "step"],
        [96, 0],
      ],
    },
  },
);

/* ------------------------------------------------------------------ */
/* Walk: legs swing in the picture plane, toward +x                    */
/* ------------------------------------------------------------------ */

const STANCE = 0.6;
const HEEL = { x: -6, y: -ANKLE_Y };
const TOE = { x: 9, y: -ANKLE_Y };
const DEG = Math.PI / 180;

/** Ankle position for a foot touching the floor at heel/toe/flat, with the flat-foot ankle x = g. */
function footOnGround(contact: "flat" | "heel" | "toe", g: number, a: number): Vec2 {
  if (contact === "flat") return { x: g, y: ANKLE_Y };
  const c = contact === "heel" ? HEEL : TOE;
  const ca = Math.cos(a * DEG);
  const sa = Math.sin(a * DEG);
  const rc = { x: c.x * ca - c.y * sa, y: c.x * sa + c.y * ca };
  return { x: g + c.x - rc.x, y: -rc.y };
}

/** Planted foot x relative to its hip over stance (moves back at constant speed). */
const stanceG = (half: number, p: number) => half - (2 * half * p) / STANCE;
/** Phase at which the left foot is directly under the body (a passing pose). */
export const WALK_PASSING = STANCE / 2;

function walkFoot(half: number, p: number): { ankle: Vec2; a: number } {
  p = mod1(p);
  const heel = -10 - half * 0.15;
  const toe = 18 + half * 0.4;
  if (p < STANCE) {
    if (p < 0.1) {
      const a = lerp(heel, 0, outQuad(p / 0.1));
      return { ankle: footOnGround("heel", stanceG(half, p), a), a };
    }
    if (p < 0.42) return { ankle: footOnGround("flat", stanceG(half, p), 0), a: 0 };
    const a = toe * ((p - 0.42) / (STANCE - 0.42)) ** 2;
    return { ankle: footOnGround("toe", stanceG(half, p), a), a };
  }
  const u = (p - STANCE) / (1 - STANCE);
  const from = footOnGround("toe", stanceG(half, STANCE), toe);
  const to = footOnGround("heel", stanceG(half, 0), heel);
  const lift = (4 + half * 0.16) * Math.sin(Math.PI * Math.pow(u, 0.85));
  const xs = inOutSine(u);
  const a = curve([
    [0, toe, "outQuad"],
    [0.4, 6, "inOutSine"],
    [0.8, -6, "outQuad"],
    [1, heel],
  ])(u);
  return { ankle: { x: lerp(from.x, to.x, xs), y: lerp(from.y, to.y, u) - lift }, a };
}

/** Body bob over one step (half cycle): down after contact, up at passing. */
const walkBob = curve([
  [0, 0.6, "inOutSine"],
  [0.18, 1.8, "inOutSine"],
  [0.5, -1, "inOutSine"],
  [0.78, -0.6, "inOutSine"],
  [1, 0.6],
]);

export function walkPose(half: number, p: number, arms = true): Pose {
  const pose = restPose();
  const k = half / 18;
  pose.root.dy = walkBob(mod1(p * 2)) * (0.6 + 0.4 * k);
  const ankle: Partial<Record<Side, Vec2>> = {};
  const foot: Partial<Record<Side, number>> = {};
  for (const s of SIDES) {
    const ph = s === "L" ? p : p + 0.5;
    const f = walkFoot(half, ph);
    ankle[s] = { x: NJ[`leg.${s}.upper`].x + f.ankle.x + (NJ[`foot.${s}`].x - NJ[`leg.${s}.upper`].x), y: f.ankle.y };
    foot[s] = f.a;
    if (arms) {
      // Arms counter-swing: the left arm is back (+rotation moves the hand to -x) when the left leg is forward.
      const c = Math.cos(2 * Math.PI * (ph - 0.04));
      // Front view: a modest swing reads as forward/back without flapping; the lead arm swings more.
      const amp = (6.5 + half * 0.36) * (s === "R" ? 1 : 0.8);
      pose.rot[`arm.${s}.upper`] = amp * c + (s === "L" ? -2 : 2);
      pose.rot[`arm.${s}.lower`] = -4 - 3 * k + 5 * Math.cos(2 * Math.PI * (ph - 0.12));
      pose.rot[`hand.${s}`] = 6 * Math.cos(2 * Math.PI * (ph - 0.2));
    }
  }
  pose.rot.hips = 1.2 * Math.sin(2 * Math.PI * p);
  pose.rot.spine = 1.5 + 0.8 * k - pose.rot.hips;
  pose.rot.chest = -0.8 * Math.sin(2 * Math.PI * p);
  pose.rot.head = -1 + 1.3 * Math.cos(4 * Math.PI * (p - 0.2));
  solveLegs(pose, "forward", ankle, foot);
  return pose;
}

/** Half strides (character units) of the baked walk variants: longer strides for faster walks. */
export const WALK_STRIDES = [12, 16, 20, 24, 28, 32, 36, 40];
export const WALKS: Motion[] = WALK_STRIDES.map((h) =>
  bake(h === 28 ? "walk" : `walk.${h}`, "biped", 1, true, 48, (u) => walkPose(h, u)),
);
export const walk: Motion = WALKS[WALK_STRIDES.indexOf(28)];
/** Default stride variant. */
export const WALK_DEFAULT_STRIDE = 28;
/** Body advance per cycle (nominal build) for a variant. */
export const walkAdvance = (half: number) => (2 * half) / STANCE;

/* ------------------------------------------------------------------ */
/* Upper-body gestures (feet planted)                                  */
/* ------------------------------------------------------------------ */

const WAVE_UP: PS = { R: [47, -170], hR: 8, spine: 1.5, head: 3, aL: [-2, -8] };
export const wave: Motion = build(
  "wave",
  56,
  false,
  [
    { f: 0, p: RELAXED },
    { f: 13, p: WAVE_UP, antic: 0.12, anticF: 4, over: 0.1, settleF: 7 },
    { f: 24, p: ps(WAVE_UP, { oR: { lower: 18 }, hR: 16 }), ease: "inOutSine" },
    { f: 29, p: ps(WAVE_UP, { oR: { lower: -16 }, hR: -12 }) },
    { f: 34, p: ps(WAVE_UP, { oR: { lower: 18 }, hR: 16 }) },
    { f: 39, p: ps(WAVE_UP, { oR: { lower: -14 }, hR: -10 }) },
    { f: 44, p: WAVE_UP },
    { f: 56, p: RELAXED, ease: "inOutCubic" },
  ],
  { plant: "splay", lag: ARM_LAG, channels: { mouth: [[0, 0, "step"], [14, 1, "step"], [26, 0, "step"], [56, 0]], brow: [[0, 0], [12, 0.6], [44, 0.6], [56, 0]] } },
);

const POINT: PS = { R: [75, -152, "down"], hR: -6, spine: 2.5, head: 2, aL: [-2, -8], hips: -0.6 };
export const point: Motion = build(
  "point",
  48,
  false,
  [
    { f: 0, p: RELAXED },
    { f: 10, p: POINT, antic: 0.14, anticF: 4, over: 0.09, settleF: 7 },
    { f: 36, p: ps(POINT, { head: 1.5 }) },
    { f: 48, p: RELAXED, ease: "inOutCubic" },
  ],
  { plant: "splay", lag: ARM_LAG, channels: { brow: [[0, 0], [9, 0.4], [36, 0.4], [48, 0]] } },
);

const TALK_A: PS = { R: [42, -118, "down"], hR: 16, aL: [-2, -8], head: 2.5, spine: 1 };
const TALK_B: PS = { R: [60, -142, "down"], hR: 36, aL: [-2, -8], head: -2.5, spine: 2 };
const TALK_C: PS = { R: [50, -126, "down"], hR: 24, L: [-36, -116, "down"], hL: -22, head: 0.5, spine: 0.5 };
export const talk: Motion = build(
  "talk",
  48,
  true,
  [
    { f: 0, p: TALK_A },
    { f: 9, p: TALK_B, ease: "inOutCubic" },
    { f: 18, p: ps(TALK_A, { head: 3.5 }), ease: "inOutCubic" },
    { f: 28, p: TALK_C, ease: "inOutCubic" },
    { f: 38, p: ps(TALK_B, { R: [54, -134, "down"], head: -1 }), ease: "inOutCubic" },
    { f: 48, p: TALK_A },
  ],
  {
    plant: "splay",
    lag: ARM_LAG,
    channels: {
      mouth: [
        [0, 0, "step"],
        [2, 1, "step"],
        [5, 0, "step"],
        [8, 1, "step"],
        [12, 0, "step"],
        [15, 1, "step"],
        [17, 0, "step"],
        [22, 1, "step"],
        [27, 0, "step"],
        [31, 1, "step"],
        [34, 0, "step"],
        [37, 1, "step"],
        [42, 0, "step"],
        [48, 0],
      ],
      nod: [[0, 0], [6, 0.35], [12, 0], [26, 0.3], [32, 0], [48, 0]],
      brow: [[0, 0], [18, 0.5], [26, 0], [48, 0]],
    },
  },
);

export const nod: Motion = build(
  "nod",
  30,
  false,
  [
    { f: 0, p: RELAXED },
    { f: 6, p: ps(RELAXED, { dy: 0.8, head: 0 }) },
    { f: 12, p: ps(RELAXED, { dy: 0.2 }) },
    { f: 17, p: ps(RELAXED, { dy: 0.7 }) },
    { f: 30, p: RELAXED },
  ],
  {
    plant: "splay",
    channels: {
      nod: [[0, 0], [2, -0.15], [7, 1, "inOutSine"], [12, 0.15], [17, 0.85], [24, -0.06], [30, 0]],
      blink: [[0, 0, "step"], [7, 1, "step"], [9, 0, "step"], [30, 0]],
    },
  },
);

const SHRUG: PS = { L: [-49, -121, "in"], R: [49, -121, "in"], hL: 30, hR: 30, head: -6, sy: 1.015, dy: -0.5 };
export const shrug: Motion = build(
  "shrug",
  38,
  false,
  [
    { f: 0, p: RELAXED },
    { f: 9, p: SHRUG, antic: 0.12, anticF: 3, over: 0.1, settleF: 6 },
    { f: 28, p: ps(SHRUG, { head: -5 }) },
    { f: 38, p: RELAXED, ease: "inOutCubic" },
  ],
  { plant: "splay", lag: ARM_LAG, channels: { brow: [[0, 0], [8, 1], [28, 1], [36, 0]], mouth: [[0, 0, "step"], [9, 1, "step"], [13, 0, "step"], [38, 0]] } },
);

const CLAP_OPEN: PS = { L: [-15, -129], R: [15, -129], hL: -24, hR: -24 };
const CLAP_SHUT: PS = { L: [-4.5, -127], R: [4.5, -127], hL: -34, hR: -34, dy: 0.6 };
export const clap: Motion = build(
  "clap",
  40,
  false,
  [
    { f: 0, p: RELAXED },
    { f: 8, p: CLAP_OPEN, ease: "outCubic" },
    { f: 11, p: CLAP_SHUT, ease: "inQuad" },
    { f: 15, p: CLAP_OPEN, ease: "outQuad" },
    { f: 18, p: CLAP_SHUT, ease: "inQuad" },
    { f: 22, p: CLAP_OPEN, ease: "outQuad" },
    { f: 25, p: CLAP_SHUT, ease: "inQuad" },
    { f: 28, p: ps(CLAP_OPEN, { L: [-13, -127], R: [13, -127] }), ease: "outQuad" },
    { f: 40, p: RELAXED, ease: "inOutCubic" },
  ],
  { plant: "splay", lag: { "hand.L": 1, "hand.R": 1 }, channels: { mouth: [[0, 0, "step"], [10, 1, "step"], [30, 0, "step"], [40, 0]] } },
);

const CHEER_UP: PS = { L: [-40, -199], R: [40, -199], hL: 12, hR: 12, sy: 1.035, head: 0 };
export const cheer: Motion = build(
  "cheer",
  44,
  false,
  [
    { f: 0, p: RELAXED },
    { f: 5, p: ps(RELAXED, { aL: [6, -3], aR: [6, -3], dy: 5, sy: 0.985 }) },
    { f: 11, p: CHEER_UP, ease: "outCubic", over: 0.08, settleF: 6 },
    { f: 21, p: ps(CHEER_UP, { L: [-37, -186], R: [37, -186], sy: 1.0, dy: 1.5 }) },
    { f: 26, p: CHEER_UP, ease: "outCubic" },
    { f: 36, p: ps(CHEER_UP, { head: 1 }) },
    { f: 44, p: RELAXED, ease: "inOutCubic" },
  ],
  { plant: "splay", lag: ARM_LAG, channels: { mouth: [[0, 0, "step"], [9, 1, "step"], [36, 0, "step"], [44, 0]], brow: [[0, 0], [10, 0.7], [36, 0.7], [44, 0]] } },
);

const THINK: PS = { R: [-12, -126, "out"], hR: -14, L: [12, -122, "out"], hL: -14, head: 5, spine: -0.8 };
export const think: Motion = build(
  "think",
  48,
  false,
  [
    { f: 0, p: RELAXED },
    { f: 13, p: THINK, antic: 0.1, anticF: 4, over: 0.06, settleF: 8 },
    { f: 33, p: ps(THINK, { head: 6.5 }) },
    { f: 48, p: ps(THINK, { head: 5 }) },
  ],
  {
    plant: "splay",
    lag: ARM_LAG,
    channels: { nod: [[0, 0], [14, -0.7], [48, -0.7]], blink: [[0, 0, "step"], [30, 1, "step"], [33, 0, "step"], [48, 0]], brow: [[0, 0], [14, 0.4], [48, 0.4]] },
  },
);

const PRESENT: PS = { R: [68, -133, "down"], hR: 30, aL: [-2, -8], spine: 2.5, head: 3 };
export const present: Motion = build(
  "present",
  44,
  false,
  [
    { f: 0, p: RELAXED },
    { f: 12, p: PRESENT, antic: 0.13, anticF: 4, over: 0.1, settleF: 8 },
    { f: 34, p: ps(PRESENT, { head: 2 }) },
    { f: 44, p: RELAXED, ease: "inOutCubic" },
  ],
  { plant: "splay", lag: ARM_LAG, channels: { mouth: [[0, 0, "step"], [12, 1, "step"], [18, 0, "step"], [44, 0]], brow: [[0, 0], [12, 0.5], [34, 0.5], [44, 0]] } },
);

/* ------------------------------------------------------------------ */
/* Give and take (lead hand R)                                         */
/* ------------------------------------------------------------------ */

const REACH: PS = { R: [64, -112, "down"], hR: 6, spine: 3, head: 2, aL: [-2, -8] };
export const give: Motion = build(
  "give",
  34,
  false,
  [
    { f: 0, p: ps(RELAXED, HOLD_ONE) },
    // The elbow turns over from the hold to the reach, so pass low and nearly straight (a scoop) rather than
    // whipping the forearm round.
    { f: 5, p: ps(RELAXED, { R: [40, -104, "out"], hR: -10, spine: 1.5, head: 1 }), ease: "inOutSine" },
    { f: 11, p: REACH, ease: "inOutSine", over: 0.04, settleF: 5 },
    { f: 23, p: ps(REACH, { head: 1 }) },
    { f: 34, p: RELAXED, ease: "inOutCubic" },
  ],
  { plant: "splay", lag: ARM_LAG },
);
export const take: Motion = build(
  "take",
  34,
  false,
  [
    { f: 0, p: RELAXED },
    { f: 11, p: REACH, antic: 0.1, anticF: 3, over: 0.06, settleF: 6 },
    { f: 22, p: ps(REACH, { head: 1 }) },
    // Back to the chest by the same low scoop as give (the elbow turns over near straight).
    { f: 27, p: ps(RELAXED, { R: [40, -104, "out"], hR: -10, spine: 0.5 }), ease: "inOutSine" },
    { f: 34, p: ps(RELAXED, HOLD_ONE), ease: "inOutSine" },
  ],
  { plant: "splay", lag: ARM_LAG },
);

/* ------------------------------------------------------------------ */
/* Lift: crouch, grab, raise overhead (ends in HOLD_UP)                */
/* ------------------------------------------------------------------ */

function liftMotion(id: string, end: PS): Motion {
  return build(
    id,
    46,
    false,
    [
      { f: 0, p: RELAXED },
      { f: 10, p: { L: [-22, -58, "out"], R: [22, -58, "out"], dy: 25, spine: 0, head: 0, hL: 0, hR: 0 }, ease: "inOutCubic", antic: 0.06, anticF: 3 },
      { f: 14, p: { L: [-21, -56, "out"], R: [21, -56, "out"], dy: 26.5, hL: -8, hR: -8 } },
      { f: 24, p: ps(HOLD_CHEST, { dy: 3, sy: 1.0 }), ease: "inOutCubic" },
      // The heave: even speed through the swing (the arms turn over past the shoulders), then a small settle.
      { f: 33, p: ps(end, { sy: 1.02 }), ease: "inOutSine", over: 0.05, settleF: 6 },
      { f: 46, p: end },
    ],
    { plant: "splay", lag: { "arm.L.lower": 2, "arm.R.lower": 2, "hand.L": 2, "hand.R": 2, head: 2 }, channels: { blink: [[0, 0, "step"], [12, 1, "step"], [15, 0, "step"], [46, 0]] } },
  );
}
export const lift: Motion = liftMotion("lift", HOLD_UP);
export const liftChest: Motion = liftMotion("lift.chest", HOLD_CHEST);
/** A big load picked up by several: crouch, grab, stand with it low in front (no heave to the chest). */
export const liftLow: Motion = build(
  "lift.low",
  46,
  false,
  [
    { f: 0, p: RELAXED },
    { f: 10, p: { L: [-22, -58, "out"], R: [22, -58, "out"], dy: 25, spine: 0, head: 0, hL: 0, hR: 0 }, ease: "inOutCubic", antic: 0.06, anticF: 3 },
    { f: 14, p: { L: [-22, -56, "out"], R: [22, -56, "out"], dy: 26.5, hL: -6, hR: -6 } },
    { f: 30, p: ps(HOLD_LOW, { dy: 3, sy: 1.01 }), ease: "inOutCubic" },
    { f: 38, p: HOLD_LOW, ease: "inOutSine" },
    { f: 46, p: HOLD_LOW },
  ],
  { plant: "splay", lag: { "arm.L.lower": 2, "arm.R.lower": 2, "hand.L": 2, "hand.R": 2, head: 2 }, channels: { blink: [[0, 0, "step"], [12, 1, "step"], [15, 0, "step"], [46, 0]] } },
);
/** Normalised time in a lift at which the hands close on the prop. */
export const LIFT_GRAB = 12 / 46;

/* ------------------------------------------------------------------ */
/* Holds (loop overlays) and carry                                     */
/* ------------------------------------------------------------------ */

function holdLoop(id: string, base: PS): Motion {
  return build(
    id,
    60,
    true,
    [
      { f: 0, p: base },
      { f: 30, p: ps(base, { oL: { upper: -1.5 }, oR: { upper: -1.5 } }) },
      { f: 60, p: base },
    ],
    {},
  );
}
export const holdUp = holdLoop("hold.up", HOLD_UP);
export const holdChest = holdLoop("hold.chest", HOLD_CHEST);
export const holdLow = holdLoop("hold.low", HOLD_LOW);
export const hold = holdLoop("hold", ps(HOLD_ONE));

/** Arm bones of each side. */
export const ARM_BONES: Record<Side, string[]> = {
  L: ["arm.L.upper", "arm.L.lower", "hand.L"],
  R: ["arm.R.upper", "arm.R.lower", "hand.R"],
};
/** Bones the one-hand hold owns (lead hand). Kept for compatibility. */
export const HOLD_BONES = ARM_BONES.R;

const UP_POSE = psToPose(HOLD_UP);
export const carry: Motion = bake("carry", "biped", 1, true, 48, (u) => {
  const p = walkPose(24, u, false);
  for (const b of [...ARM_BONES.L, ...ARM_BONES.R]) p.rot[b] = UP_POSE.rot[b] ?? 0;
  // The load bobs a beat after the body.
  const bob = Math.cos(4 * Math.PI * (u - 0.08));
  p.rot["arm.L.lower"] += 2 * bob;
  p.rot["arm.R.lower"] -= 2 * bob;
  return p;
});

/* ------------------------------------------------------------------ */
/* Jump and react (whole body)                                         */
/* ------------------------------------------------------------------ */

const JUMP_F = 38;
const JT = { crouch: 8, push: 10, take: 11, peak: 16.5, land: 22, absorb: 25 };
const JUMP_PEAK = -42;
const jumpDy = (f: number) => {
  if (f <= JT.take) return curve([[0, 0], [2, 0, "inOutCubic"], [JT.crouch, 10, "linear"], [JT.push, 8.5, "inQuad"], [JT.take, 0]])(f);
  if (f < JT.land) {
    const u = (f - JT.take) / (JT.land - JT.take);
    return 4 * JUMP_PEAK * u * (1 - u);
  }
  return curve([[JT.land, 0, "outQuad"], [JT.absorb, 8, "inOutSine"], [31, -0.6, "inOutSine"], [JUMP_F, 0]])(f);
};
const jumpSy = curve([[0, 1], [2, 1, "inOutSine"], [JT.crouch, 0.95, "linear"], [JT.push, 0.95, "outQuad"], [JT.take + 1, 1.08, "inOutSine"], [JT.peak, 1, "inOutSine"], [JT.land - 1, 1.03, "outQuad"], [JT.absorb, 0.93, "inOutSine"], [30, 1.01, "inOutSine"], [34, 1]]);
const jumpTuck = curve([[JT.take, 0, "outQuad"], [JT.peak, 4, "inOutSine"], [JT.land, 0]]);
const jumpArms = build(
  "jump.arms",
  JUMP_F,
  false,
  [
    { f: 0, p: RELAXED },
    { f: JT.crouch, p: { aL: [10, -4], aR: [10, -4], hL: -10, hR: -10, head: 0 }, ease: "inOutCubic" },
    { f: JT.take + 2, p: { L: [-37, -198], R: [37, -198], hL: 14, hR: 14 }, ease: "outCubic" },
    { f: JT.land - 2, p: { L: [-44, -176], R: [44, -176], hL: 4, hR: 4 } },
    { f: JT.absorb + 1, p: { L: [-38, -132], R: [38, -132], hL: -10, hR: -10 }, ease: "outQuad" },
    { f: JUMP_F, p: RELAXED, ease: "inOutCubic" },
  ],
  { lag: ARM_LAG },
);
export const jump: Motion = bake("jump", "biped", JUMP_F * F, false, Math.round(JUMP_F * F * 60), (u) => {
  const f = u * JUMP_F;
  const pose = sampleRawArms(jumpArms, u);
  pose.root = { dx: 0, dy: jumpDy(f), sy: jumpSy(f), sx: 1 + (1 - jumpSy(f)) * 0.5 };
  const air = f > JT.take && f < JT.land;
  const lift = air ? Math.min(0, pose.root.dy) - jumpTuck(f) : 0;
  solveLegs(pose, "splay", { L: { x: NJ["foot.L"].x, y: ANKLE_Y + lift }, R: { x: NJ["foot.R"].x, y: ANKLE_Y + lift } }, air ? { L: 8, R: -8 } : undefined);
  return pose;
}, {
  channels: {
    blink: [k(0, 0, "step"), k(24 / JUMP_F, 1, "step"), k(27 / JUMP_F, 0, "step"), k(1, 0)],
    mouth: [k(0, 0, "step"), k(JT.take / JUMP_F, 1, "step"), k(JT.land / JUMP_F, 0, "step"), k(1, 0)],
  },
});

function sampleRawArms(m: Motion, u: number): Pose {
  const p = restPose();
  for (const b in m.tracks) p.rot[b] = sampleKeys(m.tracks[b], u);
  return p;
}

const STARTLE: PS = { L: [-52, -164, "out"], R: [52, -164, "out"], hL: 10, hR: 10, sy: 1.045, head: -2 };
export const react: Motion = build(
  "react",
  34,
  false,
  [
    { f: 0, p: RELAXED },
    { f: 2, p: ps(RELAXED, { dy: 3.5, sy: 0.975, aL: [-7, -12], aR: [-7, -12] }), ease: "inOutSine" },
    { f: 6, p: STARTLE, ease: "outCubic", over: 0.12, settleF: 7 },
    { f: 24, p: ps(STARTLE, { head: -1, sy: 1.02 }) },
    { f: 34, p: ps(RELAXED, { L: [-36, -128], R: [36, -128], hL: 10, hR: 10 }), ease: "inOutCubic" },
  ],
  {
    plant: "splay",
    lag: ARM_LAG,
    channels: {
      blink: [[0, 0, "step"], [1, 1, "step"], [3, 0, "step"], [34, 0]],
      mouth: [[0, 0, "step"], [5, 1, "step"], [26, 0, "step"], [34, 0]],
      brow: [[0, 0], [5, 1, "outCubic"], [26, 1], [34, 0.3]],
    },
  },
);

/** Facing change: a small dip and blink that hides the eye shift. */
export const turn: Motion = build(
  "turn",
  14,
  false,
  [
    { f: 0, p: RELAXED },
    { f: 4, p: ps(RELAXED, { dy: 1.5, sy: 0.98 }) },
    { f: 9, p: ps(RELAXED, { sy: 1.01 }), ease: "outCubic" },
    { f: 14, p: RELAXED },
  ],
  { plant: "splay", channels: { blink: [[0, 0, "step"], [3, 1, "step"], [6, 0, "step"], [14, 0]] } },
);
turn.flipAt = 0.3;

/* ------------------------------------------------------------------ */
/* Secondary motion (code-owned, never in the catalog: ids carry a dot) */
/* ------------------------------------------------------------------ */

/** Weight onto one hip and settle back: a standing figure that is alive between its acts. */
export const idleShift: Motion = build(
  "idle.shift",
  40,
  false,
  [
    { f: 0, p: RELAXED },
    { f: 13, p: ps(RELAXED, { aL: [-2, -7], dx: -5.5, sy: 1.012, hips: 4.2, spine: -4.4, head: 4 }), ease: "inOutSine" },
    { f: 27, p: ps(RELAXED, { aL: [-1, -6], dx: -4.8, sy: 1.006, hips: 3.6, spine: -3.6, head: 2.6 }), ease: "inOutSine" },
    { f: 40, p: RELAXED, ease: "inOutSine" },
  ],
  { plant: "splay", lag: { "arm.L.lower": 3, "arm.R.lower": 3, head: 3 } },
);

/** A listener leans and turns the head toward whoever acts (toward +x; mirrored for the other side), then holds. */
export const idleAttend: Motion = build(
  "idle.attend",
  30,
  false,
  [
    { f: 0, p: RELAXED },
    { f: 11, p: ps(RELAXED, { aR: [1, -4], dx: 2.2, hips: -1.4, spine: 3.2, head: 6 }), ease: "outCubic", over: 0.08, settleF: 6 },
    { f: 30, p: ps(RELAXED, { aR: [1, -4], dx: 2, hips: -1.2, spine: 2.8, head: 4.8 }), ease: "inOutSine" },
  ],
  { plant: "splay", lag: { "arm.L.lower": 2, "arm.R.lower": 2, head: 2 }, channels: { blink: [[0, 0, "step"], [5, 1, "step"], [8, 0, "step"], [30, 0]] } },
);

/* ------------------------------------------------------------------ */
/* Press, write, type, put down                                        */
/* ------------------------------------------------------------------ */

const PRESS_READY: PS = { R: [54, -134, "down"], hR: -8, aL: [-2, -8], spine: 1.5, head: 2 };
const PRESS_HIT: PS = { R: [63, -114, "down"], hR: -30, aL: [-2, -8], spine: 3.5, head: 4, dy: 0.8 };
/** Reach forward and down, press with a snap, hold a beat, return (lead hand R). */
export const press: Motion = build(
  "press",
  34,
  false,
  [
    { f: 0, p: RELAXED },
    { f: 9, p: PRESS_READY, antic: 0.12, anticF: 3 },
    { f: 12, p: PRESS_HIT, ease: "inQuad" },
    { f: 14, p: ps(PRESS_HIT, { R: [62, -117, "down"], hR: -24 }), ease: "outQuad" },
    { f: 22, p: ps(PRESS_HIT, { R: [62, -116, "down"], head: 3 }) },
    { f: 34, p: RELAXED, ease: "inOutCubic" },
  ],
  { plant: "splay", lag: { "hand.R": 1, head: 2 }, channels: { brow: [[0, 0], [10, 0.5], [24, 0.5], [34, 0]], blink: [[0, 0, "step"], [12, 1, "step"], [14, 0, "step"], [34, 0]] } },
);

/** Writing hand (R) makes quick small strokes in front of the chest; the other hand steadies a pad. */
const WRITE: PS = { R: [1, -120, "out"], hR: -22, L: [-9, -131, "out"], hL: -12, head: 5, spine: 1.2 };
export const write: Motion = build(
  "write",
  24,
  true,
  [
    { f: 0, p: WRITE },
    // A scribble big enough to read at film scale: the hand zigzags across the page.
    { f: 3, p: ps(WRITE, { R: [14, -123, "out"] }) },
    { f: 6, p: ps(WRITE, { R: [2, -126, "out"] }) },
    { f: 9, p: ps(WRITE, { R: [15, -128, "out"] }) },
    { f: 12, p: ps(WRITE, { R: [3, -121, "out"], head: 5 }) },
    { f: 15, p: ps(WRITE, { R: [14, -124, "out"] }) },
    { f: 18, p: ps(WRITE, { R: [2, -128, "out"] }) },
    { f: 21, p: ps(WRITE, { R: [13, -122, "out"] }) },
    { f: 24, p: WRITE },
  ],
  // Eyes down on the work.
  { plant: "splay", lag: { "hand.R": 1 }, channels: { nod: [[0, 1], [24, 1]] } },
);

/** Both hands tap at waist height, alternating. Elbows hang at the sides (arms near full reach). */
const TYPE: PS = { L: [-14, -84, "out"], R: [14, -84, "out"], hL: -30, hR: -30, head: 3, spine: 1.5 };
export const type: Motion = build(
  "type",
  12,
  true,
  [
    { f: 0, p: TYPE },
    { f: 3, p: ps(TYPE, { L: [-14, -82, "out"], R: [15, -86, "out"] }) },
    { f: 6, p: ps(TYPE, { L: [-13, -85, "out"], R: [14, -83, "out"] }) },
    { f: 9, p: ps(TYPE, { L: [-15, -86, "out"], R: [14, -82, "out"] }) },
    { f: 12, p: TYPE },
  ],
  { plant: "splay", channels: { nod: [[0, 0.6], [12, 0.6]] } },
);

/** Crouch, set what is held on the floor in front, let go, stand (pairs with lift). */
export const putdown: Motion = build(
  "putdown",
  46,
  false,
  [
    { f: 0, p: ps(HOLD_CHEST, {}) },
    { f: 14, p: { L: [-22, -60, "out"], R: [22, -60, "out"], dy: 25, spine: 0, head: 1, hL: -6, hR: -6 }, ease: "inOutCubic", antic: 0.05, anticF: 3 },
    { f: 20, p: { L: [-22, -56, "out"], R: [22, -56, "out"], dy: 26.5, hL: -4, hR: -4 } },
    { f: 25, p: { L: [-26, -66, "out"], R: [26, -66, "out"], dy: 24, hL: 10, hR: 10 }, ease: "outQuad" },
    { f: 38, p: ps(RELAXED, { dy: 0 }), ease: "inOutCubic", over: 0.05, settleF: 5 },
    { f: 46, p: RELAXED },
  ],
  { plant: "splay", lag: { "arm.L.lower": 2, "arm.R.lower": 2, "hand.L": 2, "hand.R": 2, head: 2 }, channels: { blink: [[0, 0, "step"], [20, 1, "step"], [23, 0, "step"], [46, 0]] } },
);
/** Put-down of something carried overhead: a quick lowering to the chest (the mirror of lift's heave), then
 *  the same crouch and release as putdown. A flat front-view arm cannot fold past the shoulder line, so the
 *  arms swing down briefly rather than crossing. */
export const putdownHigh: Motion = build(
  "putdown.high",
  46,
  false,
  [
    { f: 0, p: HOLD_UP },
    { f: 2, p: ps(HOLD_UP, { head: 1, dy: 1 }) },
    // Down in front, hands close (not a wide swing): just over the head, then past the face to the chest.
    { f: 4, p: { L: [-30, -206], R: [30, -206], hL: 12, hR: 12, head: 1, dy: 2 }, ease: "inOutSine" },
    { f: 15, p: ps(HOLD_CHEST, { dy: 4, head: 1 }), ease: "inOutSine" },
    { f: 20, p: { L: [-22, -60, "out"], R: [22, -60, "out"], dy: 25, spine: 0, head: 1, hL: -6, hR: -6 }, ease: "inOutCubic" },
    { f: 23, p: { L: [-22, -56, "out"], R: [22, -56, "out"], dy: 26.5, hL: -4, hR: -4 } },
    { f: 28, p: { L: [-26, -66, "out"], R: [26, -66, "out"], dy: 24, hL: 10, hR: 10 }, ease: "outQuad" },
    { f: 40, p: ps(RELAXED, { dy: 0 }), ease: "inOutCubic", over: 0.05, settleF: 5 },
    { f: 46, p: RELAXED },
  ],
  { plant: "splay", lag: { head: 2 }, channels: { blink: [[0, 0, "step"], [22, 1, "step"], [25, 0, "step"], [46, 0]] } },
);
/** Normalised time in a put-down at which the hands let go. */
export const PUT_RELEASE = 21 / 46;
/** The same for a put-down from overhead (it spends two more frames bringing the load down in front). */
export const PUT_RELEASE_HIGH = 23 / 46;

/** Gestures made with one (lead) hand: they switch to the free hand when the lead hand holds something. */
export const ONE_HAND = new Set(["wave", "point", "present", "talk", "press", "write"]);
/** Gestures that take both arms up: a one-hand hold rides up in the hand instead of pinning the arm. */
export const ARMS_UP = new Set(["cheer", "jump", "react"]);

/* ------------------------------------------------------------------ */

export const bipedMotions: Record<string, Motion> = {
  idle,
  walk,
  wave,
  point,
  talk,
  nod,
  shrug,
  clap,
  cheer,
  jump,
  react,
  think,
  lift,
  carry,
  give,
  take,
  present,
  press,
  write,
  type,
  putdown,
  "putdown.high": putdownHigh,
  turn,
  hold,
  "hold.up": holdUp,
  "hold.chest": holdChest,
  "lift.chest": liftChest,
  "hold.low": holdLow,
  "lift.low": liftLow,
  "idle.shift": idleShift,
  "idle.attend": idleAttend,
};
for (const w of WALKS) bipedMotions[w.id] = w;
export const MOTION_IDS = Object.keys(bipedMotions).filter((id) => !id.includes("."));
