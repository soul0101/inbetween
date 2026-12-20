/**
 * Film look v5: the manner every drawing follows.
 * 1. One dark warm outline around every shape (characters 1.2 units, sets 3.5 stage px).
 * 2. Flat fill, one darker side away from the light, one light edge toward it.
 * 3. Shadows lean violet, lights lean warm.
 * Shared by the character kit and the set library. Pure functions, no state.
 */

export const SHADE = "#2A1740";
export const WARM = "#FFF6E2";
/** Outline on characters, in character units. */
export const LINE = "#2B1A2E";
export const LINE_WIDTH = 1.2;
/** Outline on sets and props, in stage px. */
export const SET_LINE = "#32203A";
export const SET_LINE_WIDTH = 3.5;

const hex2 = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (a: number[]): string =>
  "#" + a.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");

/** Mix two "#RRGGBB" colours; t = 0 gives a, 1 gives b. */
export function mix(a: string, b: string, t: number): string {
  const x = hex2(a);
  const y = hex2(b);
  return toHex(x.map((v, i) => v + (y[i] - v) * t));
}
/** The side away from the light. */
export const dark = (c: string, k = 0.22): string => mix(c, SHADE, k);
/** The edge toward the light. */
export const lite = (c: string, k = 0.18): string => mix(c, WARM, k);
/** Skin takes a warmer shadow and a softer outline than cloth. */
export const skinShade = (skin: string): string => mix(skin, "#8A3B2A", 0.26);
export const skinLine = (skin: string): string => mix(skin, "#4A1B1E", 0.62);

/** Two decimals: short path strings, stable snapshots. */
export const n = (v: number): number => Math.round(v * 100) / 100;

/** A tapered limb segment with round ends, from (x0,y0) radius r0 to (x1,y1) radius r1. */
export function capsule(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): string {
  const d = Math.hypot(x1 - x0, y1 - y0) || 0.001;
  const nx = -(y1 - y0) / d;
  const ny = (x1 - x0) / d;
  return (
    `M${n(x0 + nx * r0)},${n(y0 + ny * r0)} L${n(x1 + nx * r1)},${n(y1 + ny * r1)} ` +
    `A${r1},${r1} 0 0 0 ${n(x1 - nx * r1)},${n(y1 - ny * r1)} L${n(x0 - nx * r0)},${n(y0 - ny * r0)} ` +
    `A${r0},${r0} 0 0 0 ${n(x0 + nx * r0)},${n(y0 + ny * r0)} Z`
  );
}

export interface CelOptions {
  /** Unique within the SVG document it is drawn in (clip path id). */
  id: string;
  /** Path data of the shape. */
  d: string;
  fill: string;
  /** Side the light comes from: -1 screen-left, 1 screen-right. */
  light: 1 | -1;
  /** How far the lit colour is offset toward the light. Torso 6, head 5 (character units). */
  k: number;
  /** Markup drawn inside the shape, over the lit colour (garment details, blush). */
  inner?: string;
  line?: string;
  lineWidth?: number;
  /** Colour of the shadow side. Default dark(fill, 0.24). */
  shadow?: string;
  /** Colour of a thin light edge on the lit side. */
  rim?: string;
}

/** Cel shading: shadow base, the lit colour offset toward the light, optional rim, outline on top. */
export function cel(o: CelOptions): string {
  const line = o.line ?? LINE;
  const lw = o.lineWidth ?? LINE_WIDTH;
  return (
    `<clipPath id="${o.id}"><path d="${o.d}"/></clipPath>` +
    `<path d="${o.d}" fill="${o.shadow ?? dark(o.fill, 0.24)}"/>` +
    `<g clip-path="url(#${o.id})"><path d="${o.d}" fill="${o.fill}" transform="translate(${n(o.light * o.k)},${n(-o.k * 0.35)})"/>` +
    (o.inner ?? "") +
    (o.rim
      ? `<path d="${o.d}" fill="none" stroke="${o.rim}" stroke-width="${n(lw * 2.8)}" opacity=".6" transform="translate(${n(-o.light * lw * 1.1)},${n(lw * 0.65)})"/>`
      : "") +
    `</g><path d="${o.d}" fill="none" stroke="${line}" stroke-width="${lw}" stroke-linejoin="round"/>`
  );
}
