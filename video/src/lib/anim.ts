import { Easing, interpolate, spring } from "remotion";

export const FPS = 30;
export const ease = Easing.bezier(0.22, 0.61, 0.36, 1);
export const outExpo = Easing.bezier(0.16, 1, 0.3, 1);
export const inOut = Easing.bezier(0.65, 0, 0.35, 1);
export const inQuart = Easing.bezier(0.5, 0, 0.75, 0);

/** Clamped interpolate of frame between [a,b] to [from,to]. */
export const tw = (frame: number, a: number, b: number, from = 0, to = 1, easing = ease) =>
  interpolate(frame, [a, b], [from, to], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing });

/** Spring starting at `delay` frames. */
export const spr = (frame: number, delay = 0, cfg: { damping?: number; stiffness?: number; mass?: number } = {}) =>
  spring({ frame: frame - delay, fps: FPS, config: { damping: 18, stiffness: 140, mass: 1, ...cfg } });

/** Critically damped spring (no overshoot). */
export const sprSoft = (frame: number, delay = 0, durationInFrames?: number) =>
  spring({ frame: frame - delay, fps: FPS, config: { damping: 200 }, durationInFrames });

export const sec = (s: number) => Math.round(s * FPS);

/** Deterministic pseudo random in [0,1). */
export const rnd = (seed: number) => {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Piecewise keyframe track: [{at (frames), v}] with eased segments. */
export function track(frame: number, keys: { at: number; v: number }[], easing = inOut) {
  if (frame <= keys[0].at) return keys[0].v;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (frame <= b.at) return lerp(a.v, b.v, easing(Math.max(0, Math.min(1, (frame - a.at) / Math.max(1, b.at - a.at)))));
  }
  return keys[keys.length - 1].v;
}

export const money = (v: number, digits?: number) => {
  const d = digits ?? (v < 0.01 ? 4 : v < 1 ? 3 : 2);
  return "$" + v.toFixed(d);
};
export const secs = (ms: number) => (ms / 1000 < 10 ? (ms / 1000).toFixed(1) : Math.round(ms / 1000).toString()) + " s";
