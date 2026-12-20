/**
 * Plain-language timeline rows from a scene's clips. Pure: no React, no store.
 * Motion labels come from MOTION_CATALOG; other verbs have fixed plain words.
 */
import { MOTION_CATALOG } from "@/engine/catalog";
import { memberIndex } from "@/engine/kit";
import type { Clip, SceneActor } from "@/engine/types";
import type { CastColor, CastItem, Note, PlaceSpec, SceneDoc } from "./contract";

const VERB_WORDS: Record<string, string> = {
  enter: "walks in",
  exit: "walks out",
  move: "walks over",
  face: "turns",
  hold: "carries",
  give: "hands over",
  wait: "waits",
};

/** Emotes are the face only: they read as the feeling. "neutral" is the face settling back, no block. */
const EMOTE_WORDS: Record<string, string> = { surprise: "surprised", joy: "happy", sad: "sad", anger: "angry" };

/** The feet line actors stand on when they have no y (engine kit GROUND_Y). */
const FEET_Y = 924;
/** A prop resting this far above the feet line is on something, not on the floor. */
const RAISED = 40;

/** Words for a prop actor's own clips, by entrance or exit style. */
const PROP_IN: Record<string, string> = { pop: "pops in", slide: "slides in", drop: "drops in", fade: "fades in" };
const PROP_OUT: Record<string, string> = { pop: "pops out", slide: "slides out", drop: "drops out", fade: "fades out" };

/** The words for a prop actor's clip, or null for instant clips. */
export function propClipLabel(clip: Clip): string | null {
  const p = clip.params ?? {};
  const style = typeof p.style === "string" ? p.style : "pop";
  if (clip.verb === "enter") return PROP_IN[style] ?? "appears";
  if (clip.verb === "exit") return PROP_OUT[style] ?? "goes";
  if (clip.verb === "move") return "moves";
  if (clip.verb === "do" || clip.verb === "wait") return clipLabel(clip);
  return null;
}

type Span = [number, number];

/** `spans` with every part covered by `cover` removed. */
function subtract(spans: Span[], cover: Span[]): Span[] {
  let out = spans;
  for (const [c0, c1] of cover) {
    out = out.flatMap(([a, z]): Span[] => {
      if (c1 <= a || c0 >= z) return [[a, z]];
      const r: Span[] = [];
      if (c0 > a) r.push([a, c0]);
      if (c1 < z) r.push([c1, z]);
      return r;
    });
  }
  return out.filter(([a, z]) => z - a >= 0.25);
}

/**
 * Where a prop rests when nobody holds it: "on the floor" at the feet line; raised, "on the <piece>"
 * when a standing piece of the scene's place is under it, otherwise "set down".
 */
function restLabel(actor: SceneActor, place: PlaceSpec | undefined): string {
  if (actor.y === undefined || actor.y >= FEET_Y - RAISED) return "on the floor";
  const x = actor.x;
  if (place && x !== undefined) {
    const under = place.pieces
      .filter((pc) => pc.plane === "floor" && Math.abs(pc.x - x) <= 150 * (pc.scale ?? 1))
      .sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0];
    if (under?.label) return `on the ${under.label.toLowerCase()}`;
  }
  return "set down";
}

/** A prop actor's row: its own entrances and motions, when someone carries it, and where it rests otherwise. */
function propBlocks(scene: SceneDoc, actorId: string, changed: ReadonlySet<string>, rest = "on the floor"): Block[] {
  const own = scene.clips.filter((c) => c.actor === actorId);
  const blocks: Block[] = [];
  for (const c of own) {
    const label = propClipLabel(c);
    if (label && c.t1 > c.t0) blocks.push({ key: c.id, clipId: c.id, t0: c.t0, t1: c.t1, label, changed: changed.has(c.id) });
  }
  // Carried: from a character's hold on it until that character lets go, exits or picks up something else.
  const carried: Block[] = [];
  let goneAt = scene.duration;
  for (const h of scene.clips) {
    if (h.verb !== "hold" && h.verb !== "set") continue;
    if ((h.params ?? {}).prop !== actorId) continue;
    const ends = scene.clips.filter(
      (o) => o.actor === h.actor && o.t0 > h.t0 && (o.verb === "exit" || ((o.verb === "hold" || o.verb === "set") && "prop" in (o.params ?? {}))),
    );
    const end = ends.sort((x, y) => x.t0 - y.t0)[0];
    // Carried off stage: it leaves with whoever holds it.
    const t1 = !end ? scene.duration : end.verb === "exit" ? end.t1 : end.t0;
    if (end?.verb === "exit") goneAt = Math.min(goneAt, end.t1);
    if (t1 > h.t0) carried.push({ key: `${h.id}>carried`, clipId: h.id, t0: h.t0, t1, label: "carried", changed: changed.has(h.id) });
  }
  const enter = own.find((c) => c.verb === "enter");
  const exit = own.find((c) => c.verb === "exit");
  const visible: Span = [enter ? enter.t1 : 0, Math.min(exit ? exit.t0 : scene.duration, goneAt)];
  const taken: Span[] = [...blocks, ...carried].map((b) => [b.t0, b.t1]);
  const floor = subtract([visible], taken).map(
    ([a, z], i): Block => ({ key: `${actorId}>floor${i}`, clipId: enter?.id ?? `${actorId}>floor`, t0: a, t1: z, label: rest, changed: false }),
  );
  return [...blocks, ...subtract(carried.map((b) => [b.t0, b.t1]), blocks.map((b) => [b.t0, b.t1])).flatMap(([a, z], i) => {
    const src = carried.find((c) => c.t0 <= a + 1e-6 && c.t1 >= z - 1e-6) ?? carried[0];
    return [{ ...src, key: `${src.key}${i}`, t0: a, t1: z }];
  }), ...floor].sort((x, y) => x.t0 - y.t0);
}

/** The words a clip shows on the timeline, or null for instant clips that have no block. */
export function clipLabel(clip: Clip): string | null {
  const p = clip.params ?? {};
  switch (clip.verb) {
    case "do": {
      const id = typeof p.motion === "string" ? p.motion : "";
      const info = MOTION_CATALOG.find((m) => m.id === id);
      return info?.label ?? (id ? id.replace(/[-_]/g, " ") : "moves");
    }
    case "emote": {
      const e = typeof p.emotion === "string" ? p.emotion.trim().toLowerCase() : "";
      if (!e || e === "neutral") return null;
      return EMOTE_WORDS[e] ?? e.replace(/[-_]/g, " ");
    }
    case "set":
      return null;
    default:
      return VERB_WORDS[clip.verb] ?? clip.verb;
  }
}

export interface Block {
  /** Unique within a track (a held prop can show as several pieces). */
  key: string;
  clipId: string;
  t0: number;
  t1: number;
  label: string;
  changed: boolean;
  /** A face-only clip (emote): drawn lighter, on its own sub-row under the body. */
  face?: boolean;
}

export interface Track {
  actorId: string;
  castId: string;
  name: string;
  color: CastColor | null;
  blocks: Block[];
}

/** "Quick hands" with three actors becomes "Quick hand 1", "Quick hand 2", ... */
export function actorNames(scene: Pick<SceneDoc, "actors">, cast: CastItem[]): Record<string, string> {
  const byRig = new Map<string, string[]>();
  for (const a of scene.actors) byRig.set(a.rig, [...(byRig.get(a.rig) ?? []), a.id]);
  const out: Record<string, string> = {};
  for (const [rig, ids] of byRig) {
    const item = cast.find((c) => c.id === rig);
    const name = item?.name ?? rig;
    const group = ids.length > 1 || (item?.kind === "character" && (item.count ?? 1) > 1);
    if (!group) out[ids[0]] = name;
    else {
      // Numbered as the film draws them: member n is the same person in every scene.
      const one = /[^s]s$/i.test(name) ? name.slice(0, -1) : name;
      for (const id of ids) out[id] = `${one} ${memberIndex(id, rig, ids) + 1}`;
    }
  }
  return out;
}

export function buildTracks(scene: SceneDoc, cast: CastItem[], changed: ReadonlySet<string> = new Set()): Track[] {
  const names = actorNames(scene, cast);
  const placeItem = scene.place ? cast.find((c) => c.id === scene.place) : undefined;
  const place = placeItem?.kind === "place" ? placeItem.spec : undefined;
  return scene.actors.map((a) => {
    const item = cast.find((c) => c.id === a.rig);
    if (item && item.kind !== "character") {
      return { actorId: a.id, castId: a.rig, name: names[a.id] ?? a.id, color: item.color ?? null, blocks: propBlocks(scene, a.id, changed, restLabel(a, place)) };
    }
    const blocks: Block[] = [];
    const own = scene.clips.filter((c) => c.actor === a.id);
    for (const c of own) {
      const label = clipLabel(c);
      let t1 = c.t1;
      // Holding is a state: it lasts until the actor hands over, picks up something else, or the scene ends.
      if (c.verb === "hold") {
        const next = own.filter((o) => o !== c && o.t0 > c.t0 && (o.verb === "give" || o.verb === "hold" || o.verb === "exit"));
        t1 = next.length ? Math.min(...next.map((o) => o.t0)) : scene.duration;
      }
      if (!label || !(t1 > c.t0)) continue;
      blocks.push({ key: c.id, clipId: c.id, t0: c.t0, t1, label, changed: changed.has(c.id), ...(c.verb === "emote" ? { face: true } : {}) });
    }
    // A held prop shows in the gaps between the actor's other actions, so the row reads as one chain.
    const holds = blocks.filter((b) => own.find((c) => c.id === b.clipId)?.verb === "hold");
    const rest = blocks.filter((b) => !holds.includes(b));
    const body = rest.filter((b) => !b.face);
    blocks.length = 0;
    blocks.push(...rest);
    for (const h of holds) {
      let pieces: [number, number][] = [[h.t0, h.t1]];
      for (const r of body) {
        pieces = pieces.flatMap(([a, z]) => {
          if (r.t1 <= a || r.t0 >= z) return [[a, z] as [number, number]];
          const out: [number, number][] = [];
          if (r.t0 > a) out.push([a, r.t0]);
          if (r.t1 < z) out.push([r.t1, z]);
          return out;
        });
      }
      pieces
        .filter(([a, z]) => z - a >= 0.25)
        .forEach(([a, z], i) => blocks.push({ ...h, key: `${h.clipId}#${i}`, t0: a, t1: z }));
    }
    blocks.sort((x, y) => x.t0 - y.t0);
    return { actorId: a.id, castId: a.rig, name: names[a.id] ?? a.id, color: item?.color ?? null, blocks };
  });
}

/** Clip ids in `scene` touched by the note's changes that are still applied. */
export function changedClipIds(note: Note | undefined, scene: SceneDoc): Set<string> {
  const out = new Set<string>();
  if (!note) return out;
  for (const ch of note.changes) {
    if (note.undone.includes(ch.id)) continue;
    for (const op of ch.ops) {
      if (op.target.kind !== "scene" || op.target.id !== scene.id) continue;
      const m = /^\/clips\/(\d+|-)(?:\/|$)/.exec(op.path);
      if (!m) continue;
      if (m[1] === "-") {
        const v = op.value as Clip | undefined;
        if (v?.id) out.add(v.id);
      } else {
        const clip = scene.clips[Number(m[1])];
        if (clip) out.add(clip.id);
      }
      const v = op.value as Partial<Clip> | undefined;
      if (v && typeof v === "object" && typeof v.id === "string") out.add(v.id);
    }
  }
  return out;
}

/** m:ss for the transport and the ruler. */
export function formatTime(t: number): string {
  const s = Math.max(0, Math.floor(t + 1e-6));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Ruler ticks: whole seconds, thinned so labels never collide. */
export function rulerTicks(duration: number, widthPx: number): number[] {
  const minGap = 56;
  const steps = [1, 2, 5, 10, 15, 30, 60];
  const step = steps.find((s) => (widthPx / Math.max(duration, 0.001)) * s >= minGap) ?? 60;
  const out: number[] = [];
  for (let t = 0; t < duration - 1e-6; t += step) out.push(t);
  return out;
}
