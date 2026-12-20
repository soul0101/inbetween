"use client";

import { useEffect, useMemo, useState } from "react";
import { RigFigure } from "@/components/StageView";
import { buildProp, buildRig, memberRigId, memberSpec } from "@/engine/kit";
import { boneTransforms } from "@/engine/fk";
import { restPose } from "@/engine/motion";
import { skeletonOf } from "@/components/character/Skeleton";
import type { Pose, Prop, Rig } from "@/engine/types";
import type { CastItem, PlaceSpec, TimeOfDay } from "@/studio/contract";
import { buildPlace } from "@/engine/sets";
import { isLottie, lottieDuration, lottieMarkup, useLottie } from "@/studio/lottie";

const rigCache = new WeakMap<object, Rig>();
const propCache = new WeakMap<object, Prop>();

/** The engine's rig for a drawn character (cached per spec object). */
export function rigFor(item: CastItem): Rig | null {
  if (item.kind !== "character" || !item.spec) return null;
  let r = rigCache.get(item.spec);
  if (!r) {
    r = buildRig(item.id, item.name, item.spec);
    rigCache.set(item.spec, r);
  }
  return r;
}

const memberCache = new WeakMap<object, Rig[]>();

/** The rigs of a group's members (member 1 is `rigFor` itself), as the film draws them. */
export function memberRigs(item: CastItem, n: number): Rig[] {
  const first = rigFor(item);
  if (!first || item.kind !== "character" || !item.spec) return first ? [first] : [];
  let list = memberCache.get(item.spec);
  if (!list) memberCache.set(item.spec, (list = [first]));
  for (let i = list.length; i < n; i++) list.push(buildRig(memberRigId(item.id, i), item.name, memberSpec(item.spec, item.id, i)));
  return list.slice(0, n);
}

export function propFor(item: CastItem): Prop | null {
  if (item.kind === "character" || item.kind === "place" || !item.spec) return null;
  let p = propCache.get(item.spec);
  if (!p) {
    p = buildProp(item.id, item.name, item.spec);
    propCache.set(item.spec, p);
  }
  return p;
}

export function useRig(item: CastItem | undefined): Rig | null {
  return useMemo(() => (item ? rigFor(item) : null), [item]);
}

const REST = restPose();

/* ------------------------------- Places ------------------------------- */

const placeCache = new WeakMap<object, Map<string, ReturnType<typeof buildPlace>>>();

/** The place's planes (cached per spec and time of day). */
export function placeLayers(spec: PlaceSpec, time?: TimeOfDay) {
  let byTime = placeCache.get(spec);
  if (!byTime) placeCache.set(spec, (byTime = new Map()));
  const key = time ?? spec.time;
  let built = byTime.get(key);
  if (!built) {
    built = buildPlace(spec, { time: key });
    byTime.set(key, built);
  }
  return built;
}

let filterSeq = 0;

/**
 * A place without its cast, at 16:9: its planes stacked back to front (foreground and light
 * last), each with its blur, blend and opacity. `shift` (-1..1) slides the planes by depth, far
 * planes least and the foreground most, so the picture reads as layers.
 */
export function PlaceArt({
  spec,
  time,
  shift,
  className,
  label,
}: {
  spec: PlaceSpec;
  time?: TimeOfDay;
  shift?: { x: number; y: number };
  className?: string;
  label?: string;
}) {
  const { layers } = useMemo(() => placeLayers(spec, time), [spec, time]);
  const [uid] = useState(() => `pl${++filterSeq}`);
  const ordered = useMemo(() => [...layers.filter((l) => !l.front), ...layers.filter((l) => l.front)], [layers]);
  const blurs = [...new Set(ordered.map((l) => l.blur).filter((b): b is number => !!b))];
  return (
    <svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" className={className} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} overflow="hidden">
      {blurs.length ? (
        <defs>
          {blurs.map((b) => (
            <filter key={b} id={`${uid}-b${b}`} x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation={b} />
            </filter>
          ))}
        </defs>
      ) : null}
      {ordered.map((l) => {
        const k = Math.max(0, l.depth) * 22;
        return (
          <g
            key={l.id}
            data-plane={l.plane}
            opacity={l.opacity}
            filter={l.blur ? `url(#${uid}-b${l.blur})` : undefined}
            style={{
              mixBlendMode: l.blend && l.blend !== "normal" ? l.blend : undefined,
              transform: shift && !l.screen ? `translate(${-shift.x * k}px, ${-shift.y * k * 0.4}px)` : undefined,
              transition: "transform 180ms cubic-bezier(0.2, 0.7, 0.2, 1)",
            }}
            dangerouslySetInnerHTML={{ __html: l.svg }}
          />
        );
      })}
    </svg>
  );
}

function fitBox(b: { x: number; y: number; w: number; h: number }, pad = 0.07) {
  const p = Math.max(b.w, b.h) * pad;
  return `${b.x - p} ${b.y - p} ${b.w + 2 * p} ${b.h + 2 * p}`;
}

/** Seconds since `on` became true (0 while off), advanced every frame. */
export function useClock(on: boolean): number {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t0 = performance.now();
    let raf = 0;
    const tick = () => {
      setT((performance.now() - t0) / 1000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      setT(0);
    };
  }, [on]);
  return on ? t : 0;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const outCubic = (v: number) => 1 - (1 - v) ** 3;

/** Seconds the arrival flourish lasts: bones grow in from the hips, then fade to the art alone. */
export const ARRIVAL_S = 0.85;

/** Bones over a newly drawn figure, at progress p (0..1) of the arrival flourish. */
function ArrivalBones({ rig, p }: { rig: Rig; p: number }) {
  const sk = useMemo(() => skeletonOf(rig, boneTransforms(rig, REST)), [rig]);
  const w = rig.bounds.h * 0.011;
  const fade = 1 - clamp01((p - 0.62) / 0.38);
  const steps = Math.max(1, sk.maxDepth + 1);
  return (
    <g opacity={fade} stroke="#1C1B19" strokeLinecap="round" fill="none" aria-hidden="true">
      {sk.segs.map((sg) => {
        const g = outCubic(clamp01((p / 0.55 - sg.depth / steps) * steps * 0.5));
        if (g <= 0) return null;
        return <line key={sg.id} x1={sg.a.x} y1={sg.a.y} x2={sg.a.x + (sg.b.x - sg.a.x) * g} y2={sg.a.y + (sg.b.y - sg.a.y) * g} strokeWidth={w} />;
      })}
    </g>
  );
}

/**
 * The whole drawing at rest, fitted to its box. A group (count > 1) stands side by side.
 * A Lottie import shows its frame at `t` (seconds); without `t`, a still from mid-loop.
 */
export function CastArt({
  item,
  pose,
  t,
  arrival,
  className,
}: {
  item: CastItem;
  pose?: Pose;
  t?: number;
  /** Progress (0..1) of the bones flourish shown when a character has just been drawn. */
  arrival?: number;
  className?: string;
}) {
  const rig = useRig(item);
  const prop = useMemo(() => propFor(item), [item]);
  const lottieReady = useLottie(isLottie(item) ? [item] : []);
  if (item.kind === "place") return item.spec ? <PlaceArt spec={item.spec} className={className} label={item.name} /> : null;
  if (rig) {
    const n = item.kind === "character" ? Math.min(3, Math.max(1, item.count ?? 1)) : 1;
    const rigs = n > 1 ? memberRigs(item, n) : [rig];
    const step = Math.max(...rigs.map((r) => r.bounds.w)) * 1.08;
    const x0 = Math.min(...rigs.map((r, i) => r.bounds.x + i * step));
    const x1 = Math.max(...rigs.map((r, i) => r.bounds.x + r.bounds.w + i * step));
    const y0 = Math.min(...rigs.map((r) => r.bounds.y));
    const y1 = Math.max(...rigs.map((r) => r.bounds.y + r.bounds.h));
    const box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    return (
      <svg viewBox={fitBox(box)} className={className} role="img" aria-label={item.name}>
        {rigs.map((r, i) => (
          <g key={i} transform={`translate(${i * step} 0)`}>
            <g opacity={arrival !== undefined ? 0.55 + 0.45 * clamp01((arrival - 0.6) / 0.4) : undefined}>
              <RigFigure rig={r} pose={pose ?? REST} />
            </g>
            {arrival !== undefined ? <ArrivalBones rig={r} p={arrival} /> : null}
          </g>
        ))}
      </svg>
    );
  }
  if (prop && isLottie(item) && lottieReady) {
    const markup = lottieMarkup(item, t ?? lottieDuration(item) / 2);
    if (markup) {
      const b = { x: 0, y: 0, w: item.spec?.width ?? 1, h: item.spec?.height ?? 1 };
      return (
        <svg viewBox={fitBox(b, 0.08)} className={className} role="img" aria-label={item.name}>
          <g dangerouslySetInnerHTML={{ __html: markup }} />
        </svg>
      );
    }
  }
  if (prop) {
    return (
      <svg viewBox={fitBox(prop.bounds, 0.16)} className={className} role="img" aria-label={item.name}>
        <g dangerouslySetInnerHTML={{ __html: prop.svg }} />
      </svg>
    );
  }
  return null;
}

/** Head and shoulders, for the character switcher. */
export function HeadArt({ item, className }: { item: CastItem; className?: string }) {
  const rig = useRig(item);
  if (!rig) return <CastArt item={item} className={className} />;
  const b = rig.bounds;
  const size = b.h * 0.34;
  const head = rig.joints.head ?? { x: b.x + b.w / 2, y: b.y + size / 2 };
  const top = b.y - size * 0.06;
  return (
    <svg viewBox={`${head.x - size / 2} ${top} ${size} ${size}`} className={className} aria-hidden="true">
      <RigFigure rig={rig} pose={REST} />
    </svg>
  );
}

/** A drawing that has not arrived: dashed head and limbs in the house proportions. */
export function PartialArt({ className }: { className?: string }) {
  const g = "#B5AD9D";
  const d = { fill: "none", stroke: g, strokeWidth: 1.2, strokeDasharray: "3 3", strokeLinecap: "round" as const };
  return (
    <svg viewBox="0 -10 120 222" className={className} aria-hidden="true">
      <circle cx="60" cy="26" r="13" {...d} />
      <path d="M44 48h32a8 8 0 0 1 8 8l-3 62a6 6 0 0 1-6 6H45a6 6 0 0 1-6-6l-3-62a8 8 0 0 1 8-8z" {...d} />
      <path d="M42 58L33 88L31 118M78 58L87 88L89 118M52 124L51 161L50 202M68 124L69 161L70 202" {...d} />
    </svg>
  );
}
