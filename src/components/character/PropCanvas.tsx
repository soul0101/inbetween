"use client";

import { useEffect, useMemo, useState } from "react";
import { propFor } from "@/components/art/Art";
import { MOTION_CATALOG } from "@/engine/catalog";
import { sampleMotion } from "@/engine/motion";
import { getMotion, hasMotion } from "@/engine/motions";
import type { CastItem } from "@/studio/contract";
import { stillTime } from "@/studio/url";
import ChipRow from "./ChipRow";
import { motionTitle } from "./motionTitle";
import s from "./character.module.css";

const HOLD = 0.8;

/** A prop with the prop motions from the catalog, playing in a loop. */
export default function PropCanvas({ item }: { item: CastItem }) {
  const prop = useMemo(() => propFor(item), [item]);
  const motions = useMemo(() => MOTION_CATALOG.filter((m) => m.for === "prop" && hasMotion("prop", m.id)), []);
  const [motionId, setMotionId] = useState(motions[0]?.id ?? "");
  const [still] = useState(stillTime);
  const [t, setT] = useState(still ?? 0);
  const motion = motionId ? getMotion("prop", motionId) : null;

  useEffect(() => {
    if (!motion || still !== null) return;
    const cycle = motion.loop ? motion.duration : motion.duration + HOLD;
    const t0 = performance.now();
    let raf = 0;
    const tick = () => {
      setT(((performance.now() - t0) / 1000) % cycle);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [motion, still]);

  if (!prop) return null;
  const pose = motion ? sampleMotion(motion, Math.min(t, motion.duration)) : null;
  const r = pose?.root ?? { dx: 0, dy: 0, sx: 1, sy: 1 };
  const rot = pose?.rot.root ?? 0;
  const opacity = pose?.channels.opacity ?? 1;
  const b = prop.bounds;
  const size = Math.max(b.w, b.h) * 2.6;
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  return (
    <>
      <div className={s.art}>
      <svg
        className={s.propStage}
        viewBox={`${cx - size / 2} ${cy - size / 2} ${size} ${size}`}
        role="img"
        aria-label={`${item.name}, ${motionId ? motionTitle(motionId) : "still"}`}
      >
        <g opacity={opacity} transform={`translate(${r.dx} ${r.dy}) rotate(${rot}) scale(${r.sx} ${r.sy})`}>
          <g dangerouslySetInnerHTML={{ __html: prop.svg }} />
        </g>
      </svg>
      </div>
      {motions.length ? (
        <div className={s.try}>
          <ChipRow
            label="Moves"
            value={motionId}
            options={motions.map((m) => ({ value: m.id, label: motionTitle(m.id) }))}
            onChange={(v) => {
              setMotionId(v);
              setT(0);
            }}
          />
        </div>
      ) : null}
    </>
  );
}
