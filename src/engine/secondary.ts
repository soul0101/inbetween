/**
 * Secondary motion, owned by code: what a standing character does between the clips the scene gives
 * it, so nobody freezes while the story happens elsewhere. Engine-internal (never written into the
 * scene, never on the timeline) and a pure function of the scene.
 * - a listener leans and turns its head toward whoever acts (eyes follow through gaze);
 * - a small nod on a caption word that names it (or everyone);
 * - a reaction on the key word (the caption word spoken as the scene's key action lands): a start
 *   at a break or a shock, else a nod, each listener a little later than the last;
 * - otherwise a slow weight shift, alternating sides.
 * It only fills an actor's own gaps, with a margin on both sides, so it never fights a given clip.
 */
import { captionTiming } from "./captions";
import { getMotion } from "./motions";
import type { Clip } from "./types";

/** Ids of code-owned clips start with this. */
export const SECONDARY = "~2nd:";
export const isSecondary = (c: Pick<Clip, "id">) => c.id.startsWith(SECONDARY);

export const IDLE_FILL = {
  /** Gap kept to the actor's own clips, and between two fills. */
  margin: 0.1,
  between: 0.18,
  /** Shortest stretch worth filling. */
  min: 0.7,
  /** A lean toward the action lasts at most this long (then the figure shifts its weight). */
  attendMax: 2.2,
  shiftMax: 1.8,
  /** Played no faster than this. */
  maxSpeed: 1.5,
  nodAmplitude: 0.7,
  /** Fills end this long before the scene does (its final key pose holds still). */
  tail: 0.45,
} as const;

export interface SecondaryActor {
  id: string;
  /** The actor's own clips (with gives it receives), in scene time. */
  clips: Clip[];
  /** On stage and visible from..until. */
  from: number;
  until: number;
  xAt: (t: number) => number;
  facingAt: (t: number) => 1 | -1;
  /** Lower-case words that name it in a caption. */
  names: Set<string>;
}

const BODY = (c: Clip) => c.verb !== "emote" && c.verb !== "wait";
const EVERYONE = new Set(["everyone", "everybody", "all", "together", "they", "both", "crowd", "team", "whole"]);
const norm = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, "");
const r2 = (v: number) => Math.round(v * 100) / 100;

function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

/** Listeners react this long after the key word starts, each a little later (seeded). */
export const KEY_REACT = { after: 0.06, spread: 0.1, startle: 0.55, nod: 0.85 } as const;
/** Key actions that make listeners start; the others draw a nod. */
const STARTLING = new Set(["break", "react", "shake"]);

/** The scene's key action as the caller found it: who, when and what. */
export interface SecondaryKey {
  actor: string;
  t: number;
  motion: string;
}

/** Plans the fills for every character (props and front-row watchers are left out by the caller). */
export function planSecondary(actors: SecondaryActor[], scene: { duration: number; caption?: { text: string } }, key?: SecondaryKey | null): Clip[] {
  const out: Clip[] = [];
  const natural = (id: string) => getMotion("biped", id).duration;
  const text = scene.caption?.text?.trim();
  const tm = text ? captionTiming(text, scene.duration) : null;
  const words = tm ? tm.chunks.flat().map((w, i) => ({ w: norm(w), t: tm.starts[i] })) : [];
  // Who carries the story at t: another actor's body clip (not a face, not a turn).
  const acting = (self: SecondaryActor, t0: number, t1: number) => {
    let best: { a: SecondaryActor; end: number } | null = null;
    for (const o of actors) {
      if (o === self) continue;
      const c = o.clips.find((q) => BODY(q) && q.verb !== "face" && q.t0 < t1 && q.t1 > t0);
      if (!c || t0 < o.from - 0.2 || t0 > o.until) continue;
      if (!best || Math.abs(o.xAt(c.t0) - self.xAt(t0)) < Math.abs(best.a.xAt(t0) - self.xAt(t0))) best = { a: o, end: c.t1 };
    }
    return best;
  };
  // The next time someone else starts acting, after t0 and before t1.
  const next = (self: SecondaryActor, t0: number, t1: number) => {
    let best: { a: SecondaryActor; t: number; end: number } | null = null;
    for (const o of actors) {
      if (o === self) continue;
      for (const c of o.clips) if (BODY(c) && c.verb !== "face" && c.t0 > t0 && c.t0 < t1 && c.t0 >= o.from - 0.2 && (!best || c.t0 < best.t)) best = { a: o, t: c.t0, end: c.t1 };
    }
    return best;
  };

  for (const a of actors) {
    const own = a.clips.filter(BODY).sort((p, q) => p.t0 - q.t0);
    const until = Math.min(a.until, scene.duration - IDLE_FILL.tail);
    const gaps: [number, number][] = [];
    let from = a.from > 0 ? a.from + IDLE_FILL.margin : 0.05;
    for (const c of own) {
      if (c.t0 - IDLE_FILL.margin > from) gaps.push([from, Math.min(until, c.t0 - IDLE_FILL.margin)]);
      from = Math.max(from, c.t1 + IDLE_FILL.margin);
    }
    if (until > from) gaps.push([from, until]);

    let n = 0;
    // The key word: listeners react to it (carved out of the gap it falls in).
    if (key && key.actor !== a.id && words.length) {
      const w = words.find((q) => q.t >= key.t - 0.05) ?? words[words.length - 1];
      const startle = STARTLING.has(key.motion);
      const motion = startle ? "react" : "nod";
      const t0 = r2(Math.max(w.t, key.t) + KEY_REACT.after + KEY_REACT.spread * hash01(`${a.id}:key`));
      const d = natural(motion) * (startle ? 0.8 : 1);
      const gi = gaps.findIndex(([g0, g1]) => t0 >= g0 && t0 + d <= g1);
      if (gi >= 0) {
        const [g0, g1] = gaps[gi];
        out.push({ id: `${SECONDARY}${a.id}:${n++}`, actor: a.id, verb: "do", t0, t1: r2(t0 + d), params: { motion, speed: r2(natural(motion) / d), amplitude: startle ? KEY_REACT.startle : KEY_REACT.nod } });
        gaps.splice(gi, 1, [g0, t0 - IDLE_FILL.between], [t0 + d + IDLE_FILL.between, g1]);
      }
    }

    let last = "";
    let side = hash01(a.id) < 0.5;
    for (const [g0, g1] of gaps) {
      let t = g0;
      while (g1 - t >= IDLE_FILL.min) {
        const room = g1 - t;
        const word = words.find((w) => w.t >= t && w.t <= Math.min(t + 0.7, g1 - 0.9) && (a.names.has(w.w) || EVERYONE.has(w.w)));
        let other = acting(a, t, t + 0.6);
        // A shift ends as someone else starts acting, so the listener can turn to them.
        const soon = other ? null : next(a, t + 0.6, g1);
        let shift = Math.min(IDLE_FILL.shiftMax * 1.15, room, soon ? soon.t - t - IDLE_FILL.between : Infinity);
        if (shift < IDLE_FILL.min && soon && !word) other = { a: soon.a, end: soon.end };
        let clip: Clip;
        if (word && last !== "nod") {
          const t0 = Math.max(t, word.t - 0.05);
          const d = Math.min(natural("nod"), g1 - t0);
          if (d < 0.8) break;
          clip = { id: "", actor: a.id, verb: "do", t0, t1: t0 + d, params: { motion: "nod", speed: natural("nod") / d, amplitude: IDLE_FILL.nodAmplitude } };
          last = "nod";
        } else if (other && last !== "attend") {
          const d = Math.min(IDLE_FILL.attendMax, room, Math.max(1, other.end - t + 0.3));
          const toward = Math.sign(other.a.xAt(t) - a.xAt(t)) || 1;
          clip = { id: "", actor: a.id, verb: "do", t0: t, t1: t + d, params: { motion: "idle.attend", mirror: toward !== a.facingAt(t) } };
          last = "attend";
        } else {
          if (shift < IDLE_FILL.min) shift = Math.min(IDLE_FILL.shiftMax * 1.15, room);
          const d = shift;
          if (d < IDLE_FILL.min) break;
          const nat = natural("idle.shift");
          clip = { id: "", actor: a.id, verb: "do", t0: t, t1: t + d, params: { motion: "idle.shift", speed: Math.min(IDLE_FILL.maxSpeed, nat / d), mirror: side } };
          side = !side;
          last = "shift";
        }
        clip.id = `${SECONDARY}${a.id}:${n++}`;
        clip.t0 = r2(clip.t0);
        clip.t1 = r2(clip.t1);
        if (clip.params?.speed !== undefined) clip.params.speed = r2(Math.max(0.5, Number(clip.params.speed)));
        out.push(clip);
        t = clip.t1 + IDLE_FILL.between;
      }
    }
  }
  return out;
}
