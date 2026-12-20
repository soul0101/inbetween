import { ease } from "./easing";
import type { BoneId, Keyframe, Motion, MotionParams, Pose, RootChannel, RootTransform, SkeletonTemplate } from "./types";
import { getTemplate } from "./types";

export const REST_ROOT: RootTransform = { dx: 0, dy: 0, sx: 1, sy: 1 };

export function restPose(): Pose {
  return { rot: {}, root: { ...REST_ROOT }, channels: {} };
}

const lerp = (a: number, b: number, w: number) => a + (b - a) * w;

/* ------------------------------------------------------------------ */
/* Track sampling                                                      */
/* ------------------------------------------------------------------ */

/** Normalised motion time (0..1) for a local time in seconds. */
export function motionPhase(motion: Motion, seconds: number, speed = 1): number {
  const u = (seconds * speed) / motion.duration;
  if (motion.loop) return u - Math.floor(u);
  return u <= 0 ? 0 : u >= 1 ? 1 : u;
}

/** Sample keyframes at normalised time u (keys sorted by t). */
export function sampleKeys(keys: Keyframe[], u: number, spline = false, loop = false): number {
  const n = keys.length;
  if (n === 0) return 0;
  if (n === 1 || u <= keys[0].t) return keys[0].value;
  if (u >= keys[n - 1].t) return keys[n - 1].value;
  // Binary search for the segment [i, i+1] containing u (baked motions have many keys).
  let lo = 0;
  let hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (keys[mid].t <= u) lo = mid;
    else hi = mid - 1;
  }
  const i = lo;
  const k0 = keys[i];
  const k1 = keys[i + 1];
  const h = k1.t - k0.t;
  if (h <= 0) return k1.value;
  const s = (u - k0.t) / h;
  if (!spline) return lerp(k0.value, k1.value, ease(k0.ease, s));

  // Cubic Hermite with Catmull-Rom style tangents (non-uniform spacing).
  const prev = (j: number): { t: number; v: number } => {
    if (j >= 0) return { t: keys[j].t, v: keys[j].value };
    if (loop) return { t: keys[n - 2].t - 1, v: keys[n - 2].value };
    return { t: keys[0].t - (keys[1].t - keys[0].t), v: keys[0].value - (keys[1].value - keys[0].value) };
  };
  const next = (j: number): { t: number; v: number } => {
    if (j < n) return { t: keys[j].t, v: keys[j].value };
    if (loop) return { t: keys[1].t + 1, v: keys[1].value };
    const a = keys[n - 2];
    const b = keys[n - 1];
    return { t: b.t + (b.t - a.t), v: b.value + (b.value - a.value) };
  };
  const p = prev(i - 1);
  const q = next(i + 2);
  const m0 = ((k1.value - p.v) / (k1.t - p.t)) * h;
  const m1 = ((q.v - k0.value) / (q.t - k0.t)) * h;
  const s2 = s * s;
  const s3 = s2 * s;
  return (
    (2 * s3 - 3 * s2 + 1) * k0.value + (s3 - 2 * s2 + s) * m0 + (-2 * s3 + 3 * s2) * k1.value + (s3 - s2) * m1
  );
}

/** Sample a motion at normalised time u with amplitude, without follow-through. */
export function sampleRaw(motion: Motion, u: number, amplitude = 1): Pose {
  const pose = restPose();
  for (const bone in motion.tracks) {
    pose.rot[bone] = sampleKeys(motion.tracks[bone], u, motion.spline, motion.loop) * amplitude;
  }
  if (motion.root) {
    for (const ch of Object.keys(motion.root) as RootChannel[]) {
      const keys = motion.root[ch];
      if (!keys) continue;
      const v = sampleKeys(keys, u, motion.spline, motion.loop);
      pose.root[ch] = ch === "sx" || ch === "sy" ? 1 + (v - 1) * amplitude : v * amplitude;
    }
  }
  if (motion.channels) {
    for (const ch in motion.channels) pose.channels[ch] = sampleKeys(motion.channels[ch], u, false, motion.loop);
  }
  return pose;
}

/* ------------------------------------------------------------------ */
/* Follow-through                                                      */
/* ------------------------------------------------------------------ */

/**
 * Adds deterministic follow-through to appendage bones. An appendage's world angle
 * is made to trail its parent's world angle from `lag` seconds earlier:
 *   extra(b, t) = gain · (W_parent(t − lag) − W_parent(t))
 * where W is the sum of local rotations up the chain (including earlier extras).
 * No state, no simulation: only re-sampling the motion at earlier times.
 */
export function withFollowThrough(
  motion: Motion,
  seconds: number,
  params: MotionParams,
  template: SkeletonTemplate,
  base: Pose,
): Pose {
  const appendages = template.bones.filter((b) => b.appendage && b.follow);
  if (appendages.length === 0) return base;
  const speed = params.speed ?? 1;
  const amp = params.amplitude ?? 1;
  const parentOf = new Map(template.bones.map((b) => [b.id, b.parent]));
  const followOf = new Map(appendages.map((b) => [b.id, b.follow!]));
  const rawCache = new Map<number, Pose>();
  const raw = (s: number) => {
    let p = rawCache.get(s);
    if (!p) {
      p = s === seconds ? base : sampleRaw(motion, motionPhase(motion, s, speed), amp);
      rawCache.set(s, p);
    }
    return p;
  };
  const worldCache = new Map<string, number>();
  // World rotation of a bone (sum of local rotations from root), including appendage extras.
  const world = (bone: BoneId | null | undefined, s: number): number => {
    if (!bone) return 0;
    const key = `${bone}@${s}`;
    const hit = worldCache.get(key);
    if (hit !== undefined) return hit;
    const local = (raw(s).rot[bone] ?? 0) + (followOf.has(bone) ? extra(bone, s) : 0);
    const w = local + world(parentOf.get(bone), s);
    worldCache.set(key, w);
    return w;
  };
  const extra = (bone: BoneId, s: number): number => {
    const f = followOf.get(bone)!;
    const parent = parentOf.get(bone);
    let earlier = s - f.lag;
    if (!motion.loop && earlier < 0) earlier = 0;
    return f.gain * (world(parent, earlier) - world(parent, s));
  };
  const out: Pose = { rot: { ...base.rot }, root: base.root, channels: base.channels };
  for (const b of appendages) out.rot[b.id] = (base.rot[b.id] ?? 0) + extra(b.id, seconds);
  return out;
}

/* ------------------------------------------------------------------ */
/* Public sampling                                                     */
/* ------------------------------------------------------------------ */

/**
 * Pose of a motion at local time `seconds` (looping or clamped), with speed,
 * amplitude and follow-through applied. Pure: same inputs, same output.
 */
export function sampleMotion(motion: Motion, seconds: number, params: MotionParams = {}): Pose {
  const speed = params.speed ?? 1;
  const amp = params.amplitude ?? 1;
  // Clamped motions freeze (including follow-through) outside their time range.
  if (!motion.loop) seconds = Math.min(Math.max(seconds, 0), motion.duration / speed);
  const base = sampleRaw(motion, motionPhase(motion, seconds, speed), amp);
  return withFollowThrough(motion, seconds, params, getTemplate(motion.template), base);
}

/**
 * Linear blend of two poses: w = 0 gives a, w = 1 gives b. An optional mask limits which
 * bones blend; with a mask the root is kept from `a` unless `blendRoot` is true.
 */
export function blendPoses(
  a: Pose,
  b: Pose,
  w: number,
  mask?: (bone: BoneId) => boolean,
  blendRoot = !mask,
): Pose {
  if (w <= 0) return a;
  if (w >= 1 && !mask) return b;
  const rot: Record<BoneId, number> = { ...a.rot };
  const bones = new Set([...Object.keys(a.rot), ...Object.keys(b.rot)]);
  for (const bone of bones) {
    if (mask && !mask(bone)) continue;
    rot[bone] = lerp(a.rot[bone] ?? 0, b.rot[bone] ?? 0, w);
  }
  const channels: Record<string, number> = { ...a.channels };
  for (const ch of new Set([...Object.keys(a.channels), ...Object.keys(b.channels)])) {
    channels[ch] = lerp(a.channels[ch] ?? 0, b.channels[ch] ?? 0, w);
  }
  const root = !blendRoot
    ? a.root
    : {
        dx: lerp(a.root.dx, b.root.dx, w),
        dy: lerp(a.root.dy, b.root.dy, w),
        sx: lerp(a.root.sx, b.root.sx, w),
        sy: lerp(a.root.sy, b.root.sy, w),
      };
  return { rot, root, channels };
}

/**
 * Cross-fade from motion `from` to motion `to`, which starts at `start` seconds and
 * fades in over `fade` seconds. Both motions are sampled on their own local clocks.
 */
export function crossFade(
  from: Motion,
  to: Motion,
  seconds: number,
  start: number,
  fade: number,
  fromParams: MotionParams = {},
  toParams: MotionParams = {},
): Pose {
  const a = sampleMotion(from, seconds, fromParams);
  if (seconds <= start) return a;
  const b = sampleMotion(to, seconds - start, toParams);
  const u = fade <= 0 ? 1 : Math.min(1, (seconds - start) / fade);
  return blendPoses(a, b, ease("inOutSine", u));
}

/* ------------------------------------------------------------------ */
/* Authoring helpers                                                   */
/* ------------------------------------------------------------------ */

/** Keyframe shorthand: k(t, value, ease). */
export const k = (t: number, value: number, e?: Keyframe["ease"]): Keyframe => ({ t, value, ease: e });

/**
 * Bake a pose function into a spline motion by sampling `samples` evenly spaced keys.
 * Used for motions generated from foot paths with IK at authoring time.
 */
export function bake(
  id: string,
  template: string,
  duration: number,
  loop: boolean,
  samples: number,
  fn: (u: number) => Pose,
  extra: Partial<Motion> = {},
): Motion {
  const tracks: Record<BoneId, Keyframe[]> = {};
  const root: Partial<Record<RootChannel, Keyframe[]>> = {};
  const channels: Record<string, Keyframe[]> = {};
  const r4 = (v: number) => Math.round(v * 10000) / 10000;
  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    const p = fn(loop && i === samples ? 0 : u);
    for (const bone in p.rot) (tracks[bone] ??= []).push({ t: u, value: r4(p.rot[bone]) });
    for (const ch of Object.keys(p.root) as RootChannel[]) (root[ch] ??= []).push({ t: u, value: r4(p.root[ch]) });
    for (const ch in p.channels) (channels[ch] ??= []).push({ t: u, value: r4(p.channels[ch]) });
  }
  return { id, template, duration, loop, tracks, root, channels, spline: true, ...extra };
}
