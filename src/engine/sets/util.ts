/**
 * Small pure helpers for the set library: hashing, a seeded generator, the bleed
 * rectangle, emissive colours and the time tint.
 */
import { mix, n } from "../look/ink";

/** Every plane covers at least this rectangle (600+ px beyond the stage on every side). */
export const BLEED = { x0: -680, y0: -680, x1: 2600, y1: 1760 } as const;
export const BW = BLEED.x1 - BLEED.x0;
export const BH = BLEED.y1 - BLEED.y0;

/** FNV-1a, 32 bit, as base 36. */
export function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** Mulberry32: a seeded generator in [0, 1). */
export function rng(seed: string | number): () => number {
  let a = typeof seed === "number" ? seed >>> 0 : parseInt(hash(seed), 36) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * An emissive colour: written "@RRGGBB" so the time tint skips it (lamps, lit windows,
 * screens keep their glow at night). `finishColors` turns it back into "#RRGGBB".
 */
export const E = (c: string): string => "@" + c.slice(1);

const HEX = /#([0-9a-fA-F]{6})\b/g;
const EMIT = /@([0-9a-fA-F]{6})\b/g;

/** Tint every plain colour toward `to` by k, then restore emissive colours. */
export function finishColors(svg: string, to: string | null, k: number): string {
  const out = to && k > 0 ? svg.replace(HEX, (m) => mix(m, to, k)) : svg;
  return out.replace(EMIT, "#$1");
}

export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
export const num = (v: unknown, d: number): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
export const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);

/** Attribute string for a rectangle. */
export const r4 = (x: number, y: number, w: number, h: number): string =>
  `x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"`;
