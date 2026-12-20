/**
 * Surfaces in a place: where a small prop sits instead of on the bare floor (the top of a desk,
 * table, counter, stack of boxes or bench). Heights are the house set library's own, measured from
 * the drawers in src/engine/sets/pieces.ts; the base line and extent come from drawPiece boxes.
 */
import { KIT_SCALE } from "@/engine/kit";
import { drawPiece } from "@/engine/sets";
import type { PlaceSpec, SetPiece } from "@/engine/spec";
import type { CastItem } from "@/studio/contract";
import { isProp } from "./kinds";

/** A prop drawn shorter than this on stage (and not standing on its own, like a board on a stand) sits on a surface. */
export const SMALL_PROP_H = 150;

/** Per piece kind: the surface's height above the piece's base and its free spans (piece units, at scale 1). */
const TOPS: Partial<Record<SetPiece["kind"], { top: number; spans: [number, number][] }>> = {
  // monitor, mug and lamp stand on the desk: the middle stays free
  desk: { top: 176, spans: [[-70, 70]] },
  // cups and a vase in the middle: the rims are free
  table: { top: 180, spans: [[-118, -80], [80, 118]] },
  counter: { top: 230, spans: [[-120, 120]] },
  // the big box at the left, the low box at the right
  boxes: { top: 150, spans: [[-150, 20]] },
  bench: { top: 134, spans: [[-140, 140]] },
};

export interface Spot {
  piece: string;
  x: number;
  y: number;
  /** Free width around x. */
  room: number;
}

/** Free spots on the surfaces of a place, nearest the middle first. */
export function surfaceSpots(place: PlaceSpec | undefined): Spot[] {
  if (!place) return [];
  const out: Spot[] = [];
  for (const p of place.pieces) {
    const t = TOPS[p.kind];
    if (!t || p.plane !== "floor") continue;
    const k = p.scale ?? 1;
    let base: number;
    try {
      const b = drawPiece(p, { interior: place.kind === "interior" }).box;
      base = b.y + b.h;
    } catch {
      continue;
    }
    for (const [a, z] of t.spans) out.push({ piece: p.id, x: Math.round(p.x + ((a + z) / 2) * k), y: Math.round(base - t.top * k), room: Math.round((z - a) * k) });
  }
  return out.sort((p, q) => Math.abs(p.x - 960) - Math.abs(q.x - 960));
}

/** Stage height of a prop as drawn (the engine draws props KIT_SCALE times their units). */
export const propHeight = (c: CastItem | undefined): number => (isProp(c) && c.spec ? c.spec.height * (c.spec.scale ?? 1) * KIT_SCALE : Infinity);
/** Stage width of a prop as drawn. */
export const propWidth = (c: CastItem | undefined): number => (isProp(c) && c.spec ? Math.round(c.spec.width * (c.spec.scale ?? 1) * KIT_SCALE) : 60);

/** A small thing that is not held by hand to begin with: it belongs on a surface, not on the floorboards. */
export const sitsOnSurface = (c: CastItem | undefined): boolean => isProp(c) && propHeight(c) < SMALL_PROP_H;

/** Whether the cast has a small prop that needs a surface. */
export const castNeedsSurface = (cast: CastItem[]): boolean => cast.some(sitsOnSurface);

/** Assigns each prop a spot (several on one surface sit side by side); undefined when no room is left. */
export function seatProps(ids: { id: string; width: number }[], spots: Spot[]): Map<string, { x: number; y: number }> {
  const used = new Map<Spot, number>();
  const out = new Map<string, { x: number; y: number }>();
  for (const { id, width } of ids) {
    const spot = spots.find((s) => (used.get(s) ?? 0) + width <= Math.max(s.room, width));
    if (!spot) continue;
    const taken = used.get(spot) ?? 0;
    used.set(spot, taken + width + 12);
    out.set(id, { x: Math.round(spot.x - spot.room / 2 + taken + width / 2 + (taken === 0 && width >= spot.room ? (spot.room - width) / 2 : 0)), y: spot.y });
  }
  return out;
}
