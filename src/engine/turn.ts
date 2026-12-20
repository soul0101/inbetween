/**
 * Three-quarter turns of the front-drawn house rig, as a cutout animator does them: the body yaws
 * toward one side (pose channel `yaw`, -1 screen-left .. 1 screen-right, screen space like `look`).
 * - Joints: both shoulders and hips draw in toward the middle, the far ones more; the head leads.
 * - Drawings: past half a turn the torso, pelvis and skirt swap to narrower drawings and the near
 *   shoe points the way the figure faces (channels `yaw.r` / `yaw.l`, see setYaw).
 * - Draw order: past half a turn the far arm goes behind the torso (unless it reaches across the
 *   body or holds something) and the far leg behind the near one.
 * - The face turns with the body (acting.ts) so features shift toward the near side; never a back
 *   view (the yaw is capped below a profile).
 * Pure functions of the rig and the pose.
 */
import type { BoneId, Rig, Vec2 } from "./types";

export const YAW = {
  /** Highest yaw a pose may carry: a strong three-quarter, never a profile or a back. */
  max: 1,
  /** Far shoulder in toward the middle, as a fraction of the shoulder's x, at full yaw. */
  farShoulder: 0.32,
  /** Near shoulder in toward the middle. */
  nearShoulder: 0.1,
  /** Far and near hip in (rig units at full yaw). */
  farHip: 3.4,
  nearHip: 1.2,
  /** The head leads toward where the figure looks (rig units at full yaw). */
  head: 1.6,
  /** From this yaw the turned drawings and the swapped draw order are used. */
  drawing: 0.5,
  /** A far hand closer to the middle than this fraction of its shoulder's x reaches across: it stays in front. */
  across: 0.3,
  /** Draw-order drop of a far arm sent behind the torso (arm z 50.. goes below the torso's 30). */
  armBehind: 27,
  legBehind: 2,
  /** Torso and hips drawings at a turn: horizontal scale and shift toward the near side (rig units). */
  bodyScale: 0.86,
  bodyShift: 1.4,
  hipScale: 0.9,
  /** Face turn per unit of body yaw (acting.ts). */
  face: 0.72,
} as const;

/**
 * How far a figure turns toward where it faces (0 front-on .. 1 a strong three-quarter) while
 * standing, walking or playing a motion. Acting at someone turns to them; open, showy motions
 * (cheer, jump) play to the camera.
 */
export const TURN_TO = {
  rest: 0.42,
  walk: 0.95,
  lift: 0.3,
  motion: {
    talk: 0.78,
    point: 0.88,
    present: 0.72,
    give: 0.9,
    take: 0.85,
    wave: 0.6,
    nod: 0.7,
    shrug: 0.42,
    think: 0.5,
    press: 0.9,
    write: 0.9,
    type: 0.9,
    putdown: 0.55,
    "putdown.high": 0.4,
    "pick-up": 0.6,
    lift: 0.3,
    react: 0.45,
    clap: 0.38,
    cheer: 0.16,
    jump: 0.12,
    turn: 0.6,
    "idle.attend": 0.72,
    "idle.shift": 0.5,
  } as Record<string, number>,
} as const;

/** Variant channel names of a turned drawing toward each side. */
export const YAW_R = "yaw.r";
export const YAW_L = "yaw.l";

/** Sets the yaw channel and the turned-drawing switches that follow from it. */
export function setYaw(channels: Record<string, number>, yaw: number): Record<string, number> {
  const y = Math.max(-YAW.max, Math.min(YAW.max, Number.isFinite(yaw) ? yaw : 0));
  return { ...channels, yaw: y, [YAW_R]: y >= YAW.drawing ? 1 : 0, [YAW_L]: y <= -YAW.drawing ? 1 : 0 };
}

/** Per-bone offsets (in the parent's space, applied before the bone's own rotation) for a yaw. */
export function yawOffsets(rig: Rig, yaw: number): Partial<Record<BoneId, Vec2>> | null {
  const a = Math.min(1, Math.abs(yaw));
  if (a < 1e-3 || rig.template !== "biped") return null;
  const dir = yaw > 0 ? 1 : -1;
  const far = dir === 1 ? "R" : "L";
  const near = dir === 1 ? "L" : "R";
  const J = rig.joints;
  const out: Partial<Record<BoneId, Vec2>> = {};
  const sx = (b: BoneId) => Math.abs(J[b]?.x ?? 0);
  if (J[`arm.${far}.upper`]) out[`arm.${far}.upper`] = { x: -dir * YAW.farShoulder * sx(`arm.${far}.upper`) * a, y: 0 };
  if (J[`arm.${near}.upper`]) out[`arm.${near}.upper`] = { x: dir * YAW.nearShoulder * sx(`arm.${near}.upper`) * a, y: 0 };
  if (J[`leg.${far}.upper`]) out[`leg.${far}.upper`] = { x: -dir * YAW.farHip * a, y: 0 };
  if (J[`leg.${near}.upper`]) out[`leg.${near}.upper`] = { x: dir * YAW.nearHip * a, y: 0 };
  if (J.head) out.head = { x: dir * YAW.head * a, y: 0 };
  // A ponytail on the side the face turns to swings round behind the head.
  const hx = J["hair.1"]?.x;
  if (hx !== undefined && J.head) out["hair.1"] = { x: -dir * Math.abs(hx - J.head.x) * (Math.sign(hx - J.head.x) === dir ? 1.5 : 0.3) * a, y: 0 };
  return out;
}

/** The turn a set of bone transforms was posed with (fk.ts records it for the draw order). */
export interface TurnInfo {
  yaw: number;
  channels: Record<string, number>;
}

/**
 * Draw order of a part at a turn: the far arm behind the torso and the far leg behind the near one,
 * past half a turn. `farHandX` is the far hand's x in character space (it reaches across the body
 * when near the middle, and then stays in front).
 */
export function turnedZ(part: { bone: BoneId; z: number }, info: TurnInfo, rig: Rig, farHandX: number | undefined): number {
  if (Math.abs(info.yaw) < YAW.drawing) return part.z;
  const dir = info.yaw > 0 ? 1 : -1;
  const far = dir === 1 ? "R" : "L";
  const b = part.bone;
  if (b.startsWith(`leg.${far}.`) || b === `foot.${far}`) return part.z - YAW.legBehind;
  if (b.startsWith(`arm.${far}.`) || b === `hand.${far}`) {
    const sh = Math.abs(rig.joints[`arm.${far}.upper`]?.x ?? 19);
    const across = farHandX !== undefined && dir * farHandX < YAW.across * sh;
    const holding = (info.channels[`stow.hand.${far}`] ?? 0) >= 0.5 || (info.channels[`hand.${far}.fist`] ?? 0) >= 0.5;
    if (!across && !holding) return part.z - YAW.armBehind;
  }
  return part.z;
}

/** Wraps a front drawing as its turned version toward `dir` (narrower, shifted to the near side). */
export function turnedDrawing(svg: string, dir: 1 | -1, scale: number = YAW.bodyScale, shift: number = YAW.bodyShift): string {
  const r = (v: number) => Math.round(v * 1000) / 1000;
  // The near side is away from where the figure turns (screen-left for a turn to the right).
  return `<g transform="translate(${r(-dir * shift)},0) scale(${r(scale)},1)">${svg}</g>`;
}
