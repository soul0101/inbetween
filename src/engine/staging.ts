/**
 * Deterministic staging fixes applied before a scene is played, so a model-written scene
 * reads as composed: characters who stand at the same time keep a clear gap between them
 * and from floor props they do not handle, and a give happens within arm's reach.
 *
 * Works on "marks": the spans of time an actor stands at one x (its start position, or the
 * end of an enter, move or set). Marks that overlap in time are relaxed pairwise; only x
 * values are changed, written back to `actor.x` or the clip's `params.x`.
 */
import { KIT_SCALE } from "./kit/house";
import type { Clip, Prop, Rig, Scene, SceneActor } from "./types";
import { STAGE } from "./types";

/** Craft numbers, in character units. */
export const SPACING = {
  /** Clear gap between two standing characters. */
  gap: 10,
  /** Centre distance for characters carrying the same thing together. */
  carry: 68,
  /** Clear gap between a character and a floor prop it does not touch. */
  propGap: 8,
  /** Centre distance for a give (both reach out about 66 units). */
  give: { min: 112, max: 136 },
  iterations: 80,
};

interface Mark {
  actor: string;
  prop: boolean;
  x: number;
  t0: number;
  t1: number;
  /** Where the x came from: the actor's own x, or a clip's params.x. */
  ref: { kind: "actor" } | { kind: "clip"; clip: Clip };
  /** Half width in stage px, and the actor's stage scale. */
  half: number;
  s: number;
  /** Depth row: rows are spaced separately, so a back-row actor can stand in a front-row gap. */
  row: "front" | "back";
}

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

function marksFor(scene: Scene, a: SceneActor, rigs: Record<string, Rig>, props: Record<string, Prop>): Mark[] {
  const prop = props[a.rig];
  const rig = rigs[a.rig];
  // The fore row stands on the foreground plane, outside the cast's spacing.
  if ((!prop && !rig) || a.row === "fore") return [];
  const s = (a.scale ?? 1) * (a.row === "back" ? 0.86 : 1) * (prop ? (prop.scale ?? 1) * KIT_SCALE : (rig.scale ?? 1));
  const half = prop ? (prop.bounds.w / 2) * s : (rig.bounds.w / 2) * s;
  const clips = scene.clips.filter((c) => c.actor === a.id).sort((p, q) => p.t0 - q.t0);
  const out: Mark[] = [];
  let open: Omit<Mark, "t1"> | null = null;
  const close = (t: number) => {
    if (open && t - open.t0 > 0.05) out.push({ ...open, t1: t });
    open = null;
  };
  const start = (x: number, t: number, ref: Mark["ref"]) => {
    open = { actor: a.id, prop: !!prop, x, t0: t, ref, half, s, row: a.row === "back" ? "back" : "front" };
  };
  const firstEnter = clips.find((c) => c.verb === "enter");
  if (a.x !== undefined) start(a.x, 0, { kind: "actor" });
  else if (!firstEnter) start(STAGE.width / 2, 0, { kind: "actor" });
  for (const c of clips) {
    const x = num(c.params?.x);
    switch (c.verb) {
      case "enter": {
        close(c.t0);
        const instant = prop && c.params?.style !== "slide";
        start(x ?? STAGE.width / 2, instant ? c.t0 : c.t1, { kind: "clip", clip: c });
        break;
      }
      case "move":
        close(c.t0);
        if (x !== undefined) start(x, c.t1, { kind: "clip", clip: c });
        break;
      case "set":
        if (x !== undefined) {
          close(c.t0);
          start(x, c.t0, { kind: "clip", clip: c });
        }
        break;
      case "exit":
        close(c.t0);
        break;
      default:
        break;
    }
  }
  close(scene.duration);
  // A floor prop stops being an obstacle once someone picks it up.
  if (prop) {
    const firstHold = scene.clips.filter((c) => (c.verb === "hold" || c.verb === "set") && c.params?.prop === a.id).reduce((m, c) => Math.min(m, c.t0), Infinity);
    return out.filter((m) => m.t0 < firstHold).map((m) => ({ ...m, t1: Math.min(m.t1, firstHold) }));
  }
  return out;
}

const overlap = (a: Mark, b: Mark) => Math.min(a.t1, b.t1) - Math.max(a.t0, b.t0) > 0.1;

/**
 * Returns a copy of the scene with actors spaced (see the module comment). Pure; scenes
 * that need nothing come back unchanged (same object).
 */
export function spaceActors(scene: Scene, rigs: Record<string, Rig>): Scene {
  const props = scene.props ?? {};
  const marks = scene.actors.flatMap((a) => marksFor(scene, a, rigs, props));
  if (marks.length < 2) return scene;

  // Who handles which prop actor, and when (carriers of the same thing may stand close).
  const holds = scene.clips.filter((c) => c.verb === "hold" && typeof c.params?.prop === "string");
  const handles = (actor: string, propActor: string) => holds.some((c) => c.actor === actor && c.params?.prop === propActor);
  const carryTogether = (a: Mark, b: Mark) =>
    holds.some((c) => c.actor === a.actor && holds.some((d) => d.actor === b.actor && d.params?.prop === c.params?.prop && Math.min(c.t1, d.t1) > Math.max(c.t0, d.t0)));
  const gives = scene.clips.filter((c) => c.verb === "give" && typeof c.params?.to === "string");

  interface Pair {
    a: number;
    b: number;
    min: number;
    max: number;
  }
  const pairs: Pair[] = [];
  for (let i = 0; i < marks.length; i++) {
    for (let j = i + 1; j < marks.length; j++) {
      const a = marks[i];
      const b = marks[j];
      if (a.actor === b.actor || (a.prop && b.prop) || !overlap(a, b)) continue;
      const s = Math.max(a.s, b.s);
      const sameRow = a.row === b.row;
      if (a.prop || b.prop) {
        if (!sameRow) continue;
        const [c, p] = a.prop ? [b, a] : [a, b];
        if (handles(c.actor, p.actor)) continue;
        pairs.push({ a: i, b: j, min: c.half * 0.55 + p.half + SPACING.propGap * c.s, max: Infinity });
        continue;
      }
      const give = gives.find(
        (g) =>
          ((g.actor === a.actor && g.params?.to === b.actor) || (g.actor === b.actor && g.params?.to === a.actor)) &&
          g.t0 >= Math.max(a.t0, b.t0) - 0.05 &&
          g.t1 <= Math.min(a.t1, b.t1) + 0.05,
      );
      if (give) pairs.push({ a: i, b: j, min: (sameRow ? SPACING.give.min : SPACING.give.min * 0.7) * s, max: SPACING.give.max * s });
      // Across rows: at least half a body apart, so the back row shows between the front row.
      else if (!sameRow) pairs.push({ a: i, b: j, min: (a.half + b.half) * 0.55, max: Infinity });
      else if (carryTogether(a, b)) pairs.push({ a: i, b: j, min: SPACING.carry * s, max: Infinity });
      else pairs.push({ a: i, b: j, min: a.half + b.half + SPACING.gap * s, max: Infinity });
    }
  }
  if (!pairs.length) return scene;

  const x = marks.map((m) => m.x);
  for (let it = 0; it < SPACING.iterations; it++) {
    let moved = false;
    for (const p of pairs) {
      const ma = marks[p.a];
      const mb = marks[p.b];
      let d = x[p.b] - x[p.a];
      const dir = d === 0 ? (p.a < p.b ? 1 : -1) : Math.sign(d);
      d = Math.abs(d);
      const err = d < p.min - 0.5 ? p.min - d : d > p.max + 0.5 ? p.max - d : 0;
      if (!err) continue;
      moved = true;
      // Props hold their place; characters share the correction.
      const wa = ma.prop ? 0 : mb.prop ? 1 : 0.5;
      const wb = 1 - wa;
      x[p.a] -= dir * err * wa;
      x[p.b] += dir * err * wb;
    }
    if (!moved) break;
  }

  const changed = new Map<Clip, number>();
  const actorX = new Map<string, number>();
  marks.forEach((m, i) => {
    const v = Math.round(Math.min(STAGE.width - 60, Math.max(60, x[i])));
    if (v === Math.round(m.x)) return;
    if (m.ref.kind === "actor") actorX.set(m.actor, v);
    else changed.set(m.ref.clip, v);
  });
  if (!changed.size && !actorX.size) return scene;
  return {
    ...scene,
    actors: scene.actors.map((a) => (actorX.has(a.id) ? { ...a, x: actorX.get(a.id) } : a)),
    clips: scene.clips.map((c): Clip => (changed.has(c) ? { ...c, params: { ...c.params, x: changed.get(c) } } : c)),
  };
}
