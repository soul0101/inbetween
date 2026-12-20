/**
 * House-style skeleton geometry: the joint positions of a front-facing adult figure,
 * derived from HOUSE (spec.ts) and a CharacterSpec build. Shared by the character kit
 * and by the motion library (which authors on the default build).
 */
import { HOUSE, type CharacterSpec } from "../spec";
import type { BoneId, Vec2 } from "../types";

export type Build = CharacterSpec["build"];
export const DEFAULT_BUILD: Build = { height: 1, width: 1, head: 1, limb: 1 };

/** Stage units per character unit for house rigs (a 208-unit figure is about half the stage). */
export const KIT_SCALE = 2.6;
/** Same value, under the name the studio uses: stage units per character unit. */
export const STAGE_UNIT_SCALE = KIT_SCALE;
/** Where feet stand on the house set, and where its floor band starts (stage units). */
export const GROUND_Y = 924;
export const FLOOR_Y = 816;

export const clampBuild = (b: Partial<Build> | undefined): Build => {
  const c = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.min(1.2, Math.max(0.85, v)) : 1);
  return { height: c(b?.height), width: c(b?.width), head: c(b?.head), limb: c(b?.limb) };
};

export interface HouseGeometry {
  build: Build;
  joints: Record<BoneId, Vec2>;
  /** Head centre and half-width (the drawing is the unit head scaled by r / 23). */
  head: { cx: number; cy: number; r: number };
  /** Where each thigh is drawn from (the leg pivots are nearer the centre). */
  thigh: { L: Vec2; R: Vec2 };
  /** Hand centres (where a prop is gripped). */
  hand: { L: Vec2; R: Vec2 };
  /** Limb radii at the root of each limb (they taper). */
  arm: number;
  leg: number;
  /** Torso: top y, shoulder half-width, default hem y and hem half-width. */
  torso: { top: number; half: number; hem: number; hemHalf: number; waist: number };
  /** Y of the trouser waist. */
  waistY: number;
  /** Shoulder line y. */
  shoulderY: number;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const J0 = HOUSE.joints;

/** Joint positions of the film-look v5 skeleton, scaled by the build. */
export function houseGeometry(build: Build = DEFAULT_BUILD): HouseGeometry {
  const H = build.height;
  const W = build.width;
  const r = r2(HOUSE.headRadius * build.head);
  const y = (v: number) => r2(v * H);
  const x = (v: number) => r2(v * W);
  const P = (p: readonly [number, number]): Vec2 => ({ x: x(p[0]), y: y(p[1]) });
  // Hand centre: a little past the wrist along the forearm.
  const grip = (el: Vec2, wr: Vec2): Vec2 => {
    const d = Math.hypot(wr.x - el.x, wr.y - el.y) || 1;
    return { x: r2(wr.x + ((wr.x - el.x) / d) * 4.5), y: r2(wr.y + ((wr.y - el.y) / d) * 4.5) };
  };
  const elL = P(J0.elbowL);
  const elR = P(J0.elbowR);
  const wrL = P(J0.handL);
  const wrR = P(J0.handR);
  const J: Record<BoneId, Vec2> = {
    root: { x: 0, y: 0 },
    hips: P(J0.hips),
    spine: P(J0.hips),
    chest: P(J0.chest),
    neck: P(J0.neck),
    head: { x: 0, y: y(-152) },
    "arm.L.upper": P(J0.shoulderL),
    "arm.L.lower": elL,
    "hand.L": wrL,
    "arm.R.upper": P(J0.shoulderR),
    "arm.R.lower": elR,
    "hand.R": wrR,
    // Hip pivots sit near the centre so walking legs scissor from one point (an inverted V)
    // instead of crossing in an X; the thighs are still drawn from their own side.
    "leg.L.upper": { x: x(-2), y: y(-85) },
    "leg.L.lower": P(J0.kneeL),
    "foot.L": P(J0.footL),
    "leg.R.upper": { x: x(2), y: y(-85) },
    "leg.R.lower": P(J0.kneeR),
    "foot.R": P(J0.footR),
  };
  return {
    build,
    joints: J,
    head: { cx: 0, cy: y(J0.head[1]), r },
    hand: { L: grip(elL, wrL), R: grip(elR, wrR) },
    thigh: { L: P(J0.hipL), R: P(J0.hipR) },
    arm: r2(6.9 * build.limb),
    leg: r2(9 * build.limb),
    torso: { top: y(-151), half: x(23), hem: y(-81), hemHalf: x(20), waist: y(-100) },
    waistY: y(-93),
    shoulderY: y(J0.shoulderL[1]),
  };
}

/** Joints of the default build, used to author motions. */
export const NOMINAL_GEOMETRY = houseGeometry();
