import type { EaseName } from "./types";

/** All easings map u in [0,1] to [0,1]-ish with f(0)=0 and f(1)=1 (back overshoots in between). */
export type EaseFn = (u: number) => number;

const clamp01 = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u);

export const linear: EaseFn = (u) => clamp01(u);

export const inQuad: EaseFn = (u) => (u = clamp01(u)) * u;
export const outQuad: EaseFn = (u) => 1 - (1 - clamp01(u)) ** 2;
export const inOutQuad: EaseFn = (u) => {
  u = clamp01(u);
  return u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
};

export const inCubic: EaseFn = (u) => clamp01(u) ** 3;
export const outCubic: EaseFn = (u) => 1 - (1 - clamp01(u)) ** 3;
export const inOutCubic: EaseFn = (u) => {
  u = clamp01(u);
  return u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
};

export const inQuint: EaseFn = (u) => clamp01(u) ** 5;
export const outQuint: EaseFn = (u) => 1 - (1 - clamp01(u)) ** 5;
export const inOutQuint: EaseFn = (u) => {
  u = clamp01(u);
  return u < 0.5 ? 16 * u ** 5 : 1 - (-2 * u + 2) ** 5 / 2;
};

export const inOutSine: EaseFn = (u) => -(Math.cos(Math.PI * clamp01(u)) - 1) / 2;

const BACK = 1.70158;
export const inBack: EaseFn = (u) => {
  u = clamp01(u);
  return (BACK + 1) * u ** 3 - BACK * u * u;
};
export const outBack: EaseFn = (u) => {
  u = clamp01(u) - 1;
  return 1 + (BACK + 1) * u ** 3 + BACK * u * u;
};
export const inOutBack: EaseFn = (u) => {
  u = clamp01(u);
  const c2 = BACK * 1.525;
  return u < 0.5
    ? ((2 * u) ** 2 * ((c2 + 1) * 2 * u - c2)) / 2
    : ((2 * u - 2) ** 2 * ((c2 + 1) * (u * 2 - 2) + c2) + 2) / 2;
};

/**
 * Critically damped approach: fast start, long soft landing with no overshoot.
 * x(u) = 1 - (1 + k u) e^{-k u}, normalised so x(1) = 1 exactly.
 */
const SETTLE_K = 7;
const SETTLE_END = 1 - (1 + SETTLE_K) * Math.exp(-SETTLE_K);
export const settle: EaseFn = (u) => {
  u = clamp01(u);
  return (1 - (1 + SETTLE_K * u) * Math.exp(-SETTLE_K * u)) / SETTLE_END;
};

/** Holds the start value for the whole segment, then jumps at the next key. */
export const step: EaseFn = (u) => (u >= 1 ? 1 : 0);
export const hold = step;

export const EASINGS: Record<EaseName, EaseFn> = {
  linear,
  inQuad,
  outQuad,
  inOutQuad,
  inCubic,
  outCubic,
  inOutCubic,
  inQuint,
  outQuint,
  inOutQuint,
  inOutSine,
  inBack,
  outBack,
  inOutBack,
  settle,
  step,
  hold,
};

export function ease(name: EaseName | undefined, u: number): number {
  return (EASINGS[name ?? "inOutSine"] ?? inOutSine)(u);
}

/** Smoothstep, handy for fade weights. */
export const smoothstep: EaseFn = (u) => {
  u = clamp01(u);
  return u * u * (3 - 2 * u);
};
