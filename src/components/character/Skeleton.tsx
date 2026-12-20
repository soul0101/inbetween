"use client";

import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { skeletonGeometry, type BoneTransforms } from "@/engine/fk";
import { restPose } from "@/engine/motion";
import type { BoneId, Rig, Vec2 } from "@/engine/types";
import { getTemplate } from "@/engine/types";

export interface Seg {
  id: string;
  bone: BoneId;
  a: Vec2;
  b: Vec2;
  /** Distance from the hips in bones: the reveal draws outward in this order. */
  depth: number;
}

const BONE_NAMES: Record<string, string> = {
  hips: "Hips",
  spine: "Spine",
  chest: "Chest",
  neck: "Neck",
  head: "Head",
  "arm.L.upper": "Left shoulder",
  "arm.L.lower": "Left elbow",
  "hand.L": "Left hand",
  "arm.R.upper": "Right shoulder",
  "arm.R.lower": "Right elbow",
  "hand.R": "Right hand",
  "leg.L.upper": "Left hip",
  "leg.L.lower": "Left knee",
  "foot.L": "Left foot",
  "leg.R.upper": "Right hip",
  "leg.R.lower": "Right knee",
  "foot.R": "Right foot",
};
export const boneName = (b: BoneId) => BONE_NAMES[b] ?? b;

/** The engine's skeleton geometry, with each bone's distance from the hips for the reveal. */
export function skeletonOf(rig: Rig, bones: BoneTransforms) {
  const tpl = getTemplate(rig.template);
  const depth: Record<string, number> = {};
  for (const b of tpl.bones) {
    if (rig.joints[b.id] === undefined) continue;
    depth[b.id] = b.parent === null ? -1 : b.parent === "root" || !(b.parent in depth) ? 0 : depth[b.parent] + 1;
  }
  const geo = skeletonGeometry(rig, restPose(), false, bones);
  const segs: Seg[] = geo.bones.map((g) => {
    const bone = g.id.split(">")[0];
    return { id: g.id, bone, a: g.a, b: g.b, depth: depth[bone] ?? 0 };
  });
  const joints = geo.joints.map((j) => ({ bone: j.id, p: j.p, depth: depth[j.id] ?? 0 }));
  return { segs, joints, maxDepth: Math.max(0, ...segs.map((s) => s.depth)) };
}

export interface SkeletonProps {
  rig: Rig;
  bones: BoneTransforms;
  selected: BoneId | null;
  /** Reveal clock in ms since the switch; undefined when fully shown. */
  reveal?: number;
  angle?: number | null;
  ghost?: Seg[] | null;
  onGrab?: (bone: BoneId, e: ReactPointerEvent<SVGCircleElement>) => void;
  onNudge?: (bone: BoneId, dx: number, dy: number) => void;
  onFocusJoint?: (bone: BoneId | null) => void;
}

export const REVEAL = { dim: 250, step: 170, grow: 230, pop: 220 };
export const revealLength = (maxDepth: number) => REVEAL.dim + (maxDepth + 1) * REVEAL.step + REVEAL.grow + REVEAL.pop;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const outCubic = (v: number) => 1 - (1 - v) ** 3;
const outBack = (v: number) => {
  const c = 1.9;
  return 1 + (c + 1) * (v - 1) ** 3 + c * (v - 1) ** 2;
};

/** Thin tapered bones in ink, small open joints; the grabbed joint filled with its angle beside it. */
export function Skeleton({ rig, bones, selected, reveal, angle, ghost, onGrab, onNudge, onFocusJoint }: SkeletonProps) {
  const { segs, joints } = skeletonOf(rig, bones);
  const u = rig.bounds.h / 232; // the mockup's figure is ~232 units tall
  const w = 1.3 * u;
  const r = 2.1 * u;
  const grow = (d: number) => (reveal === undefined ? 1 : outCubic(clamp01((reveal - REVEAL.dim - d * REVEAL.step) / REVEAL.grow)));
  const pop = (d: number) =>
    reveal === undefined ? 1 : outBack(clamp01((reveal - REVEAL.dim - d * REVEAL.step - REVEAL.grow * 0.6) / REVEAL.pop));
  const sel = selected ? joints.find((j) => j.bone === selected) : null;
  const step = 6 * u;

  return (
    <g>
      {ghost?.map((g) => (
        <line
          key={`g${g.id}`}
          x1={g.a.x}
          y1={g.a.y}
          x2={g.b.x}
          y2={g.b.y}
          stroke="var(--ink2)"
          strokeWidth={0.7 * u}
          strokeDasharray={`${2.5 * u} ${2.5 * u}`}
          pointerEvents="none"
        />
      ))}
      <g pointerEvents="none">
        {segs.map((s) => {
          const g = grow(s.depth);
          if (g <= 0) return null;
          const b = { x: s.a.x + (s.b.x - s.a.x) * g, y: s.a.y + (s.b.y - s.a.y) * g };
          const len = Math.hypot(b.x - s.a.x, b.y - s.a.y) || 1;
          const nx = (-(b.y - s.a.y) / len) * w;
          const ny = ((b.x - s.a.x) / len) * w;
          return <polygon key={s.id} points={`${s.a.x + nx},${s.a.y + ny} ${b.x},${b.y} ${s.a.x - nx},${s.a.y - ny}`} fill="var(--ink)" />;
        })}
      </g>
      {joints.map((j) => {
        const k = pop(j.depth - 1);
        if (k <= 0) return null;
        const isSel = j.bone === selected;
        return (
          <g key={j.bone} transform={`translate(${j.p.x} ${j.p.y}) scale(${k})`}>
            {isSel ? (
              <>
                <circle r={6.5 * u} fill="none" stroke="var(--ink)" strokeWidth={0.8 * u} />
                <circle r={3 * u} fill="var(--ink)" />
              </>
            ) : (
              <circle r={r} fill="var(--paper)" stroke="var(--ink)" strokeWidth={0.9 * u} />
            )}
            {onGrab ? (
              <circle
                r={9 * u}
                fill="transparent"
                style={{ cursor: "grab", outline: "none" }}
                tabIndex={0}
                role="slider"
                aria-label={boneName(j.bone)}
                aria-valuetext={isSel && angle != null ? `${Math.round(angle)} degrees` : undefined}
                onPointerDown={(e) => onGrab(j.bone, e)}
                onFocus={() => onFocusJoint?.(j.bone)}
                onBlur={() => onFocusJoint?.(null)}
                onKeyDown={(e: KeyboardEvent<SVGCircleElement>) => {
                  const d: Record<string, [number, number]> = {
                    ArrowLeft: [-step, 0],
                    ArrowRight: [step, 0],
                    ArrowUp: [0, -step],
                    ArrowDown: [0, step],
                  };
                  const v = d[e.key];
                  if (!v) return;
                  e.preventDefault();
                  e.stopPropagation();
                  onNudge?.(j.bone, v[0], v[1]);
                }}
              />
            ) : null}
          </g>
        );
      })}
      {sel && angle != null && reveal === undefined ? (
        <g transform={`translate(${sel.p.x + 12 * u} ${sel.p.y - 5.5 * u})`} pointerEvents="none">
          <rect width={26 * u} height={11 * u} rx={3 * u} fill="var(--paper)" stroke="var(--line2)" strokeWidth={0.7 * u} />
          <text
            x={13 * u}
            y={7.6 * u}
            textAnchor="middle"
            fontFamily="var(--mono)"
            fontSize={5.6 * u}
            fill="var(--ink)"
          >
            {Math.round(angle)}°
          </text>
        </g>
      ) : null}
    </g>
  );
}
