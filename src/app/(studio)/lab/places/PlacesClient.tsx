"use client";

import { useId } from "react";
import { buildPlace, SAMPLE_PLACES } from "@/engine/sets";
import type { TimeOfDay } from "@/engine/spec";
import styles from "./places.module.css";

export interface PlacesClientProps {
  place?: string;
  time?: TimeOfDay;
  times?: boolean;
  zoom?: number;
}

const ALL_TIMES: TimeOfDay[] = ["morning", "day", "golden", "dusk", "night"];

function Figure({ cx }: { cx: number }) {
  // 541 tall: head top 383, feet 924.
  const x = (d: number) => cx + d;
  return (
    <g fill="#8A8790" stroke="#3A3440" strokeWidth={3.5} strokeLinejoin="round">
      <ellipse cx={cx} cy={924} rx={90} ry={14} fill="#1B0730" stroke="none" opacity={0.25} />
      <rect x={x(-16)} y={470} width={32} height={38} rx={8} />
      <path d={`M${x(-34)} 512 Q${x(-70)} 512 ${x(-74)} 548 L${x(-70)} 700 L${x(70)} 700 L${x(74)} 548 Q${x(70)} 512 ${x(34)} 512 Z`} />
      <rect x={x(-100)} y={540} width={30} height={200} rx={15} />
      <rect x={x(70)} y={540} width={30} height={200} rx={15} />
      <rect x={x(-60)} y={690} width={56} height={226} rx={14} />
      <rect x={x(4)} y={690} width={56} height={226} rx={14} />
      <rect x={x(-70)} y={904} width={70} height={20} rx={10} />
      <rect x={x(0)} y={904} width={70} height={20} rx={10} />
      <circle cx={cx} cy={429} r={46} />
    </g>
  );
}

function PlaceSvg({ id, time, zoom = 1 }: { id: string; time?: TimeOfDay; zoom?: number }) {
  const uid = useId();
  const spec = SAMPLE_PLACES[id];
  if (!spec) return null;
  const { layers, look } = buildPlace(spec, time ? { time } : undefined);
  const back = layers.filter((l) => !l.front);
  const front = layers.filter((l) => l.front);
  const fid = (i: number) => `blur${uid.replace(/:/g, "")}-${i}`;
  const draw = (l: (typeof layers)[number], key: string, i: number) => {
    const blurred = (l.blur ?? 0) > 0;
    return (
      <g
        key={key}
        opacity={l.opacity ?? 1}
        style={l.blend && l.blend !== "normal" ? { mixBlendMode: l.blend } : undefined}
        filter={blurred ? `url(#${fid(i)})` : undefined}
        dangerouslySetInnerHTML={{ __html: l.svg }}
      />
    );
  };
  const vg = `vig${uid.replace(/:/g, "")}`;
  return (
    <svg className={styles.svg} viewBox={`${960 - 960 / zoom} ${540 - 540 / zoom} ${1920 / zoom} ${1080 / zoom}`} preserveAspectRatio="xMidYMid slice">
      <defs>
        {layers.map((l, i) =>
          (l.blur ?? 0) > 0 ? (
            <filter key={i} id={fid(i)} x="-10%" y="-10%" width="120%" height="120%">
              <feGaussianBlur stdDeviation={l.blur} />
            </filter>
          ) : null,
        )}
        <radialGradient id={vg} cx="50%" cy="50%" r="75%">
          <stop offset="55%" stopColor="#12041F" stopOpacity={0} />
          <stop offset="100%" stopColor="#12041F" stopOpacity={1} />
        </radialGradient>
      </defs>
      {back.map((l, i) => draw(l, `b${i}`, layers.indexOf(l)))}
      <Figure cx={760} />
      <Figure cx={1160} />
      {front.map((l, i) => draw(l, `f${i}`, layers.indexOf(l)))}
      <rect x={960 - 960 / zoom} y={540 - 540 / zoom} width={1920 / zoom} height={1080 / zoom} fill={`url(#${vg})`} opacity={look.vignette} />
    </svg>
  );
}

export default function PlacesClient({ place, time, times, zoom }: PlacesClientProps) {
  const ids = Object.keys(SAMPLE_PLACES);
  if (place && SAMPLE_PLACES[place]) {
    if (times) {
      return (
        <div className={styles.page}>
          <div className={styles.grid3}>
            {ALL_TIMES.map((t) => (
              <figure key={t} style={{ margin: 0 }}>
                <PlaceSvg id={place} time={t} />
                <figcaption className={styles.cap}>{place} / {t}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      );
    }
    return (
      <div className={styles.page} style={{ padding: 0 }}>
        <PlaceSvg id={place} time={time} zoom={zoom} />
        <div className={styles.cap} style={{ padding: "0 16px" }}>{place} / {time ?? SAMPLE_PLACES[place].time}</div>
      </div>
    );
  }
  return (
    <div className={styles.page}>
      <div className={styles.grid}>
        {ids.map((id) => (
          <figure key={id} style={{ margin: 0 }}>
            <PlaceSvg id={id} time={time} />
            <figcaption className={styles.cap}>{id} / {time ?? SAMPLE_PLACES[id].time}</figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
