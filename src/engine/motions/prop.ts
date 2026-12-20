/**
 * Prop motions (template "prop"): they move a drawing through its root transform.
 * Units are the prop's own units; rotation is on the "root" track; opacity is a channel.
 * The origin is the grip point or the bottom centre, so squash keeps the base on the floor.
 */
import type { EaseName, Keyframe, Motion } from "../types";

type K = [number, number, EaseName?];
const FR = 24;

function m(id: string, frames: number, loop: boolean, ch: { dx?: K[]; dy?: K[]; sx?: K[]; sy?: K[]; rot?: K[]; opacity?: K[]; extra?: Record<string, K[]> }): Motion {
  const conv = (ks: K[]): Keyframe[] => ks.map(([f, value, ease]) => ({ t: f / frames, value, ease: ease ?? "inOutSine" }));
  const root: Motion["root"] = {};
  for (const c of ["dx", "dy", "sx", "sy"] as const) if (ch[c]) root[c] = conv(ch[c]!);
  return {
    id,
    template: "prop",
    duration: frames / FR,
    loop,
    tracks: ch.rot ? { root: conv(ch.rot) } : {},
    root,
    channels: {
      ...(ch.opacity ? { opacity: conv(ch.opacity) } : {}),
      ...Object.fromEntries(Object.entries(ch.extra ?? {}).map(([k, v]) => [k, conv(v)])),
    },
  };
}

const s = (ks: K[]) => ({ sx: ks, sy: ks });

export const propMotions: Record<string, Motion> = {
  pop: m("pop", 15, false, {
    ...s([[0, 0, "outCubic"], [7, 1.12, "inOutSine"], [11, 0.96, "inOutSine"], [15, 1]]),
    opacity: [[0, 0, "outQuad"], [3, 1], [15, 1]],
  }),
  drop: m("drop", 22, false, {
    dy: [[0, -280, "inQuad"], [9, 0, "outQuad"], [14, -16, "inQuad"], [18, 0], [22, 0]],
    sy: [[0, 1.06], [8, 1.08, "outQuad"], [10, 0.8, "inOutSine"], [14, 1.04, "inOutSine"], [18, 0.96], [22, 1]],
    sx: [[0, 0.95], [8, 0.94, "outQuad"], [10, 1.15, "inOutSine"], [14, 0.97, "inOutSine"], [18, 1.03], [22, 1]],
    opacity: [[0, 0, "outQuad"], [2, 1], [22, 1]],
  }),
  slide: m("slide", 18, false, {
    dx: [[0, -240, "outCubic"], [11, 12, "inOutSine"], [18, 0]],
    rot: [[0, -7, "outCubic"], [11, 3, "inOutSine"], [18, 0]],
    opacity: [[0, 0, "outQuad"], [4, 1], [18, 1]],
  }),
  float: m("float", 72, true, {
    dy: [[0, 0], [36, -9], [72, 0]],
    rot: [[0, -1.5], [36, 1.5], [72, -1.5]],
  }),
  pulse: m("pulse", 30, true, {
    ...s([[0, 1, "outCubic"], [6, 1.07, "inOutSine"], [16, 1], [30, 1]]),
  }),
  shake: m("shake", 20, false, {
    rot: [[0, 0], [3, 9], [6, -8], [9, 6], [12, -4], [15, 2], [20, 0]],
    dx: [[0, 0], [3, 3], [6, -3], [9, 2], [12, -1], [20, 0]],
  }),
  spin: m("spin", 26, false, {
    rot: [[0, 0, "inOutSine"], [5, -18, "outCubic"], [18, 378, "inOutSine"], [26, 360]],
    ...s([[0, 1], [5, 0.96], [12, 1.04], [26, 1]]),
  }),
  /**
   * Breaks down: a short rattle, a slump (a tilt of about 6 degrees that settles with a bounce and
   * stays), then three soft smoke puffs rising from the top (channels puff1..3, 0 to 1 over each
   * puff's life; drawn by the stage). 38 frames; the stage keeps the slump after the clip.
   */
  break: m("break", 38, false, {
    rot: [[0, 0], [2, 3], [4, -3], [6, 3], [8, -2], [10, 0, "inQuad"], [14, 8, "outQuad"], [17, 5], [20, 6.6], [23, 6], [38, 6]],
    dx: [[0, 0], [2, 2], [4, -2], [6, 2], [8, -1], [10, 0], [38, 0]],
    sy: [[0, 1], [10, 1, "inQuad"], [14, 0.96, "outQuad"], [18, 1.01], [22, 0.99], [38, 0.99]],
    sx: [[0, 1], [10, 1, "inQuad"], [14, 1.03, "outQuad"], [18, 0.995], [22, 1.005], [38, 1.005]],
    extra: {
      puff1: [[0, 0], [14, 0, "outQuad"], [36, 1], [38, 1]],
      puff2: [[0, 0], [19, 0, "outQuad"], [38, 1]],
      puff3: [[0, 0], [23, 0, "outQuad"], [38, 1]],
    },
  }),
  /** Exit: anticipation then shrink away (ease-in). */
  "pop.out": m("pop.out", 10, false, {
    ...s([[0, 1, "outQuad"], [3, 1.08, "inCubic"], [10, 0]]),
    opacity: [[0, 1], [7, 1, "inQuad"], [10, 0]],
  }),
};
