import type { BoneId, Pose, Rig, RigPart, SkeletonTemplate, Vec2 } from "./types";
import { getTemplate } from "./types";
import { turnedZ, yawOffsets, type TurnInfo } from "./turn";

/**
 * 2D affine matrix in SVG order [a, b, c, d, e, f]:
 *   x' = a x + c y + e
 *   y' = b x + d y + f
 */
export type Mat = [number, number, number, number, number, number];

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];
const DEG = Math.PI / 180;

export function multiply(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function translate(x: number, y: number): Mat {
  return [1, 0, 0, 1, x, y];
}

export function scale(sx: number, sy: number): Mat {
  return [sx, 0, 0, sy, 0, 0];
}

export function rotate(deg: number): Mat {
  const r = deg * DEG;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [c, s, -s, c, 0, 0];
}

/** Rotation by deg about pivot p. */
export function rotateAbout(deg: number, p: Vec2): Mat {
  if (deg === 0) return IDENTITY;
  return multiply(translate(p.x, p.y), multiply(rotate(deg), translate(-p.x, -p.y)));
}

export function apply(m: Mat, p: Vec2): Vec2 {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

export function invert(m: Mat): Mat {
  const det = m[0] * m[3] - m[1] * m[2];
  if (Math.abs(det) < 1e-12) throw new Error("Singular matrix");
  const id = 1 / det;
  return [
    m[3] * id,
    -m[1] * id,
    -m[2] * id,
    m[0] * id,
    (m[2] * m[5] - m[3] * m[4]) * id,
    (m[1] * m[4] - m[0] * m[5]) * id,
  ];
}

export function matToSvg(m: Mat): string {
  const r = (v: number) => Math.round(v * 10000) / 10000;
  return `matrix(${r(m[0])} ${r(m[1])} ${r(m[2])} ${r(m[3])} ${r(m[4])} ${r(m[5])})`;
}

export function normDeg(a: number): number {
  let r = ((a + 180) % 360 + 360) % 360 - 180;
  if (r === -180) r = 180;
  return r;
}

/* ------------------------------------------------------------------ */
/* Forward kinematics                                                  */
/* ------------------------------------------------------------------ */

export type BoneTransforms = Record<BoneId, Mat>;

/** Bones of the template that this rig actually has joints for, in topological order. */
export function rigBones(rig: Rig, template: SkeletonTemplate = getTemplate(rig.template)) {
  return template.bones.filter((b) => rig.joints[b.id] !== undefined);
}

/**
 * World (character-space) transform for every bone of the rig:
 *   root  = T(dx,dy) · S(sx,sy) · R(rot_root about joint_root)
 *   child = parent · R(rot_child about joint_child)
 * Parts are drawn in rest pose, so a part's transform is its bone's transform.
 */
export function boneTransforms(rig: Rig, pose: Pose, template?: SkeletonTemplate): BoneTransforms {
  const out: BoneTransforms = {};
  const { dx, dy, sx, sy } = pose.root;
  const rootM = multiply(translate(dx, dy), scale(sx, sy));
  // A three-quarter turn (see turn.ts) moves joints in toward the middle before they rotate.
  const yaw = pose.channels?.yaw ?? 0;
  const offs = yawOffsets(rig, yaw);
  for (const b of rigBones(rig, template)) {
    let local = rotateAbout(pose.rot[b.id] ?? 0, rig.joints[b.id]);
    const o = offs?.[b.id];
    if (o) local = multiply(translate(o.x, o.y), local);
    const parentM = b.parent ? out[b.parent] : rootM;
    out[b.id] = multiply(parentM ?? rootM, local);
  }
  if (offs) TURNED.set(out, { yaw, channels: pose.channels });
  return out;
}

/** Bone transforms posed at a turn remember it, so the draw order can follow (turnedZ). */
const TURNED = new WeakMap<BoneTransforms, TurnInfo>();

export interface PlacedPart {
  part: RigPart;
  m: Mat;
}

/** Parts with their transforms, sorted by z (stable). */
export function partTransforms(rig: Rig, bones: BoneTransforms): PlacedPart[] {
  const turn = TURNED.get(bones);
  let zOf = (p: RigPart) => p.z;
  if (turn) {
    const far = turn.yaw > 0 ? "R" : "L";
    const fh = bones[`hand.${far}`] && rig.joints[`hand.${far}`] ? apply(bones[`hand.${far}`], rig.joints[`hand.${far}`]).x : undefined;
    zOf = (p) => turnedZ(p, turn, rig, fh);
  }
  return rig.parts
    .map((part, i) => ({ part, i, z: zOf(part), m: bones[part.bone] ?? IDENTITY }))
    .sort((a, b) => a.z - b.z || a.i - b.i)
    .map(({ part, m }) => ({ part, m }));
}

export function jointWorld(rig: Rig, bones: BoneTransforms, bone: BoneId): Vec2 {
  return apply(bones[bone], rig.joints[bone]);
}

/** Transform of a bone's parent space (the space its local rotation acts in). */
export function parentSpace(rig: Rig, pose: Pose, bones: BoneTransforms, bone: BoneId): Mat {
  const def = getTemplate(rig.template).bones.find((b) => b.id === bone);
  if (!def) throw new Error(`Unknown bone ${bone}`);
  if (def.parent) return bones[def.parent];
  return multiply(translate(pose.root.dx, pose.root.dy), scale(pose.root.sx, pose.root.sy));
}

export function parentOf(rig: Rig, bone: BoneId): BoneId | null {
  return getTemplate(rig.template).bones.find((b) => b.id === bone)?.parent ?? null;
}

/* ------------------------------------------------------------------ */
/* Inverse helpers                                                     */
/* ------------------------------------------------------------------ */

const angleOf = (v: Vec2) => Math.atan2(v.y, v.x) / DEG;

/**
 * Single-bone drag: rotate the parent of `joint` so that `joint` points at `target`
 * (character space). Returns the new local rotation of the parent bone.
 */
export function aimParentAt(rig: Rig, pose: Pose, joint: BoneId, target: Vec2): { bone: BoneId; rot: number } {
  const bone = parentOf(rig, joint);
  if (!bone) throw new Error(`${joint} has no parent bone to rotate`);
  const bones = boneTransforms(rig, pose);
  const space = parentSpace(rig, pose, bones, bone);
  const p = apply(invert(space), target);
  const pivot = rig.joints[bone];
  const child = rig.joints[joint];
  const rot = angleOf({ x: p.x - pivot.x, y: p.y - pivot.y }) - angleOf({ x: child.x - pivot.x, y: child.y - pivot.y });
  return { bone, rot: normDeg(rot) };
}

/**
 * Analytic two-bone IK in a plane.
 * Given the chain root pivot A, the rest directions of both bones and their lengths,
 * returns local rotations (degrees, relative to rest) that put the end effector at target.
 * bend = +1 bends the middle joint clockwise from the A->target line (elbows of a rig facing +x),
 * bend = -1 bends it the other way (knees of a rig facing +x).
 * Unreachable targets are clamped to full extension / full fold.
 */
export function solveTwoBone(
  a: Vec2,
  lenUpper: number,
  lenLower: number,
  restDirUpper: number,
  restDirLower: number,
  target: Vec2,
  bend: 1 | -1,
): { upper: number; lower: number; reached: boolean } {
  const dx = target.x - a.x;
  const dy = target.y - a.y;
  const dist = Math.hypot(dx, dy);
  const minD = Math.abs(lenUpper - lenLower) + 1e-6;
  const maxD = lenUpper + lenLower - 1e-6;
  const d = Math.min(maxD, Math.max(minD, dist));
  const theta = Math.atan2(dy, dx);
  const cosAlpha = (lenUpper ** 2 + d ** 2 - lenLower ** 2) / (2 * lenUpper * d);
  const cosBeta = (lenUpper ** 2 + lenLower ** 2 - d ** 2) / (2 * lenUpper * lenLower);
  const alpha = Math.acos(Math.min(1, Math.max(-1, cosAlpha)));
  const beta = Math.acos(Math.min(1, Math.max(-1, cosBeta)));
  const upperDir = theta + bend * alpha;
  const lowerDir = upperDir - bend * (Math.PI - beta);
  const upper = normDeg(upperDir / DEG - restDirUpper);
  const lower = normDeg(lowerDir / DEG - restDirLower - upper);
  return { upper, lower, reached: Math.abs(dist - d) < 1e-3 };
}

/** Default bend direction for a limb whose end bone is given (rig facing +x). */
export function defaultBend(endBone: BoneId): 1 | -1 {
  return endBone.startsWith("foot") ? -1 : 1;
}

/**
 * Two-bone IK on a rig chain ending at `end` (e.g. "hand.L" or "foot.R"):
 * moves the end bone's joint (wrist/ankle) to `target` in character space.
 * Returns a new pose (input is not mutated).
 */
export function solveLimbIK(
  rig: Rig,
  pose: Pose,
  end: BoneId,
  target: Vec2,
  bend: 1 | -1 = defaultBend(end),
): { pose: Pose; reached: boolean } {
  const lower = parentOf(rig, end);
  const upper = lower ? parentOf(rig, lower) : null;
  if (!lower || !upper) throw new Error(`${end} is not the end of a two-bone chain`);
  const bones = boneTransforms(rig, pose);
  const space = parentSpace(rig, pose, bones, upper);
  const local = apply(invert(space), target);
  const A = rig.joints[upper];
  const B = rig.joints[lower];
  const E = rig.joints[end];
  const l1 = Math.hypot(B.x - A.x, B.y - A.y);
  const l2 = Math.hypot(E.x - B.x, E.y - B.y);
  const r = solveTwoBone(A, l1, l2, angleOf({ x: B.x - A.x, y: B.y - A.y }), angleOf({ x: E.x - B.x, y: E.y - B.y }), local, bend);
  return {
    pose: { ...pose, rot: { ...pose.rot, [upper]: r.upper, [lower]: r.lower } },
    reached: r.reached,
  };
}

export function anchorWorld(rig: Rig, bones: BoneTransforms, anchor: { bone: BoneId; x: number; y: number }): Vec2 {
  return apply(bones[anchor.bone] ?? IDENTITY, anchor);
}

/* ------------------------------------------------------------------ */
/* Skeleton overlay geometry                                           */
/* ------------------------------------------------------------------ */

export interface SkeletonGeometry {
  /** Bone segments from a joint to its child joint (leaf bones get a short stub). */
  bones: { id: string; a: Vec2; b: Vec2 }[];
  /** Joint pivots. */
  joints: { id: BoneId; p: Vec2 }[];
}

/**
 * Bone segments and joint positions of a posed rig in character space, for drawing a
 * skeleton overlay. Appendage bones (hair, accessories) are left out unless `all` is true.
 */
export function skeletonGeometry(rig: Rig, pose: Pose, all = false, bones: BoneTransforms = boneTransforms(rig, pose)): SkeletonGeometry {
  const tpl = getTemplate(rig.template);
  const include = (id: BoneId) => {
    const def = tpl.bones.find((b) => b.id === id);
    return !!def && rig.joints[id] !== undefined && bones[id] !== undefined && (all || !def.appendage);
  };
  const segs: SkeletonGeometry["bones"] = [];
  for (const bone of tpl.bones) {
    if (!include(bone.id) || bone.parent === null) continue;
    const a = apply(bones[bone.id], rig.joints[bone.id]);
    const kids = tpl.bones.filter((c) => c.parent === bone.id && include(c.id));
    if (kids.length) {
      for (const c of kids) segs.push({ id: `${bone.id}>${c.id}`, a, b: apply(bones[bone.id], rig.joints[c.id]) });
    } else if (bone.parent && include(bone.parent)) {
      const p = rig.joints[bone.parent];
      const j = rig.joints[bone.id];
      const len = Math.hypot(j.x - p.x, j.y - p.y) || 1;
      const stub = Math.min(14, Math.max(8, len * 0.35));
      const end = { x: j.x + ((j.x - p.x) / len) * stub, y: j.y + ((j.y - p.y) / len) * stub };
      segs.push({ id: `${bone.id}>`, a, b: apply(bones[bone.id], end) });
    }
  }
  const joints = tpl.bones.filter((b) => include(b.id) && b.parent !== null).map((b) => ({ id: b.id, p: apply(bones[b.id], rig.joints[b.id]) }));
  return { bones: segs, joints };
}
