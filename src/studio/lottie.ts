/**
 * Lottie imports, drawn by lottie-web's SVG renderer and handed to the stage as plain SVG
 * markup for one frame. The frame comes from scene time, so the same t always shows the same
 * picture (player, thumbnails and the exported file alike). lottie-web is loaded only when a
 * project contains a Lottie import.
 */
import { useEffect, useSyncExternalStore } from "react";
import type { Prop } from "@/engine/types";
import type { CastItem, ImportItem } from "./contract";

type LottieLib = (typeof import("lottie-web/build/player/lottie_svg"))["default"];
type Anim = ReturnType<LottieLib["loadAnimation"]>;

let lib: LottieLib | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

export const isLottie = (c: CastItem): c is ImportItem & { lottie: object } =>
  c.kind === "import" && c.format === "lottie" && typeof c.lottie === "object" && c.lottie !== null;

export const hasLottie = (cast: CastItem[]) => cast.some(isLottie);

/** Loads lottie-web once. Resolves when frames can be drawn. */
export function loadLottie(): Promise<void> {
  if (lib) return Promise.resolve();
  if (typeof window === "undefined") return Promise.resolve();
  loading ??= import("lottie-web/build/player/lottie_svg").then((m) => {
    lib = m.default;
    for (const l of listeners) l();
  });
  return loading;
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** True once lottie-web is ready; starts loading it when the cast has a Lottie import. */
export function useLottie(cast: CastItem[]): boolean {
  const need = hasLottie(cast);
  useEffect(() => {
    if (need) void loadLottie();
  }, [need]);
  return useSyncExternalStore(subscribe, () => lib !== null, () => false);
}

interface Player {
  anim: Anim;
  host: HTMLDivElement;
  w: number;
  h: number;
  frames: Map<number, string>;
}

const players = new WeakMap<object, Player>();
const MAX_CACHED = 400;

function player(item: ImportItem & { lottie: object }): Player | null {
  if (!lib || typeof document === "undefined") return null;
  const hit = players.get(item.lottie);
  if (hit) return hit;
  const data = structuredClone(item.lottie) as { w?: number; h?: number };
  const host = document.createElement("div");
  const anim = lib.loadAnimation({ container: host, renderer: "svg", loop: true, autoplay: false, animationData: data });
  const p: Player = { anim, host, w: Number(data.w) || 1, h: Number(data.h) || 1, frames: new Map() };
  players.set(item.lottie, p);
  return p;
}

/** Duration of one loop in seconds, or 0 when unknown. */
export function lottieDuration(item: CastItem): number {
  if (!isLottie(item)) return 0;
  const p = player(item);
  if (!p) return 0;
  return p.anim.totalFrames / (p.anim.frameRate || 30);
}

/**
 * The SVG markup for the import at time t (seconds, looping), in the import's own box
 * (0..spec.width, 0..spec.height). Null until lottie-web has loaded.
 */
export function lottieMarkup(item: CastItem, t: number): string | null {
  if (!isLottie(item)) return null;
  const p = player(item);
  if (!p) return null;
  const total = Math.max(1, Math.floor(p.anim.totalFrames));
  const fr = p.anim.frameRate || 30;
  const frame = ((Math.floor(Math.max(0, t) * fr) % total) + total) % total;
  const cached = p.frames.get(frame);
  if (cached !== undefined) return cached;
  p.anim.goToAndStop(frame, true);
  const svg = p.host.querySelector("svg");
  if (!svg) return null;
  const w = item.spec?.width ?? p.w;
  const h = item.spec?.height ?? p.h;
  const markup = `<g transform="scale(${w / p.w} ${h / p.h})">${svg.innerHTML}</g>`;
  if (p.frames.size >= MAX_CACHED) p.frames.clear();
  p.frames.set(frame, markup);
  return markup;
}

/** The composed props with every Lottie import replaced by its frame at time t. */
export function lottieProps(props: Record<string, Prop> | undefined, cast: CastItem[], t: number): Record<string, Prop> | undefined {
  if (!props || !lib) return props;
  let out: Record<string, Prop> | undefined;
  for (const c of cast) {
    const prop = props[c.id];
    if (!prop || !isLottie(c)) continue;
    const markup = lottieMarkup(c, t);
    if (!markup) continue;
    out ??= { ...props };
    out[c.id] = { ...prop, svg: `<g transform="translate(${prop.bounds.x} ${prop.bounds.y})">${markup}</g>` };
  }
  return out ?? props;
}
