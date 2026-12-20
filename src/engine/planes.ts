/**
 * The planes of a scene (film look v5), for the layers list and the stage's plane controls.
 * Back to front: sky, far, mid, wall, floor, cast, front, light, captions, finish.
 */
import type { Scene, SceneLayer } from "./types";

export const PLANE_ORDER = ["sky", "far", "mid", "wall", "floor", "cast", "front", "light", "captions", "finish"] as const;
export type StagePlane = (typeof PLANE_ORDER)[number];

const LABEL: Record<StagePlane, string> = {
  sky: "Sky",
  far: "Far",
  mid: "Middle",
  wall: "Wall",
  floor: "Floor",
  cast: "Cast",
  front: "Front",
  light: "Light",
  captions: "Captions",
  finish: "Finish",
};

/** The plane a layer belongs to (layers of the old flat set have none: wall and shape are "wall"). */
export function planeOf(l: SceneLayer): StagePlane {
  if (l.plane) return l.plane;
  if (l.front) return "front";
  return l.id === "set.floor" ? "floor" : "wall";
}

/** Drawn after the cast. */
export const isFrontLayer = (l: SceneLayer) => !!l.front || planeOf(l) === "front" || planeOf(l) === "light";

/**
 * The planes a scene has, front to back, with their pieces: set pieces for layer planes, actors
 * for "cast" (front and back rows) and fore-row actors for "front". Always includes "captions"
 * and "cast"; leaves out "finish".
 */
export function scenePlanes(scene: Scene): { id: string; label: string; pieces: { id: string; label: string }[] }[] {
  const out = new Map<StagePlane, { id: string; label: string; pieces: { id: string; label: string }[] }>();
  const get = (p: StagePlane) => {
    let e = out.get(p);
    if (!e) out.set(p, (e = { id: p, label: LABEL[p], pieces: [] }));
    return e;
  };
  for (const l of scene.layers) {
    const e = get(planeOf(l));
    for (const pc of l.pieces ?? []) if (!e.pieces.some((x) => x.id === pc.id)) e.pieces.push({ id: pc.id, label: pc.label });
  }
  const cast = get("cast");
  for (const a of scene.actors) {
    const e = a.row === "fore" ? get("front") : cast;
    e.pieces.push({ id: a.id, label: a.id });
  }
  get("captions");
  return [...PLANE_ORDER]
    .reverse()
    .filter((p) => p !== "finish" && out.has(p))
    .map((p) => out.get(p)!);
}
