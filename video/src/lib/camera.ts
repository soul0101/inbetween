/**
 * Walkthrough camera (part 03). A calm screen-recording edit:
 *  - a step opens on the whole window (WIDE) and holds;
 *  - each later key in `step.cam` is ONE deliberate move that starts at `at` and lasts `dur` seconds,
 *    eased with inOut (bezier 0.65,0,0.35,1); between moves the camera is perfectly still;
 *  - a move interpolates the focus point and 1/zoom linearly under the same eased progress, which is a
 *    zoom about one fixed screen point: no drift, no overshoot, no direction reversals;
 *  - a push keeps the window's top edge where it is (the chapter title lives in the margin above it) and
 *    grows the window down and sideways; horizontally the window stays inside the frame. So a push only
 *    ever chooses x; its y is implied by the zoom.
 * Pure (no React), so scripts can sample it.
 */
import { inOut, lerp } from "./anim";
import type { CamKey, Step } from "../data/walkthrough";

export const FPS_CAM = 30;
const fr = (s: number) => Math.round(s * FPS_CAM);

/** The floating window: source pixels -> screen (before camera). */
export const DS = 0.91;
export const BAR = 36;
export const WIN = { w: 1440 * DS, h: 900 * DS + BAR };
export const WIN_X = (1920 - WIN.w) / 2;
/** Room above the window for the chapter title; the window's bottom (963) clears the bottom subtitles (971). */
export const WIN_Y = 108;
export const toWin = (x: number, y: number, s: Step): [number, number] => [
  WIN_X + (x / (s.srcW ?? 1440)) * 1440 * DS,
  WIN_Y + BAR + (y / (s.srcH ?? 900)) * 900 * DS,
];

export type Cam = { fx: number; fy: number; z: number };
/** The identity framing: the whole floating window, as laid out. */
export const WIDE_CAM: Cam = { fx: 960, fy: 540, z: 1 };
export const DEFAULT_MOVE = 1.2; // seconds

/** Horizontally: keep the frame inside the window (zoomed in), or the window inside the frame. Vertically: top edge anchored. */
const clampAxis = (v: number, lo: number, hi: number, half: number, z: number) => {
  const a = lo + half / z, b = hi - half / z;
  return Math.max(Math.min(a, b), Math.min(Math.max(a, b), v));
};
export const clampCam = (c: Cam): Cam => ({
  z: c.z,
  fx: clampAxis(c.fx, WIN_X, WIN_X + WIN.w, 960, c.z),
  fy: WIN_Y + (540 - WIN_Y) / c.z,
});

const resolve = (k: CamKey, s: Step): Cam => {
  if (k.z <= 1.0001 && k.x === 720 && k.y === 450) return WIDE_CAM;
  const [fx, fy] = toWin(k.x, k.y, s);
  return clampCam({ fx, fy, z: k.z });
};

const mix = (a: Cam, b: Cam, p: number): Cam => {
  const w = lerp(1 / a.z, 1 / b.z, p);
  return { fx: lerp(a.fx, b.fx, p), fy: lerp(a.fy, b.fy, p), z: 1 / w };
};

/** Camera for step `s` at local frame t. */
export const camAt = (s: Step, t: number): Cam => {
  let cur = resolve(s.cam[0], s);
  for (let i = 1; i < s.cam.length; i++) {
    const k = s.cam[i];
    const a = fr(k.at), b = fr(k.at + (k.dur ?? DEFAULT_MOVE));
    if (t <= a) break;
    const next = resolve(k, s);
    if (t >= b) { cur = next; continue; }
    return mix(cur, next, inOut((t - a) / (b - a)));
  }
  return cur;
};

/** Base (pre-camera) screen point -> final screen point. */
export const apply = (c: Cam, x: number, y: number): [number, number] => [960 + (x - c.fx) * c.z, 540 + (y - c.fy) * c.z];

/** Camera move windows of a step, in seconds: [start, end]. */
export const camMoves = (s: Step) => s.cam.slice(1).map((k) => [k.at, k.at + (k.dur ?? DEFAULT_MOVE)] as const);
