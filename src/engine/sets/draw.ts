/**
 * Drawing primitives for set pieces in the house manner: outline, flat fill, one darker
 * side away from the light, one light edge toward it. Pieces draw in local coordinates
 * (see pieces.ts); the pen carries everything that depends on the place and the light.
 */
import { cel, dark, lite, n, SET_LINE, SHADE } from "../look/ink";
import { r4 } from "./util";

export interface Glow {
  x: number;
  y: number;
  r: number;
  color: string;
  k: number;
}

export interface Pen {
  /** A document-unique id with this stem. */
  id: (stem: string) => string;
  /** Outline width in local units (3.5 stage px divided by the piece scale). */
  lw: number;
  /** Outline attributes. */
  so: string;
  light: 1 | -1;
  /** Lamp glow strength 0..1. */
  lamp: number;
  /** Share of far or building windows lit. */
  lit: number;
  night: boolean;
  interior: boolean;
  rnd: () => number;
  /** Register a glow, in local coordinates, for the light plane. */
  glow: (x: number, y: number, r: number, color: string, k: number) => void;
  color: string;
  accent: string;
}

export const outline = (lw: number): string =>
  `stroke="${SET_LINE}" stroke-width="${n(lw)}" stroke-linejoin="round" stroke-linecap="round"`;

/** A block: fill, shaded side away from the light, light top and side edge, outline. */
export function bx(p: Pen, x: number, y: number, w: number, h: number, c: string, rx = 0, k = 0.2): string {
  let s = `<rect ${r4(x, y, w, h)} rx="${n(rx)}" fill="${c}"/>`;
  if (w > 18 && h > 14) {
    const sw = Math.min(16, w * 0.16);
    const sx = p.light < 0 ? x + w - sw : x;
    const inset = Math.min(rx, h / 2);
    s += `<rect ${r4(sx, y + inset, sw, h - 2 * inset)} fill="${dark(c, k)}"/>`;
    const e = Math.max(rx, 4);
    if (w > 2 * e + 4) s += `<rect ${r4(x + e, y + 3, w - 2 * e, Math.min(5, h * 0.18))} fill="${lite(c, 0.42)}" opacity=".7"/>`;
    const lx = p.light < 0 ? x + 3 : x + w - 7;
    if (h > 2 * e + 10) s += `<rect ${r4(lx, y + e + 4, 4, h - 2 * e - 8)} fill="${lite(c, 0.35)}" opacity=".5"/>`;
  }
  return s + `<rect ${r4(x, y, w, h)} rx="${n(rx)}" fill="none" ${p.so}/>`;
}

/** A plain outlined rectangle, no shading (small parts). */
export const rc = (p: Pen, x: number, y: number, w: number, h: number, c: string, rx = 0): string =>
  `<rect ${r4(x, y, w, h)} rx="${n(rx)}" fill="${c}" ${p.so}/>`;

/** An outlined path. */
export const pa = (p: Pen, d: string, c: string, extra = ""): string => `<path d="${d}" fill="${c}" ${p.so}${extra ? " " + extra : ""}/>`;

/** Cel-shaded path: shadow base, lit colour offset toward the light, rim, outline. */
export const cp = (p: Pen, d: string, c: string, k = 8, rim?: string): string =>
  cel({ id: p.id("c"), d, fill: c, light: p.light, k, line: SET_LINE, lineWidth: p.lw, shadow: dark(c, 0.22), rim });

/** A stroke-only line in a colour (details, hatching). */
export const ln = (d: string, c: string, w: number, op = 1): string =>
  `<path d="${d}" fill="none" stroke="${c}" stroke-width="${n(w)}" stroke-linecap="round" stroke-linejoin="round"${op < 1 ? ` opacity="${op}"` : ""}/>`;

/** An inked line: outline colour under a coloured core (rods, pipes, handles). */
export const rod = (p: Pen, d: string, c: string, w: number): string =>
  ln(d, SET_LINE, w + p.lw * 2) + ln(d, c, w);

/** Drop shadow behind a wall piece, cast away from the light. */
export const wallShadow = (p: Pen, d: string, k = 0.22): string =>
  `<path d="${d}" fill="${SHADE}" opacity="${k}" transform="translate(${n(-p.light * 7)},11)"/>`;

/** Soft contact shadow on the floor under a standing piece (origin at its base). */
export const floorShadow = (w: number, k = 0.24): string =>
  `<ellipse cx="0" cy="2" rx="${n(w * 0.56)}" ry="${n(Math.max(8, w * 0.045))}" fill="${SHADE}" opacity="${k}"/>`;

export const rectD = (x: number, y: number, w: number, h: number): string =>
  `M${n(x)},${n(y)} h${n(w)} v${n(h)} h${n(-w)} Z`;

export const roundD = (x: number, y: number, w: number, h: number, r: number): string => {
  const q = Math.min(r, w / 2, h / 2);
  return `M${n(x + q)},${n(y)} H${n(x + w - q)} Q${n(x + w)},${n(y)} ${n(x + w)},${n(y + q)} V${n(y + h - q)} Q${n(x + w)},${n(y + h)} ${n(x + w - q)},${n(y + h)} H${n(x + q)} Q${n(x)},${n(y + h)} ${n(x)},${n(y + h - q)} V${n(y + q)} Q${n(x)},${n(y)} ${n(x + q)},${n(y)} Z`;
};

/** Pointed leaf from the origin upward, rotated by a degrees (the style frame's leaves). */
export function leaf(p: Pen, a: number, l: number, w: number, c: string): string {
  return (
    `<g transform="rotate(${n(a)})"><path d="M0,0 C${n(-w)},${n(-l * 0.35)} ${n(-w * 0.8)},${n(-l * 0.85)} 0,${n(-l)} C${n(w * 0.8)},${n(-l * 0.85)} ${n(w)},${n(-l * 0.35)} 0,0 Z" fill="${c}" ${p.so}/>` +
    ln(`M0,-6 V${n(-l + 14)}`, dark(c, 0.3), Math.max(2, w * 0.06)) +
    ln(`M${n(-w * 0.45)},${n(-l * 0.5)} Q${n(-w * 0.2)},${n(-l * 0.8)} 0,${n(-l + 10)}`, lite(c, 0.4), Math.max(2.5, w * 0.08), 0.6) +
    `</g>`
  );
}

/** Rounded cloud-like blob path (crowns, bushes) through a ring of bumps. */
export function blobD(cx: number, cy: number, rx: number, ry: number, bumps: number, flatBottom: boolean, seed: () => number): string {
  const pts: [number, number][] = [];
  const start = flatBottom ? -Math.PI * 0.12 : 0;
  const end = flatBottom ? Math.PI * 1.12 : Math.PI * 2;
  // walk the top arc from right to left (SVG angles: y down, so negative sin is up)
  for (let i = 0; i <= bumps; i++) {
    const t = start + ((end - start) * i) / bumps;
    const j = 1 + (seed() - 0.5) * 0.08;
    pts.push([cx + Math.cos(t) * rx * j, cy - Math.sin(t) * ry * j]);
  }
  let d = `M${n(pts[0][0])},${n(pts[0][1])}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    // bulge outward from the centre
    const ox = mx - cx;
    const oy = my - cy;
    const L = Math.hypot(ox, oy) || 1;
    const bulge = Math.hypot(x1 - x0, y1 - y0) * 0.42;
    d += ` Q${n(mx + (ox / L) * bulge)},${n(my + (oy / L) * bulge)} ${n(x1)},${n(y1)}`;
  }
  if (flatBottom) {
    const yb = cy + ry * 0.55;
    d += ` Q${n(pts[pts.length - 1][0] - rx * 0.08)},${n(yb)} ${n(cx - rx * 0.4)},${n(yb)} H${n(cx + rx * 0.4)} Q${n(pts[0][0] + rx * 0.08)},${n(yb)} ${n(pts[0][0])},${n(pts[0][1])}`;
  }
  return d + " Z";
}
