/**
 * Authoring helpers for front-view motions.
 *
 * Motions are authored facing screen-right ("R" is the lead hand) on the default house build,
 * in frames at 24 fps, as key poses. Key poses name hand targets (solved with two-bone IK into
 * joint angles, so interpolation moves the hands on arcs), torso angles, root squash/offset
 * and face channels. The builder adds the craft: anticipation keys (reverse travel before a
 * move), overshoot-and-settle keys, per-bone follow-through lag, and planted feet (legs are
 * solved with IK at bake time so the body can dip and bob while the feet stay on the floor).
 */
import { solveTwoBone } from "../fk";
import { NOMINAL_GEOMETRY } from "../kit/house";
import { bake, restPose, sampleRaw } from "../motion";
import type { BoneId, EaseName, Keyframe, Motion, Pose, RootChannel, Vec2 } from "../types";

export const FPS = 24;
export const F = 1 / FPS;
export type Side = "L" | "R";
export const SIDES: Side[] = ["L", "R"];

const NJ = NOMINAL_GEOMETRY.joints;
const DEG = Math.PI / 180;
const angleOf = (v: Vec2) => Math.atan2(v.y, v.x) / DEG;
const dist = (a: Vec2, b: Vec2) => Math.hypot(b.x - a.x, b.y - a.y);

/* ------------------------------------------------------------------ */
/* Arms                                                                */
/* ------------------------------------------------------------------ */

export type Elbow = "out" | "in" | "up" | "down";
/** Wrist target in character space (facing-right frame), with the elbow pointing out or in. */
export type ArmTarget = [number, number, Elbow?];

const armCache = new Map<string, { upper: number; lower: number }>();

/** Joint angles that put a wrist at a target on the nominal build. */
export function armAngles(side: Side, target: Vec2, elbow: Elbow = "out"): { upper: number; lower: number } {
  const key = `${side}${target.x},${target.y}${elbow}`;
  const hit = armCache.get(key);
  if (hit) return hit;
  const A = NJ[`arm.${side}.upper`];
  const B = NJ[`arm.${side}.lower`];
  const E = NJ[`hand.${side}`];
  const l1 = dist(A, B);
  const l2 = dist(B, E);
  const du = angleOf({ x: B.x - A.x, y: B.y - A.y });
  const dl = angleOf({ x: E.x - B.x, y: E.y - B.y });
  let best: { upper: number; lower: number; score: number } | null = null;
  for (const bend of [1, -1] as const) {
    const r = solveTwoBone(A, l1, l2, du, dl, target, bend);
    const a = (du + r.upper) * DEG;
    const ex = A.x + Math.cos(a) * l1;
    const ey = A.y + Math.sin(a) * l1;
    const outward = side === "R" ? ex : -ex;
    const score = elbow === "out" ? outward : elbow === "in" ? -outward : elbow === "down" ? ey : -ey;
    if (!best || score > best.score) best = { upper: r.upper, lower: r.lower, score };
  }
  const out = { upper: best!.upper, lower: best!.lower };
  armCache.set(key, out);
  return out;
}

/** Wrist position at rest. */
export const REST_WRIST: Record<Side, Vec2> = { L: { ...NJ["hand.L"] }, R: { ...NJ["hand.R"] } };

/* ------------------------------------------------------------------ */
/* Key poses                                                           */
/* ------------------------------------------------------------------ */

/** A key pose. Arm offsets (o*) are added in degrees after IK: positive = outward/up. */
export interface PS {
  L?: ArmTarget;
  R?: ArmTarget;
  /** Arm angles instead of a target: [upper, lower] in "out" degrees relative to rest. */
  aL?: [number, number];
  aR?: [number, number];
  oL?: { upper?: number; lower?: number };
  oR?: { upper?: number; lower?: number };
  hL?: number;
  hR?: number;
  hips?: number;
  spine?: number;
  chest?: number;
  neck?: number;
  head?: number;
  dx?: number;
  dy?: number;
  sx?: number;
  sy?: number;
  /** Raw bone rotations, e.g. legs for poses that are not planted. */
  rot?: Record<BoneId, number>;
}

/** "Out" sign: positive rotation raises the L arm outward; negative raises R. */
export const out = (side: Side, v: number) => (side === "L" ? v : -v);

export const RELAXED: PS = { aL: [-3, -6], aR: [-3, -6], hL: -3, hR: -3 };
/** The passive arm hanging, slightly in. */
export const HANG = (side: Side, up = -2, lo = -8): PS => (side === "L" ? { aL: [up, lo], L: undefined } : { aR: [up, lo], R: undefined });

export function psToPose(ps: PS): Pose {
  const pose = restPose();
  for (const s of SIDES) {
    const t = ps[s];
    const ang = s === "L" ? ps.aL : ps.aR;
    if (ang && !t) {
      pose.rot[`arm.${s}.upper`] = out(s, ang[0]);
      pose.rot[`arm.${s}.lower`] = out(s, ang[1]);
    }
    if (t) {
      const a = armAngles(s, { x: t[0], y: t[1] }, t[2] ?? "out");
      pose.rot[`arm.${s}.upper`] = a.upper;
      pose.rot[`arm.${s}.lower`] = a.lower;
    }
    const o = s === "L" ? ps.oL : ps.oR;
    if (o?.upper) pose.rot[`arm.${s}.upper`] = (pose.rot[`arm.${s}.upper`] ?? 0) + out(s, o.upper);
    if (o?.lower) pose.rot[`arm.${s}.lower`] = (pose.rot[`arm.${s}.lower`] ?? 0) + out(s, o.lower);
    const h = s === "L" ? ps.hL : ps.hR;
    if (h !== undefined) pose.rot[`hand.${s}`] = out(s, h);
  }
  for (const b of ["hips", "spine", "chest", "neck", "head"] as const) if (ps[b] !== undefined) pose.rot[b] = ps[b]!;
  if (ps.rot) Object.assign(pose.rot, ps.rot);
  pose.root = { dx: ps.dx ?? 0, dy: ps.dy ?? 0, sx: ps.sx ?? 1, sy: ps.sy ?? 1 };
  return pose;
}

/** Shorthand: merge key poses (later wins). */
export const ps = (...parts: PS[]): PS => {
  const o: PS = {};
  for (const p of parts) {
    // A target and an angle pair for the same arm are exclusive: the later one wins.
    if (p.L || p.aL) {
      delete o.L;
      delete o.aL;
    }
    if (p.R || p.aR) {
      delete o.R;
      delete o.aR;
    }
    Object.assign(o, p);
  }
  for (const k of Object.keys(o) as (keyof PS)[]) if (o[k] === undefined) delete o[k];
  return o;
};

/* ------------------------------------------------------------------ */
/* Planted feet                                                        */
/* ------------------------------------------------------------------ */

const LEG = SIDES.map((s) => {
  const A = NJ[`leg.${s}.upper`];
  const B = NJ[`leg.${s}.lower`];
  const E = NJ[`foot.${s}`];
  return {
    s,
    A,
    E,
    l1: dist(A, B),
    l2: dist(B, E),
    du: angleOf({ x: B.x - A.x, y: B.y - A.y }),
    dl: angleOf({ x: E.x - B.x, y: E.y - B.y }),
  };
});
export const ANKLE_Y = NJ["foot.L"].y;

/**
 * Solve both legs so each ankle reaches `ankle[side]` (default: its rest spot on the floor)
 * given the pose's root and hips rotation, and set the foot angle (world) to `footAngle`.
 * knees: "splay" bends knees outward (front crouch); "forward" bends toward +x (walking right).
 */
export function solveLegs(
  pose: Pose,
  knees: "splay" | "forward",
  ankle?: Partial<Record<Side, Vec2>>,
  footAngle?: Partial<Record<Side, number>>,
) {
  const { dx, dy, sx, sy } = pose.root;
  const hips = (pose.rot.hips ?? 0) + (pose.rot.root ?? 0);
  const pivot = NJ.hips;
  const c = Math.cos(-hips * DEG);
  const s0 = Math.sin(-hips * DEG);
  for (const L of LEG) {
    const target = ankle?.[L.s] ?? L.E;
    // Into root space, then undo the hips rotation about its pivot.
    const rx = (target.x - dx) / sx - pivot.x;
    const ry = (target.y - dy) / sy - pivot.y;
    const local = { x: pivot.x + rx * c - ry * s0, y: pivot.y + rx * s0 + ry * c };
    let best: { upper: number; lower: number; score: number } | null = null;
    for (const bend of [1, -1] as const) {
      const r = solveTwoBone(L.A, L.l1, L.l2, L.du, L.dl, local, bend);
      const kx = L.A.x + Math.cos((L.du + r.upper) * DEG) * L.l1;
      const straight = local.x - L.A.x;
      const side = kx - (L.A.x + straight * 0.5);
      const score = knees === "forward" ? side : L.s === "L" ? -side : side;
      if (!best || score > best.score) best = { upper: r.upper, lower: r.lower, score };
    }
    pose.rot[`leg.${L.s}.upper`] = best!.upper;
    pose.rot[`leg.${L.s}.lower`] = best!.lower;
    pose.rot[`foot.${L.s}`] = (footAngle?.[L.s] ?? 0) - hips - best!.upper - best!.lower;
  }
}

/* ------------------------------------------------------------------ */
/* Builder                                                             */
/* ------------------------------------------------------------------ */

export interface Key {
  /** Frame (24 fps). */
  f: number;
  p: PS;
  /** Ease of the move ARRIVING at this key. Default inOutSine. */
  ease?: EaseName;
  /** Anticipation: reverse travel as a fraction of the move, placed `anticF` frames into it. */
  antic?: number;
  anticF?: number;
  /** Overshoot as a fraction of the move; the pose settles `settleF` frames later. */
  over?: number;
  settleF?: number;
}

export interface BuildOpts {
  /** Follow-through lag in frames per bone (applied to interior keys). */
  lag?: Record<BoneId, number>;
  /** Solve the legs so the feet stay planted. */
  plant?: "splay" | "forward" | null;
  /** Channel keys in frames: [frame, value, ease?]. */
  channels?: Record<string, [number, number, EaseName?][]>;
  /** Extra per-sample adjustment after the legs are solved (bake only). */
  post?: (pose: Pose, seconds: number) => void;
  /** Samples per second when baking. */
  rate?: number;
}

/** Hinge joints never wrap: they swing back through zero, as an elbow or knee would. */
const HINGE = /\.lower$|^hand\.|^foot\./;

type Rec = { rot: Record<BoneId, number>; root: Record<RootChannel, number> };
const ROOT_CH: RootChannel[] = ["dx", "dy", "sx", "sy"];

function rec(ps: PS): Rec {
  const p = psToPose(ps);
  return { rot: p.rot, root: { ...p.root } };
}

/** Lead-in toward a move start keeps ease and adds a reversed fraction of the travel. */
function blendRec(a: Rec, b: Rec, w: number): Rec {
  const rot: Record<BoneId, number> = {};
  for (const k of new Set([...Object.keys(a.rot), ...Object.keys(b.rot)])) rot[k] = (a.rot[k] ?? 0) + ((b.rot[k] ?? 0) - (a.rot[k] ?? 0)) * w;
  const root = {} as Record<RootChannel, number>;
  for (const c of ROOT_CH) root[c] = a.root[c] + (b.root[c] - a.root[c]) * w;
  return { rot, root };
}

/** Build a motion from key poses. Keys must be in frame order. */
export function build(id: string, frames: number, loop: boolean, keys: Key[], o: BuildOpts = {}): Motion {
  const duration = frames * F;
  // 1. Expand anticipation and overshoot into explicit keys.
  type X = { f: number; r: Rec; ease: EaseName };
  const xs: X[] = [];
  let prev: Rec | null = null;
  for (const k of keys) {
    const r = rec(k.p);
    // Keep each bone within 180 degrees of the previous key so moves take the short way.
    if (prev) {
      for (const b of Object.keys(r.rot)) {
        if (HINGE.test(b)) continue;
        const pv = prev.rot[b] ?? 0;
        while (r.rot[b] - pv > 180) r.rot[b] -= 360;
        while (r.rot[b] - pv < -180) r.rot[b] += 360;
      }
    }
    const arrive: EaseName = k.ease ?? "inOutSine";
    if (prev && k.antic) {
      const last = xs[xs.length - 1];
      const af = Math.min(k.f - 1, last.f + (k.anticF ?? 4));
      xs.push({ f: af, r: blendRec(prev, r, -k.antic), ease: "inOutSine" });
    }
    if (prev && k.over) {
      xs.push({ f: k.f, r: blendRec(prev, r, 1 + k.over), ease: k.ease ?? "outCubic" });
      xs.push({ f: k.f + (k.settleF ?? 7), r, ease: "inOutSine" });
    } else xs.push({ f: k.f, r, ease: arrive });
    prev = r;
  }
  // 2. Tracks; the ease stored on a key is the ease of the segment leaving it.
  const bones = new Set<string>();
  for (const x of xs) for (const b of Object.keys(x.r.rot)) bones.add(b);
  const tracks: Record<BoneId, Keyframe[]> = {};
  const lastF = xs[xs.length - 1].f;
  const time = (f: number, lag: number, i: number) => {
    if (i === 0 || (i === xs.length - 1 && (loop || lastF >= frames))) return f / frames;
    return Math.min(1, (f + lag) / frames);
  };
  for (const b of bones) {
    const lag = o.lag?.[b] ?? 0;
    const ks: Keyframe[] = [];
    let last = -Infinity;
    let prevV: number | null = null;
    xs.forEach((x, i) => {
      let v = x.r.rot[b] ?? 0;
      if (HINGE.test(b)) v = Math.max(-158, Math.min(158, v));
      else {
        if (prevV !== null) while (v - prevV > 180) v -= 360;
        if (prevV !== null) while (v - prevV < -180) v += 360;
      }
      prevV = v;
      let t = time(x.f, lag, i);
      if (t <= last) t = last + 1e-4;
      last = t;
      ks.push({ t: Math.min(1, t), value: Math.round(v * 1000) / 1000, ease: xs[i + 1]?.ease ?? "inOutSine" });
    });
    tracks[b] = ks.filter((k, i) => i === 0 || k.t > ks[i - 1].t || i === ks.length - 1);
  }
  const root: Partial<Record<RootChannel, Keyframe[]>> = {};
  for (const c of ROOT_CH) {
    if (xs.every((x) => x.r.root[c] === (c === "sx" || c === "sy" ? 1 : 0))) continue;
    root[c] = xs.map((x, i) => ({ t: x.f / frames, value: x.r.root[c], ease: xs[i + 1]?.ease ?? "inOutSine" }));
  }
  const channels: Record<string, Keyframe[]> = {};
  for (const [ch, ks] of Object.entries(o.channels ?? {})) {
    channels[ch] = ks.map(([f, value, ease]) => ({ t: f / frames, value, ease: ease ?? "inOutSine" }));
  }
  const keyed: Motion = { id, template: "biped", duration, loop, tracks, root, channels };
  if (!o.plant && !o.post) return keyed;
  const plant = o.plant;
  const rate = o.rate ?? 60;
  const baked = bake(id, "biped", duration, loop, Math.max(8, Math.round(duration * rate)), (u) => {
    const p = sampleRaw(keyed, u);
    if (plant) solveLegs(p, plant);
    o.post?.(p, u * duration);
    return p;
  });
  // Channels keep their authored (step) keys rather than resampled ones.
  baked.channels = channels;
  return baked;
}

/** Mirror a pose left-right (for facing left): swaps L/R bones and negates rotations and dx. */
export function mirrorPose(p: Pose): Pose {
  const rot: Record<BoneId, number> = {};
  for (const [b, v] of Object.entries(p.rot)) {
    const m = b.includes(".L.") ? b.replace(".L.", ".R.") : b.includes(".R.") ? b.replace(".R.", ".L.") : b.endsWith(".L") ? b.slice(0, -1) + "R" : b.endsWith(".R") ? b.slice(0, -1) + "L" : b;
    rot[m] = -v;
  }
  // Hand shapes swap sides; head turn and gaze flip.
  let channels = p.channels;
  for (const k of Object.keys(p.channels)) {
    if (k.startsWith("hand.") || k === "turn" || k === "eyeX") {
      channels = {};
      for (const [c, v] of Object.entries(p.channels)) {
        if (c.startsWith("hand.L.")) channels[`hand.R.${c.slice(7)}`] = v;
        else if (c.startsWith("hand.R.")) channels[`hand.L.${c.slice(7)}`] = v;
        else if (c === "turn" || c === "eyeX") channels[c] = -v;
        else channels[c] = v;
      }
      break;
    }
  }
  return { rot, root: { ...p.root, dx: -p.root.dx }, channels };
}
