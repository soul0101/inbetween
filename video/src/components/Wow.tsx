/**
 * The film's few "wow" pieces, shared by the parts:
 *  - PaperCut: a character as a paper cutout (white sticker edge + a grounded shadow), sliding in and settling;
 *  - Count / Kinetic: big Hanken figures that count up once (no glow, no bounce);
 *  - PaperWorld: the bakery assembling from its paper planes (the opening hook).
 * All times are frames in the caller's timeline.
 */
import React from "react";
import { Img, staticFile, useCurrentFrame } from "remotion";
import { C, FONT } from "../theme";
import { inOut, lerp, outExpo, tw } from "../lib/anim";
import { CH_BOX } from "./Art";

/** Stacked drop-shadows read as a cut paper edge around any alpha shape; `e` = edge width in px. */
export const paperEdge = (e: number, lift = 0) =>
  [
    `drop-shadow(${e}px 0 0 ${C.paper})`,
    `drop-shadow(-${e}px 0 0 ${C.paper})`,
    `drop-shadow(0 ${e}px 0 ${C.paper})`,
    `drop-shadow(0 -${e}px 0 ${C.paper})`,
    `drop-shadow(0 ${1 + lift * 0.4}px ${1 + lift * 0.3}px rgba(28,27,25,0.16))`,
    `drop-shadow(0 ${6 + lift}px ${10 + lift * 1.4}px rgba(28,27,25,${0.13 + lift * 0.002}))`,
  ].join(" ");

/**
 * A cast cutout standing on the ground at (x, y) (feet), `h` px tall (Rosa ~207 character units).
 * It slides in from `dx` px aside, lifted, and settles: the paper lands (shadow tightens, a small tilt eases to 0).
 */
export const PaperCut: React.FC<{
  name: string;
  x: number;
  y: number;
  h: number;
  at: number;
  dur?: number;
  dx?: number;
  dy?: number;
  tilt?: number;
  out?: number;
  flip?: boolean;
}> = ({ name, x, y, h, at, dur = 20, dx = 60, dy = 0, tilt = 1.5, out, flip }) => {
  const frame = useCurrentFrame();
  const p = tw(frame, at, at + dur, 0, 1, outExpo);
  const o = tw(frame, at, at + 8) * (out === undefined ? 1 : tw(frame, out, out + 12, 1, 0, inOut));
  if (o <= 0) return null;
  const s = h / 207;
  const lift = (1 - p) * 18;
  const edge = Math.max(2, Math.round(h / 130));
  return (
    <Img
      src={staticFile(`art/cast/${name}.svg`)}
      style={{
        position: "absolute",
        left: x + CH_BOX.x * s,
        top: y + CH_BOX.y * s,
        width: CH_BOX.w * s,
        height: CH_BOX.h * s,
        opacity: o,
        filter: paperEdge(edge, lift),
        transformOrigin: "50% 100%",
        transform: `translate(${(1 - p) * dx}px, ${(1 - p) * dy - lift * 0.6}px) rotate(${(1 - p) * tilt}deg)${flip ? " scaleX(-1)" : ""}`,
      }}
    />
  );
};

/** A number that counts up once from 0, eased out, in tabular figures. */
export const Count: React.FC<{ to: number; at: number; dur?: number; prefix?: string; suffix?: string; decimals?: number; style?: React.CSSProperties; t?: number }> = ({
  to, at, dur = 26, prefix = "", suffix = "", decimals = 0, style, t,
}) => {
  const cur = useCurrentFrame();
  const frame = t ?? cur;
  const v = to * tw(frame, at, at + dur, 0, 1, outExpo);
  return <span style={{ fontVariantNumeric: "tabular-nums", ...style }}>{prefix + v.toFixed(decimals) + suffix}</span>;
};

/** Big figure + its label, rising in through a mask, counting once. */
export const Kinetic: React.FC<{
  at: number;
  out?: number;
  to: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  label: React.ReactNode;
  size?: number;
  color?: string;
  align?: "left" | "right" | "center";
  countDur?: number;
  /** Label on the figure's baseline, to its right (instead of under it). */
  inline?: boolean;
  /** Show this value instead of counting on its own clock (e.g. a count driven by arrivals). */
  value?: number;
  /** The caller's clock, when it is not the sequence frame (e.g. a walkthrough step's local time). */
  t?: number;
}> = ({ at, out, to, prefix = "", suffix = "", decimals = 0, label, size = 180, color = C.ink, align = "left", countDur = 26, inline = false, value, t }) => {
  const cur = useCurrentFrame();
  const frame = t ?? cur;
  const p = tw(frame, at, at + 18, 0, 1, outExpo);
  const lp = tw(frame, at + 6, at + 24, 0, 1, outExpo);
  const o = out === undefined ? 1 : tw(frame, out, out + 12, 1, 0, inOut);
  if (frame < at || o <= 0) return null;
  return (
    <div
      style={
        inline
          ? { display: "flex", flexDirection: "row", alignItems: "baseline", gap: size * 0.16, opacity: o }
          : { display: "flex", flexDirection: "column", alignItems: align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center", opacity: o }
      }
    >
      <div style={{ overflow: "hidden", paddingBottom: size * 0.06, marginBottom: -size * 0.06 }}>
        <div
          style={{
            fontFamily: FONT, fontWeight: 600, fontSize: size, lineHeight: 0.92, letterSpacing: "-0.045em", color,
            transform: `translateY(${(1 - p) * 100}%)`,
          }}
        >
          {value === undefined ? (
            <Count to={to} at={at + 2} dur={countDur} prefix={prefix} suffix={suffix} decimals={decimals} t={frame} />
          ) : (
            <span style={{ fontVariantNumeric: "tabular-nums" }}>{prefix + value.toFixed(decimals) + suffix}</span>
          )}
        </div>
      </div>
      <div style={{ overflow: "hidden", marginTop: inline ? 0 : size * 0.1 }}>
        <div style={{ fontFamily: FONT, fontWeight: 500, fontSize: Math.round(size * 0.2), color: C.ink2, letterSpacing: "-0.01em", whiteSpace: "nowrap", transform: `translateY(${(1 - lp) * 100}%)`, opacity: lp }}>
          {label}
        </div>
      </div>
    </div>
  );
};

/** The bakery, put together from its paper planes: each plane slides into place, lifted, and lands. `at` may be < 0. */
const PLANES = [
  { src: "art/planes/bakery_sky.png", d: 0, dy: -30, dx: 0 },
  { src: "art/planes/bakery_floor.png", d: 2, dy: 60, dx: 0 },
  { src: "art/planes/bakery_far.png", d: 5, dy: -46, dx: 0 },
  { src: "art/planes/bakery_wall.png", d: 9, dy: 0, dx: -80 },
  { src: "art/planes/bakery_light.png", d: 18, dy: 0, dx: 0 },
];
export const PaperWorld: React.FC<{ w: number; h: number; at: number }> = ({ w, h, at }) => {
  const frame = useCurrentFrame();
  return (
    <>
      {PLANES.map((pl, i) => {
        const p = tw(frame, at + pl.d, at + pl.d + 22, 0, 1, outExpo);
        const lift = 1 - p;
        const isLight = i === PLANES.length - 1;
        return (
          <Img
            key={pl.src}
            src={staticFile(pl.src)}
            style={{
              position: "absolute", left: 0, top: 0, width: w, height: h,
              opacity: isLight ? p : Math.min(1, p * 2.2),
              transform: `translate(${lerp(pl.dx, 0, p)}px, ${lerp(pl.dy, 0, p)}px) scale(${1 + lift * 0.02})`,
              filter: i > 0 && !isLight && lift > 0.01 ? `drop-shadow(0 ${4 + lift * 14}px ${6 + lift * 18}px rgba(28,27,25,${0.22 * lift}))` : undefined,
            }}
          />
        );
      })}
    </>
  );
};
