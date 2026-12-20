/**
 * Turns the studio's documents into what the engine plays. Signature of composeScene is frozen.
 *
 * Scale: rigs carry `scale = STAGE_UNIT_SCALE` (2.6) and prop actors get the same base, so a
 * scene actor's own `scale` stays relative (default 1). Props are drawn in character units.
 */
import { buildProp, buildRig, buildSet, GROUND_Y, memberIndex, memberRigId, memberSpec } from "@/engine/kit";
import { buildPlace } from "@/engine/sets";
import { guardPropSizes, setWindow } from "@/engine/scene";
import { spaceActors } from "@/engine/staging";
import type { Prop, Rig, Scene, SceneLayer, SceneLook } from "@/engine/types";
import type { CastItem, SceneDoc } from "./contract";

export { STAGE_UNIT_SCALE, GROUND_Y, FLOOR_Y } from "@/engine/kit";

/** Rigs per character spec and light (a scene's light decides the lit side and the rim). */
const rigCache = new WeakMap<object, Map<string, Rig>>();
const propCache = new WeakMap<object, Prop>();

function rigFor(c: Extract<CastItem, { kind: "character" }>, look?: SceneLook, member = 0): Rig | null {
  if (!c.spec) return null;
  const light = look?.light ?? -1;
  const key = `${c.id}|${c.name}|${light}|${look?.rim ?? ""}|${member}`;
  let byLight = rigCache.get(c.spec);
  if (!byLight) rigCache.set(c.spec, (byLight = new Map()));
  const hit = byLight.get(key);
  if (hit) return hit;
  const rig = buildRig(memberRigId(c.id, member), c.name, memberSpec(c.spec, c.id, member), { light, rim: look?.rim });
  byLight.set(key, rig);
  return rig;
}

const placeCache = new WeakMap<object, Map<string, { layers: SceneLayer[]; look: SceneLook }>>();

/** The scene's place, built for its time of day, when it names a place with a drawing. */
function placeFor(doc: SceneDoc, cast: CastItem[]): { layers: SceneLayer[]; look: SceneLook } | null {
  if (!doc.place) return null;
  const item = cast.find((c) => c.id === doc.place);
  if (!item || item.kind !== "place" || !item.spec) return null;
  let byTime = placeCache.get(item.spec);
  if (!byTime) placeCache.set(item.spec, (byTime = new Map()));
  const key = doc.time ?? "";
  let built = byTime.get(key);
  if (!built) {
    built = buildPlace(item.spec, doc.time ? { time: doc.time } : undefined);
    byTime.set(key, built);
  }
  return built;
}

function propFor(c: Extract<CastItem, { kind: "prop" | "import" }>): Prop | null {
  if (!c.spec) return null;
  const hit = propCache.get(c.spec);
  if (hit && hit.id === c.id) return hit;
  // Model-drawn props take the house outline; imported drawings stay as they are.
  const prop = buildProp(c.id, c.name, c.spec, { outline: c.kind === "prop" });
  propCache.set(c.spec, prop);
  return prop;
}

const composed = new WeakMap<SceneDoc, WeakMap<CastItem[], { scene: Scene; rigs: Record<string, Rig> }>>();

/**
 * Compose a scene: characters become rigs, props and SVG imports become props (usable as
 * actors or held), the SetSpec becomes the wall/shape/floor layers, the caption is passed on.
 * Actors whose cast item has no drawing yet are left out. Hand-held props are clamped to a
 * sensible size, and the set's shape is fitted inside the auto-framed view. Memoised per
 * (doc, cast) pair, so the framing pass runs once per edit.
 */
export function composeScene(doc: SceneDoc, cast: CastItem[]): { scene: Scene; rigs: Record<string, Rig> } {
  const hit = composed.get(doc)?.get(cast);
  if (hit) return hit;
  const rigs: Record<string, Rig> = {};
  const props: Record<string, Prop> = {};
  const place = placeFor(doc, cast);
  for (const c of cast) {
    if (c.kind === "character") {
      const r = rigFor(c, place?.look);
      if (r) rigs[c.id] = r;
    } else if (c.kind === "prop" || c.kind === "import") {
      const p = propFor(c);
      if (p) props[c.id] = p;
    }
  }
  const known = (id: string) => !!rigs[id] || !!props[id];
  // Members of a group (count > 1) are different people in the same outfit: each gets its own rig.
  const actors = doc.actors
    .filter((a) => known(a.rig))
    .map((a) => {
      const c = cast.find((q) => q.id === a.rig);
      if (c?.kind !== "character" || (c.count ?? 1) <= 1) return a;
      const i = memberIndex(a.id, c.id, doc.actors.filter((q) => q.rig === c.id).map((q) => q.id));
      if (i <= 0) return a;
      const id = memberRigId(c.id, i);
      if (!rigs[id]) {
        const r = rigFor(c, place?.look, i);
        if (r) rigs[id] = r;
      }
      return rigs[id] ? { ...a, rig: id } : a;
    });
  const ids = new Set(actors.map((a) => a.id));
  const draft: Scene = {
    id: doc.id,
    duration: doc.duration,
    groundY: GROUND_Y,
    layers: [],
    camera: doc.camera ?? [],
    actors,
    clips: doc.clips.filter((c) => ids.has(c.actor)),
    props,
    caption: doc.caption?.text ? { text: doc.caption.text, position: doc.caption.position } : undefined,
  };
  const sized: Scene = { ...draft, props: guardPropSizes(draft) };
  const scene: Scene = { ...spaceActors(sized, rigs) };
  if (place) {
    scene.layers = place.layers;
    scene.look = place.look;
  } else scene.layers = buildSet(doc.set, setWindow(scene, rigs));
  // A bottom caption never sits over a floor prop: such scenes caption at the top.
  const out = { scene, rigs };
  let byCast = composed.get(doc);
  if (!byCast) composed.set(doc, (byCast = new WeakMap()));
  byCast.set(cast, out);
  return out;
}

/* ------------------------------------------------------------------ */
/* Film timeline                                                       */
/* ------------------------------------------------------------------ */

export interface FilmEntry {
  id: string;
  index: number;
  /** Seconds from the start of the film. */
  start: number;
  end: number;
  duration: number;
}

export interface FilmTimeline {
  entries: FilmEntry[];
  total: number;
  /** Which scene plays at film time t, and the local time in it. */
  locate(t: number): { index: number; id: string; local: number } | null;
}

/** Scenes played back to back. */
export function filmTimeline(scenes: Pick<SceneDoc, "id" | "duration">[]): FilmTimeline {
  let at = 0;
  const entries = scenes.map((s, index) => {
    const duration = Math.max(0, Number.isFinite(s.duration) ? s.duration : 0);
    const e = { id: s.id, index, start: at, end: at + duration, duration };
    at += duration;
    return e;
  });
  const total = at;
  return { entries, total, locate: (t: number) => locate({ entries, total }, t) };
}

/** Scene index and local time for film time t (clamped to the film). */
export function locate(timeline: Pick<FilmTimeline, "entries" | "total">, t: number): { index: number; id: string; local: number } | null {
  const { entries } = timeline;
  if (!entries.length) return null;
  const tt = Math.min(Math.max(0, t), timeline.total);
  for (const e of entries) if (tt < e.end) return { index: e.index, id: e.id, local: tt - e.start };
  const last = entries[entries.length - 1];
  return { index: last.index, id: last.id, local: last.duration };
}
