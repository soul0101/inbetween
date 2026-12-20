/**
 * Blocking by code. The animation department chooses a blocking (who is on stage in each beat,
 * left to right, and what each one does); this module turns it into the engine's clips:
 * evenly spaced slots centred on the stage, entrances from the nearest side, facing toward whoever
 * is being acted at, a step in before handing something over, carriers gathered round what they
 * lift, every character on stage doing something in every beat, nobody idle for long, and a held
 * key pose at the end. The output is a raw scene for `repairScene`.
 */
import { MOTION_CATALOG, captionTiming } from "@/engine";
import { drawPiece } from "@/engine/sets";
import type { Clip, SceneActor } from "@/engine/types";
import type { CastItem, SceneDoc } from "@/studio/contract";
import type { Emotion } from "@/engine/spec";
import { AUDIENCE, MOTION_FACE, NEGATIVE, breakWords, emotionOf, lineFeeling, namedFeelings, speaks } from "./faces";
import { actingCast, isPlace, isProp } from "./kinds";
import { propWidth, seatProps, sitsOnSurface, surfaceSpots } from "./surfaces";
import { KEY_HOLD, MIN_GAP, SCENE_MAX, SCENE_MIN, STAGE_X, readSeconds, walkSeconds } from "./validate";

export const BEAT_KINDS = ["set-up", "action", "reaction", "hold"] as const;
export type BeatKind = (typeof BEAT_KINDS)[number];

/** What a character can do in a beat (catalog motions plus the staging actions code expands). */
export const ACTS = ["point", "present", "give", "lift", "pick-up", "putdown", "press", "write", "type", "cheer", "clap", "nod", "think", "shrug", "react", "wave", "talk", "jump", "emote", "exit"] as const;
export const PROP_ACTS = ["float", "pulse", "shake", "spin"] as const;

const ACT_SYN: Record<string, string> = {
  hand: "give", "hand-over": "give", "hands-over": "give", hands: "give", gives: "give", pass: "give", passes: "give", offer: "give", deliver: "give",
  show: "present", shows: "present", presents: "present", reveal: "present", unveil: "present", display: "present", pitch: "present",
  points: "point", indicate: "point", direct: "point", directs: "point", assign: "point", "point-at": "point",
  raise: "lift", "lift-up": "lift", "hold-up": "lift", carry: "lift", carries: "lift", lifts: "lift", hoist: "lift",
  pickup: "pick-up", "picks-up": "pick-up", grab: "pick-up", take: "take", takes: "take", receive: "take", receives: "take", accept: "take",
  celebrate: "cheer", cheers: "cheer", applaud: "clap", claps: "clap", agree: "nod", nods: "nod", listen: "nod", listens: "nod",
  ponder: "think", thinks: "think", wonder: "think", consider: "think", decide: "think", decides: "think", plan: "think",
  shrugs: "shrug", surprise: "react", surprised: "react", reacts: "react", startle: "react", gasp: "react",
  waves: "wave", greet: "wave", hello: "wave", talks: "talk", explain: "talk", explains: "talk", speak: "talk", says: "talk", tell: "talk", tells: "talk", ask: "talk", asks: "talk",
  presses: "press", push: "press", pushes: "press", tap: "press", taps: "press", click: "press", clicks: "press", launch: "press",
  draw: "write", draws: "write", sketch: "write", sketches: "write", writes: "write", scribble: "write", scribbles: "write", paint: "write", paints: "write",
  types: "type", code: "type", codes: "type", coding: "type", typing: "type", build: "type", builds: "type", program: "type",
  "put-down": "putdown", "puts-down": "putdown", "set-down": "putdown", "sets-down": "putdown", lower: "putdown", lowers: "putdown",
  jumps: "jump", hop: "jump", leave: "exit", leaves: "exit", exits: "exit", "walk-off": "exit",
  floats: "float", pulses: "pulse", glow: "pulse", glows: "pulse", shakes: "shake", wobble: "shake", spins: "spin", "pop-in": "pop",
};

const CENTRE = 960;
const OFF = { left: -140, right: 2060 } as const;
/** Characters in a shared carry stand this far apart round the load. */
const CARRY_GAP = 130;
/** A giver steps in to this distance from the receiver. */
const GIVE_REACH = 215;
const WALK_PACE = 0.75;
const IDLE_MAX = 1.5;
const FINAL_HOLD = 0.7;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const r2 = (v: number) => Math.round(v * 100) / 100;
const kebab = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

const motionInfo = (id: string) => MOTION_CATALOG.find((m) => m.id === id);
const natural = (id: string) => motionInfo(id)?.duration ?? 1.4;

/** Centre spacing between neighbours for this many on stage: 340 for two, down to 240. */
export function spacingFor(n: number): number {
  return Math.max(240, Math.min(340, 340 - (n - 2) * 25));
}

/** Stage x of each entity, centred on the stage; `widths` are the entities' own widths (carry groups). */
export function slotXs(widths: number[], min = 200, max = 1720): number[] {
  const n = widths.length;
  if (n === 0) return [];
  let s = spacingFor(n);
  const span = (sp: number) => widths.reduce((acc, w, i) => acc + (i ? sp + (widths[i - 1] + w) / 2 : 0), 0) + widths[0] / 2 + widths[n - 1] / 2;
  while (n > 1 && span(s) > max - min && s > 150) s -= 10;
  const total = span(s);
  // Centred on the stage, shifted only as far as needed to stay inside min..max.
  let x0 = CENTRE - total / 2;
  if (x0 + total > max) x0 = max - total;
  if (x0 < min) x0 = min;
  let x = x0 + widths[0] / 2;
  return widths.map((w, i) => {
    if (i) x += s + (widths[i - 1] + w) / 2;
    return Math.round(x);
  });
}

/**
 * Row centres when some entities stand fixed (a prop set down on the floor keeps its place): the
 * others fill the gaps between the fixed ones in order, each gap spaced on its own and clear of
 * the fixed entity by ROW_HALF; when a gap is too small its members move on to the next gap.
 */
export function slotsAround(widths: number[], fixed: Map<number, { x: number; w: number }>, min = 200, max = 1720, wide?: { min: number; max: number }): number[] {
  if (!fixed.size) return slotXs(widths, min, max);
  // Clear of the fixed ones first; then closer; then over the wider row; only then may a body
  // overlap a prop's edge.
  const half = ROW_HALF / 2;
  const tries: [number, number, number][] = [
    [min, max, ROW_HALF],
    ...(wide ? ([[wide.min, wide.max, ROW_HALF]] as [number, number, number][]) : []),
    [min, max, half],
    ...(wide ? ([[wide.min, wide.max, half]] as [number, number, number][]) : []),
    [wide?.min ?? min, wide?.max ?? max, 0],
    [wide?.min ?? min, wide?.max ?? max, -ROW_HALF],
  ];
  for (const [lo, hi, margin] of tries) {
    const r = around(widths, fixed, lo, hi, margin);
    if (r) return r;
  }
  return slotXs(widths, min, max);
}

function around(widths: number[], fixed: Map<number, { x: number; w: number }>, min: number, max: number, margin: number): number[] | undefined {
  const pts = [...fixed.values()].sort((p, q) => p.x - q.x);
  const segs: { from: number; to: number; members: number[] }[] = [];
  let from = min;
  for (const f of pts) {
    segs.push({ from, to: Math.min(max, f.x - f.w / 2 - margin), members: [] });
    from = Math.max(min, f.x + f.w / 2 + margin);
  }
  segs.push({ from, to: max, members: [] });
  const free = widths.map((_, i) => i).filter((i) => !fixed.has(i));
  const fits = (seg: { from: number; to: number }, ids: number[]) => seg.to >= seg.from && ids.reduce((a, i, k) => a + widths[i] + (k ? MIN_GAP : 0), 0) <= seg.to - seg.from;
  // Each free entity goes to the gap after the fixed ones before it in order, while it fits.
  const before = (i: number) => [...fixed.keys()].filter((k) => k < i).length;
  for (const i of free) segs[Math.min(segs.length - 1, before(i))].members.push(i);
  if (!segs.every((sg) => !sg.members.length || fits(sg, sg.members))) {
    // Too full where the order puts them: fill the gaps left to right, keeping the order.
    for (const sg of segs) sg.members = [];
    let k = 0;
    for (const i of free) {
      while (k < segs.length && !fits(segs[k], [...segs[k].members, i])) k++;
      if (k >= segs.length) return undefined;
      segs[k].members.push(i);
    }
  }
  const out = widths.map(() => 0);
  for (const [i, f] of fixed) out[i] = f.x;
  for (const sg of segs) {
    if (!sg.members.length) continue;
    const xs = slotXs(sg.members.map((i) => widths[i]), sg.from, sg.to);
    sg.members.forEach((i, k) => (out[i] = xs[k]));
  }
  return out;
}

/** Up to this many bodies, the whole row (cast and floor props) stays within COMPACT_SPAN px, centred: the camera can frame it tight. */
export const COMPACT_MAX = 5;
export const COMPACT_SPAN = 1100;
export function compactBounds(b: { min: number; max: number }, bodies: number, propWidths: number[] = []): { min: number; max: number } {
  if (bodies > COMPACT_MAX) return b;
  // Body centres stay inside the span less half a figure at each end, widened when the row needs
  // more room than that (people MIN_GAP apart, floor props with a gap each side).
  const need = Math.max(0, bodies - 1) * MIN_GAP + propWidths.reduce((a, w) => a + w + MIN_GAP, 0);
  const half = Math.max(COMPACT_SPAN / 2 - ROW_HALF, need / 2);
  const min = Math.max(b.min, CENTRE - half);
  const max = Math.min(b.max, CENTRE + half);
  return max - min >= 600 ? { min, max } : b;
}

/** Half a main-row figure's width: a body centre stands at least this far from a foreground piece's box. */
const ROW_HALF = 80;

/**
 * Stage x span the main row may use: inside the stage and clear of the place's foreground pieces
 * (their drawn boxes at their scale), so nobody stands behind the corner plant.
 */
export function rowBounds(placeItem: CastItem | undefined): { min: number; max: number } {
  const spec = isPlace(placeItem) ? placeItem.spec : undefined;
  let min = 200;
  let max = 1720;
  for (const p of spec?.pieces ?? []) {
    if (p.plane !== "front") continue;
    try {
      const bx = drawPiece(p, { interior: spec!.kind === "interior" }).box;
      if (bx.x + bx.w / 2 < CENTRE) min = Math.max(min, bx.x + bx.w + ROW_HALF);
      else max = Math.min(max, bx.x - ROW_HALF);
    } catch {
      /* a piece that cannot be drawn hides nothing */
    }
  }
  // A huge piece never squeezes the row to nothing.
  if (max - min < 600) return { min: 200, max: 1720 };
  return { min: Math.round(min), max: Math.round(max) };
}

/** Stage x per actor: the front row in even slots, the back row staggered between them in lineup order. */
function rowXs(ids: string[], back: Set<string>, bounds = { min: 200, max: 1720 }): Map<string, number> {
  const out = new Map<string, number>();
  if (ids.some((id) => back.has(id))) {
    depthXs(ids.map((id) => back.has(id)), ids.map(() => 0), bounds.min, bounds.max).forEach((x, i) => out.set(ids[i], x));
    return out;
  }
  const front = ids.filter((id) => !back.has(id));
  const centres = slotXs(front.map(() => 0), bounds.min, bounds.max);
  front.forEach((id, i) => out.set(id, centres[i]));
  const behind = ids.filter((id) => back.has(id));
  staggerXs(ids.map((id) => back.has(id)), centres, bounds).forEach((bx, i) => out.set(behind[i], bx));
  return out;
}

/** An upstage figure stands this fraction of the row's spacing from its downstage neighbours. */
export const UPSTAGE_STEP = 0.55;
export const UPSTAGE_END = 0.72;

/**
 * Centres of one staggered row, left to right (`isBack` per entity, `widths` of carry groups): the
 * downstage figures at the usual spacing for their number, an upstage one half a step from each
 * neighbour (so it shows between them, a little overlapped), squeezed to fit and centred.
 */
export function depthXs(isBack: boolean[], widths: number[], min = 200, max = 1720): number[] {
  const n = isBack.length;
  if (n === 0) return [];
  const s = spacingFor(Math.max(2, isBack.filter((b) => !b).length));
  const gaps = isBack.slice(1).map((b, i) => {
    const a = isBack[i];
    const w = (widths[i] + widths[i + 1]) / 2;
    // An upstage figure at an end of the row has one neighbour only: it stands a little further out.
    const end = (a && i === 0) || (b && i + 1 === n - 1);
    return (!a && !b ? s : a && b ? MIN_GAP : (end ? UPSTAGE_END : UPSTAGE_STEP) * s) + w;
  });
  const span = () => gaps.reduce((t, g) => t + g, 0) + widths[0] / 2 + widths[n - 1] / 2;
  // Too wide: every gap shrinks alike, down to MIN_GAP between neighbours in the same row.
  if (span() > max - min) {
    const k = Math.max(0.6, (max - min) / span());
    // Mixed neighbours keep just over half MIN_GAP, so a row's members either side stay MIN_GAP apart.
    for (let i = 0; i < gaps.length; i++) gaps[i] = Math.max(isBack[i] === isBack[i + 1] ? MIN_GAP : Math.ceil(MIN_GAP * 0.52), gaps[i] * k);
  }
  const total = span();
  let x = Math.max(min, Math.min(max - total, CENTRE - total / 2)) + widths[0] / 2;
  return isBack.map((_, i) => {
    if (i) x += gaps[i - 1];
    return Math.round(x);
  });
}

/** A back-row figure at the end of the row stands this far outside the end front one. */
export const FLANK = 175;

/**
 * Back-row places for a lineup (left to right; `isBack` per position) whose front-row members stand
 * at `front` (in order): each back one between its front neighbours, or a step outside the end
 * one, so the row reads as a staggered cluster (triangles, not a line). Back-row figures keep
 * MIN_GAP between themselves; all stay inside the bounds.
 */
export function staggerXs(isBack: boolean[], front: number[], bounds = { min: 200, max: 1720 }): number[] {
  const n = isBack.filter(Boolean).length;
  if (n === 0) return [];
  if (front.length === 0) return slotXs(Array.from({ length: n }, () => 0), bounds.min, bounds.max);
  const xs: number[] = [];
  let fi = 0;
  let run: number[] = [];
  const flush = () => {
    if (!run.length) return;
    const L = fi > 0 ? front[fi - 1] : undefined;
    const R = fi < front.length ? front[fi] : undefined;
    const m = run.length;
    run.forEach((_, j) => {
      if (L !== undefined && R !== undefined) xs.push(Math.round(L + ((R - L) * (j + 1)) / (m + 1)));
      else if (R !== undefined) {
        const x = R - FLANK - (m - 1 - j) * MIN_GAP;
        // No room outside the end: between the first two instead.
        xs.push(Math.round(x >= bounds.min || front.length < 2 ? x : (R + front[1]) / 2));
      } else {
        const x = L! + FLANK + j * MIN_GAP;
        xs.push(Math.round(x <= bounds.max || front.length < 2 ? x : (L! + front[front.length - 2]) / 2));
      }
    });
    run = [];
  };
  for (const b of isBack) {
    if (b) run.push(1);
    else {
      flush();
      fi++;
    }
  }
  flush();
  // Inside the bounds, then apart from each other (pushed right, then back left from the far end).
  const lo = bounds.min;
  const hi = bounds.max;
  for (let i = 0; i < xs.length; i++) xs[i] = Math.max(lo, Math.min(hi, xs[i]));
  for (let i = 1; i < xs.length; i++) if (xs[i] - xs[i - 1] < MIN_GAP) xs[i] = xs[i - 1] + MIN_GAP;
  if (xs[xs.length - 1] > hi) {
    xs[xs.length - 1] = hi;
    for (let i = xs.length - 2; i >= 0; i--) if (xs[i + 1] - xs[i] < MIN_GAP) xs[i] = xs[i + 1] - MIN_GAP;
  }
  return xs.map((v) => Math.round(v));
}

/** Back-row places, left to right: midway between front-row neighbours, spread evenly; own slots when the gaps run out. */
export function gapXs(front: number[], n: number, bounds = { min: 200, max: 1720 }): number[] {
  if (n === 0) return [];
  const sorted = [...front].sort((p, q) => p - q);
  const gaps = sorted.slice(1).map((v, i) => Math.round((v + sorted[i]) / 2));
  if (gaps.length < n) return slotXs(Array.from({ length: n }, () => 0), bounds.min, bounds.max);
  return Array.from({ length: n }, (_, i) => gaps[Math.min(gaps.length - 1, Math.floor(((i + 0.5) * gaps.length) / n))]);
}

/* ------------------------------- Parsing ------------------------------ */

export interface Act {
  actor: string;
  does: string;
  to?: string;
  prop?: string;
  /** For "emote": the face to act. */
  emotion?: string;
  /** The face the model asks for while doing this act (an Emotion), if any. */
  face?: Emotion;
}
export interface Beat {
  kind: BeatKind;
  seconds: number;
  /** Actor ids, left to right; empty means "as before". */
  lineup: string[];
  acts: Act[];
  /** The last scene's payoff, filled in while staging. */
  payoff?: boolean;
}
export interface Blocking {
  start: string[];
  holding: Map<string, string>;
  beats: Beat[];
  caption?: string;
}

interface Roster {
  /** Character actor ids per cast id (a group has several). */
  members: Map<string, string[]>;
  /** Actor id -> cast item. */
  item: Map<string, CastItem>;
  resolve(ref: unknown): string[];
  castOf(ref: unknown): CastItem | undefined;
}

export function roster(cast: CastItem[]): Roster {
  const members = new Map<string, string[]>();
  const item = new Map<string, CastItem>();
  for (const c of cast) {
    const n = c.kind === "character" ? Math.max(1, c.count ?? 1) : 1;
    const ids = n === 1 ? [c.id] : Array.from({ length: n }, (_, i) => `${c.id}-${i + 1}`);
    members.set(c.id, ids);
    for (const id of ids) item.set(id, c);
  }
  const byName = new Map<string, string>();
  for (const c of cast) {
    byName.set(kebab(c.name), c.id);
    byName.set(kebab(c.name.replace(/^the\s+/i, "")), c.id);
  }
  const castOf = (ref: unknown): CastItem | undefined => {
    const s = kebab(str(ref));
    if (!s) return undefined;
    if (item.has(s)) return item.get(s);
    const id = byName.get(s) ?? (members.has(s) ? s : undefined);
    if (id) return cast.find((c) => c.id === id);
    // "quick-hands-1" style for a cast id that is not a group, or a plural/singular slip.
    const stripped = s.replace(/-\d+$/, "");
    return cast.find((c) => c.id === stripped || c.id === stripped.replace(/s$/, "") || `${c.id}s` === stripped);
  };
  const resolve = (ref: unknown): string[] => {
    const s = kebab(str(ref));
    if (!s) return [];
    if (item.has(s)) return [s];
    const c = castOf(s);
    return c ? members.get(c.id)! : [];
  };
  return { members, item, resolve, castOf };
}

export function parseBlocking(raw: unknown, ros: Roster): Blocking {
  const o = obj(raw);
  const uniq = (ids: string[]) => [...new Set(ids)];
  const list = (v: unknown) => uniq(arr(v).flatMap((r) => ros.resolve(typeof r === "object" ? (obj(r).id ?? obj(r).actor) : r)));
  const holding = new Map<string, string>();
  const h = o.holding;
  const pairs: [unknown, unknown][] = Array.isArray(h) ? h.map((x) => [obj(x).actor ?? obj(x).who, obj(x).prop]) : Object.entries(obj(h));
  for (const [who, prop] of pairs) {
    const p = ros.castOf(prop);
    if (!p || p.kind === "character") continue;
    for (const a of ros.resolve(who)) if (ros.item.get(a)?.kind === "character") holding.set(a, p.id);
  }
  const beats: Beat[] = arr(o.beats)
    .slice(0, 4)
    .map((b, i, all) => {
      const r = obj(b);
      const kindRaw = kebab(str(r.kind ?? r.beat ?? r.type)).replace(/^setup$/, "set-up");
      const kind: BeatKind = (BEAT_KINDS as readonly string[]).includes(kindRaw) ? (kindRaw as BeatKind) : i === all.length - 1 && all.length > 2 ? "hold" : i === 0 ? "set-up" : "action";
      const secs = Number(r.seconds ?? r.duration);
      const lo = kind === "hold" ? 0.6 : 1;
      const seconds = Number.isFinite(secs) ? Math.min(3, Math.max(lo, secs)) : kind === "hold" ? 0.8 : 1.6;
      const acts: Act[] = [];
      for (const a of arr(r.acts ?? r.actions)) {
        const ao = obj(a);
        let does = kebab(str(ao.does ?? ao.action ?? ao.motion ?? ao.verb));
        does = ACT_SYN[does] ?? does;
        if (!(ACTS as readonly string[]).includes(does) && !(PROP_ACTS as readonly string[]).includes(does) && emotionOf(does)) {
          ao.emotion = does;
          does = "emote";
        }
        const face = emotionOf(ao.face ?? ao.feeling ?? ao.expression ?? ao.mood);
        for (const actor of ros.resolve(ao.who ?? ao.actor ?? ao.id)) {
          acts.push({
            actor,
            does,
            ...(str(ao.to ?? ao.target ?? ao.toward ?? ao.from) ? { to: str(ao.to ?? ao.target ?? ao.toward ?? ao.from) } : {}),
            ...(str(ao.prop ?? ao.object) ? { prop: str(ao.prop ?? ao.object) } : {}),
            ...(str(ao.emotion) ? { emotion: str(ao.emotion) } : {}),
            ...(face ? { face } : {}),
          });
        }
      }
      return { kind, seconds, lineup: list(r.lineup ?? r.onStage ?? r.stage), acts };
    });
  const cap = typeof o.caption === "string" ? o.caption : str(obj(o.caption).text);
  return { start: list(o.start ?? o.opening), holding, beats, ...(cap ? { caption: cap } : {}) };
}

/* ------------------------------ Compiling ----------------------------- */

export interface CompileContext {
  base: SceneDoc;
  cast: CastItem[];
  index: number;
  /** The film's last scene ends on a payoff held a little longer. */
  last?: boolean;
}

/** Acts that use a prop: holding it while doing one of these, or doing one at it, stages it. */
export const PROP_USE = ["give", "take", "present", "lift", "pick-up", "putdown", "press", "write", "type"] as const;
/** Motions that work at something standing near (a board, a button, a desk). */
const AT_THING = new Set(["press", "write", "type", "present"]);
/** Above this many bodies on stage, groups split into a staggered back row. */
export const FRONT_MAX = 5;
/**
 * A group that arrives and later lifts a prop that was not there at the start carries it in: the
 * lift moves to the beat where they (or it) first appear, and the prop's own entrance is dropped,
 * so the thing comes in in their hands instead of sliding in and standing there first.
 */
export function carryInEarly(b: Blocking, ros: Roster): string | undefined {
  const isChar = (id: string) => ros.item.get(id)?.kind === "character";
  for (const [k, beat] of b.beats.entries()) {
    const lifts = beat.acts.filter((a) => a.does === "lift" && isChar(a.actor));
    const props = [...new Set(lifts.map((a) => ros.resolve(a.prop ?? a.to)[0]).filter((p): p is string => !!p && !isChar(p)))];
    for (const p of props) {
      const lifters = [...new Set(lifts.filter((a) => ros.resolve(a.prop ?? a.to)[0] === p).map((a) => a.actor))];
      if (lifters.length < 2 || b.start.includes(p) || lifters.some((id) => b.start.includes(id)) || b.holding.has(p)) continue;
      const seen = (bt: Beat, id: string) => bt.lineup.includes(id) || bt.acts.some((a) => a.actor === id);
      const j = b.beats.findIndex((bt) => seen(bt, p) || lifters.some((id) => seen(bt, id)));
      if (j < 0 || j >= k) continue;
      const moved = beat.acts.filter((a) => a.does === "lift" && lifters.includes(a.actor) && ros.resolve(a.prop ?? a.to)[0] === p);
      beat.acts = beat.acts.filter((a) => !moved.includes(a));
      for (const bt of b.beats.slice(j, k + 1)) bt.acts = bt.acts.filter((a) => !(a.actor === p && ["slide", "pop", "drop", "enter"].includes(a.does)) && !(lifters.includes(a.actor) && bt === b.beats[j]));
      const first = b.beats[j];
      for (const id of lifters) if (!first.lineup.includes(id)) first.lineup.push(id);
      if (!first.lineup.includes(p)) first.lineup.push(p);
      first.acts.unshift(...moved);
      return `${lifters.join(", ")} carry ${p} in from their entrance (beat ${j + 1}, was beat ${k + 1})`;
    }
  }
  return undefined;
}

/** The engine's prop motion for a thing that breaks (rattle, slump, smoke; it stays slumped). */
export const BREAK_MOTION = "break";
const BREAK_SECONDS = 1.6;
/** Motions that celebrate: a bystander does not make them while the named character is worried or sad. */
const CHEERFUL = new Set(["cheer", "wave", "clap", "jump", "present", "take"]);

/** A pronoun in the line may stand for the lead. */
const PRONOUN = /\b(she|he|her|him|his|hers)\b/i;

/** From this many bodies on stage, one or two who only watch may stand in the foreground. */
export const FORE_MIN_BODIES = 4;
/** An emote holds its face for its beat, at least this long; then a short neutral emote lets it go. */
export const EMOTE_MIN = 1.2;
/** The closing neutral emote. */
export const EMOTE_SECONDS = 0.3;
/** Half the width of a fore-row watcher on stage (the figure drawn 1.4 times larger, arms included). */
const FORE_HALF = 105;
/** A watcher never stands further into the stage than this from its edge (further in, the caption covers its face). */
const FORE_LIMIT = 560;

/**
 * Where fore-row watchers stand: just clear of the place's foreground pieces (their drawn boxes),
 * the clearer side first.
 */
export function foreSpots(placeItem: CastItem | undefined): number[] {
  const spec = isPlace(placeItem) ? placeItem.spec : undefined;
  let left = 0;
  let right = 1920;
  for (const p of spec?.pieces ?? []) {
    if (p.plane !== "front") continue;
    try {
      const b = drawPiece(p, { interior: spec!.kind === "interior" }).box;
      if (b.x + b.w / 2 < 960) left = Math.max(left, b.x + b.w);
      else right = Math.min(right, b.x);
    } catch {
      /* a piece that cannot be drawn hides nothing */
    }
  }
  const lx = Math.round(Math.max(FORE_X.left, left + FORE_HALF + 15));
  const rx = Math.round(Math.min(FORE_X.right, right - FORE_HALF - 15));
  // Only a side clear of the corner piece within FORE_LIMIT takes a watcher; the clearer first.
  return [
    { x: lx, clear: lx <= FORE_LIMIT, d: lx },
    { x: rx, clear: rx >= 1920 - FORE_LIMIT, d: 1920 - rx },
  ]
    .filter((s) => s.clear)
    .sort((a, b) => a.d - b.d)
    .map((s) => s.x);
}

/** Foreground actors stand low at the sides, just inside the place's corner pieces (FRONT_REACH) so those do not hide them. */
export const FORE_X = { left: 300, right: 1620 } as const;
/** The last scene holds its payoff this long. */
const PAYOFF_HOLD = 0.9;

/**
 * Every prop the line names is staged and used: one nobody uses goes into the hand of the first
 * character the line names, who presents it; one that cannot be held stands in its own slot and
 * pulses. Returns what was added (empty when the blocking already did it).
 */
export function stageMentionedProps(b: Blocking, ros: Roster, ctx: CompileContext): string[] {
  const added: string[] = [];
  const props = ctx.base.mentions.map((m) => ctx.cast.find((c) => c.id === m.castId)).filter((c): c is CastItem => !!c && isProp(c));
  const chars = ctx.base.mentions.map((m) => ctx.cast.find((c) => c.id === m.castId)).filter((c): c is CastItem => !!c && c.kind === "character");
  const actions = b.beats.filter((bt) => bt.kind !== "hold");
  for (const p of [...new Set(props)]) {
    const holders = [...b.holding].filter(([, k]) => k === p.id).map(([a]) => a);
    const refers = (a: Act) => ros.resolve(a.prop).includes(p.id) || ros.resolve(a.to).includes(p.id);
    const used = actions.some((bt) =>
      bt.acts.some((a) => (a.actor === p.id && (PROP_ACTS as readonly string[]).includes(a.does)) || ((PROP_USE as readonly string[]).includes(a.does) && (refers(a) || holders.includes(a.actor)))),
    );
    if (used) continue;
    const beat = actions[actions.length > 1 ? 1 : 0] ?? actions[0];
    if (!beat) continue;
    const grip = !!p.spec && "grip" in p.spec && !!p.spec.grip;
    const free = (holders[0] as string | undefined) ?? chars.flatMap((c) => ros.members.get(c.id) ?? []).find((id) => !b.holding.has(id));
    if (grip && free) {
      b.holding.set(free, p.id);
      const mine = beat.acts.filter((a) => a.actor === free);
      if (mine.length >= 2) beat.acts.splice(beat.acts.indexOf(mine[1]), 1);
      beat.acts.splice(mine.length ? beat.acts.indexOf(mine[0]) + 1 : beat.acts.length, 0, { actor: free, does: "present" });
      added.push(`${p.id}: put in ${free}'s hand, presented`);
    } else {
      if (!beat.lineup.includes(p.id) && !b.start.includes(p.id) && beat.lineup.length) beat.lineup.push(p.id);
      else if (!beat.lineup.length && !b.start.includes(p.id)) b.start.push(p.id);
      beat.acts.push({ actor: p.id, does: "pulse" });
      added.push(`${p.id}: stands in its own slot and pulses`);
    }
  }
  return added;
}

/**
 * The last scene ends on its payoff: the finished thing presented or lifted (lifted overhead and
 * kept there when it is held), the others reacting, then held.
 */
function stagePayoff(b: Blocking): string | undefined {
  const actions = b.beats.filter((bt) => bt.kind !== "hold");
  const lastAction = actions[actions.length - 1];
  if (!lastAction) return undefined;
  // Only a lift is a pose that stays: a present returns to rest before the end.
  if (lastAction.acts.some((a) => a.does === "lift")) {
    lastAction.kind = "reaction";
    return undefined;
  }
  // Who lifts or presents is decided while staging, from who holds what by then.
  b.beats.splice(b.beats.indexOf(lastAction) + 1, 0, { kind: "reaction", seconds: 1.2, lineup: [], acts: [], payoff: true });
  return "payoff beat added";
}

interface Hold {
  key: string;
  at: "hand" | "chest" | "overhead";
  /** Which hand holds it (engine sides; the front hand is R when facing right). */
  hand?: "L" | "R";
  /** Prop actor id when the held thing is a prop standing in the scene. */
  actor?: string;
}

/**
 * Turns a blocking into `{duration, actors, clips, caption, camera}` for `repairScene`.
 * `notes` lists what was changed or ignored, for the record.
 */
export function compileBlocking(raw: unknown, ctxIn: CompileContext): { scene: Obj; notes: string[]; staged: string[] } {
  const ctx = { ...ctxIn, cast: actingCast(ctxIn.cast) };
  const notes: string[] = [];
  const finalHold = ctx.last ? PAYOFF_HOLD : FINAL_HOLD;
  const ros = roster(ctx.cast);
  const b = parseBlocking(raw, ros);
  const isChar = (id: string) => ros.item.get(id)?.kind === "character";
  const holdable = (id: string) => {
    const it = ros.item.get(id);
    return isProp(it) && !!it.spec?.grip;
  };

  /** Members of a group never move as one: each starts a little late and plays a little bigger or smaller. */
  const inGroup = (id: string) => (ros.members.get(ros.item.get(id)?.id ?? "")?.length ?? 1) > 1;
  const groupLag = (id: string) => (inGroup(id) ? r2(GROUP_LAG.min + (GROUP_LAG.max - GROUP_LAG.min) * hash01(`${id}:lag`)) : 0);
  const groupAmp = (id: string) => (inGroup(id) ? r2(1 - GROUP_AMP + 2 * GROUP_AMP * hash01(`${id}:amp`)) : 1);

  if (b.beats.length === 0) {
    // No beats: one beat with whoever the line names.
    b.beats.push({ kind: "action", seconds: 2, lineup: [], acts: [] });
    notes.push("no beats given");
  }
  if (b.beats.length === 1) b.beats.push({ kind: "hold", seconds: 0.8, lineup: [], acts: [] });

  /* someone holding a prop at the start but never placed is on stage from the start */
  for (const id of b.holding.keys())
    if (!b.start.includes(id) && !b.beats.some((bt) => bt.lineup.includes(id) || bt.acts.some((a) => a.actor === id))) b.start.push(id);

  /* who the line names must be on stage; scene 1 opens on its main character */
  const named = ctx.base.mentions.map((m) => ctx.cast.find((c) => c.id === m.castId)).filter((c): c is CastItem => !!c && c.kind === "character");
  const used = new Set<string>([...b.start, ...b.beats.flatMap((bt) => [...bt.lineup, ...bt.acts.map((a) => a.actor)]), ...b.holding.keys()]);
  for (const c of named) {
    const ids = ros.members.get(c.id)!;
    if (!ids.some((id) => used.has(id))) {
      b.start.push(...ids);
      ids.forEach((id) => used.add(id));
      notes.push(`${c.id} is named in the line: on stage from the start`);
    }
  }
  if (ctx.index === 0) {
    const main = named[0] ?? ctx.cast.find((c) => c.kind === "character" && ros.members.get(c.id)!.some((id) => used.has(id)));
    if (main) {
      const ids = ros.members.get(main.id)!;
      const missing = ids.filter((id) => !b.start.includes(id));
      if (missing.length) {
        const order = b.beats.find((bt) => bt.lineup.some((id) => ids.includes(id)))?.lineup ?? [];
        const pos = order.findIndex((id) => ids.includes(id));
        const before = pos > 0 ? order.slice(0, pos).filter((id) => b.start.includes(id)).length : 0;
        b.start.splice(before, 0, ...missing);
        notes.push(`scene 1 opens with ${main.id} already on stage`);
      }
    }
  }
  /* every prop the line names is on stage and used; the last scene ends on its payoff */
  const carried = carryInEarly(b, ros);
  if (carried) notes.push(carried);
  const staged = stageMentionedProps(b, ros, ctx);
  notes.push(...staged);
  if (ctx.last) {
    const payoff = stagePayoff(b);
    if (payoff) notes.push(payoff);
    const end = b.beats[b.beats.length - 1];
    if (end.kind !== "hold") b.beats.push({ kind: "hold", seconds: PAYOFF_HOLD, lineup: [], acts: [] });
    else end.seconds = Math.max(end.seconds, PAYOFF_HOLD);
  }

  /* crowds: above FRONT_MAX bodies, every other member of a group stands in a back row */
  const back = new Set<string>();
  {
    const bodies = new Set<string>();
    let most = 0;
    for (const bt of [{ lineup: b.start }, ...b.beats]) {
      for (const id of bt.lineup) if (isChar(id)) bodies.add(id);
      most = Math.max(most, bodies.size);
    }
    if (most > FRONT_MAX) {
      for (const [, ids] of ros.members) if (ids.length > 1 && ids.some((id) => bodies.has(id))) ids.forEach((id, i) => i % 2 === 1 && back.add(id));
      if (back.size) notes.push(`crowd of ${most}: ${[...back].join(", ")} in the back row`);
    }
  }

  /* speech: mouths move only when the line has someone speaking */
  {
    const main = named.flatMap((c) => ros.members.get(c.id) ?? [])[0];
    if (!speaks(ctx.base.line)) {
      for (const bt of b.beats)
        for (const a of bt.acts)
          if (a.does === "talk") {
            a.does = a.actor === bt.acts[0]?.actor ? "present" : "nod";
            notes.push(`${a.actor}: no one speaks in the line, so ${a.does} instead of talk`);
          }
    } else if (main && !b.beats.some((bt) => bt.acts.some((a) => a.does === "talk"))) {
      const bt = b.beats.find((q) => q.kind === "action") ?? b.beats.find((q) => q.kind !== "hold");
      if (bt) {
        const mine = bt.acts.filter((a) => a.actor === main);
        if (mine.length >= 2) bt.acts.splice(bt.acts.indexOf(mine[1]), 1);
        bt.acts.splice(mine.length ? bt.acts.indexOf(mine[0]) + 1 : 0, 0, { actor: main, does: "talk" });
        notes.push(`${main} speaks in the line: talks`);
      }
    }
  }

  /* the film's lead (its first character) never watches from the foreground; when the line is
     about someone else and the lead only stands by, the lead sits the scene out */
  const lead = ctx.cast.find((c) => c.kind === "character");
  const leadIds = new Set(lead ? (ros.members.get(lead.id) ?? []) : []);
  if (lead && !named.some((c) => c.id === lead.id) && named.length > 0 && !PRONOUN.test(ctx.base.line)) {
    const busy = (id: string) =>
      b.holding.has(id) || b.beats.some((bt) => bt.acts.some((a) => (a.actor === id && !["nod", "clap", "react", "cheer", "emote", "think", "look"].includes(a.does)) || ros.resolve(a.to).includes(id)));
    const out = [...leadIds].filter((id) => !busy(id) && (b.start.includes(id) || b.beats.some((bt) => bt.lineup.includes(id) || bt.acts.some((a) => a.actor === id))));
    for (const id of out) {
      b.start = b.start.filter((q) => q !== id);
      for (const bt of b.beats) {
        bt.lineup = bt.lineup.filter((q) => q !== id);
        bt.acts = bt.acts.filter((a) => a.actor !== id);
      }
    }
    if (out.length) notes.push(`lead ${out.join(", ")} is not in the line: left out of this scene`);
  }

  /* foreground: one or two who only watch, large in the bottom corners (never whom the line is about, never the lead) */
  const fore = new Set<string>();
  {
    const bodies = new Set<string>([...b.start, ...b.beats.flatMap((bt) => bt.lineup)].filter(isChar));
    const audience = AUDIENCE.test(ctx.base.line);
    if (bodies.size >= FORE_MIN_BODIES || audience) {
      const about = new Set(named.slice(0, 1).flatMap((c) => ros.members.get(c.id) ?? []));
      const acts = (id: string) => b.beats.flatMap((bt) => bt.acts.filter((a) => a.actor === id || ros.resolve(a.to).includes(id) && a.does === "give"));
      const quiet = (id: string) => acts(id).every((a) => ["nod", "clap", "react", "cheer", "emote", "think"].includes(a.does));
      // A group stays together: never pull one member of a group that is on stage apart as a lone watcher.
      // Members are named "<castId>-<n>"; only a cast item with count > 1 has members.
      const grouped = new Set([...bodies].filter((id) => {
        const item = ros.castOf(id);
        return (item?.kind === "character" ? item.count ?? 1 : 1) > 1 && [...bodies].some((o) => o !== id && ros.castOf(o)?.id === item?.id);
      }));
      const pool = [...bodies].filter((id) => !grouped.has(id) && !about.has(id) && !leadIds.has(id) && !b.holding.has(id) && !b.beats.some((bt) => bt.acts.some((a) => ros.resolve(a.prop).includes(id))));
      // Silent ones first; then quiet reactors the line does not name (any of them, with an audience line).
      const inLine = new Set(named.flatMap((c) => ros.members.get(c.id) ?? []));
      const picks = [...pool.filter((id) => acts(id).length === 0), ...pool.filter((id) => acts(id).length > 0 && quiet(id) && (audience || !inLine.has(id)))];
      // Keep at least two in the scene proper.
      // One watcher per corner that is free of the place's foreground piece.
      const sides = foreSpots(ctxIn.cast.find((c) => c.id === ctx.base.place)).length;
      for (const id of picks) if (fore.size < Math.min(2, sides) && bodies.size - fore.size > 2) fore.add(id);
      for (const id of fore) {
        back.delete(id);
        b.start = b.start.filter((q) => q !== id);
        for (const bt of b.beats) {
          bt.lineup = bt.lineup.filter((q) => q !== id);
          bt.acts = bt.acts.filter((a) => a.actor !== id || a.does === "emote");
        }
      }
      if (fore.size) notes.push(`foreground: ${[...fore].join(", ")} watch from the corners`);
    }
  }

  /* depth: a cast of two or more stands staggered, not in a flat row */
  {
    const picked = stagger(b, ros, { lead: leadIds, about: named[0] ? (ros.members.get(named[0].id) ?? []) : [], fore, back });
    for (const id of picked) back.add(id);
    if (picked.length) notes.push(`staggered: ${picked.join(", ")} a step upstage`);
  }

  /* small props sit on a surface of the place (a desk, a table), not on the floorboards */
  const onSurface = new Map<string, { x: number; y: number }>();
  const placeOfScene = ctxIn.cast.find((c) => c.id === ctx.base.place);
  const spots = surfaceSpots(isPlace(placeOfScene) ? placeOfScene.spec : undefined);
  {
    // Held at the start only to be put down at once: it starts on the surface instead (a put-down
    // would drop it on the floorboards).
    const settled: string[] = [];
    if (spots.length) {
      for (const [holder, prop] of [...b.holding]) {
        if (!sitsOnSurface(ros.item.get(prop))) continue;
        const beat = b.beats.find((bt) => bt.acts.some((q) => q.actor === holder));
        const firstAct = beat?.acts.find((q) => q.actor === holder);
        if (beat && firstAct?.does === "putdown") {
          b.holding.delete(holder);
          beat.acts = beat.acts.filter((q) => q !== firstAct);
          settled.push(prop);
          notes.push(`${prop} starts on a surface instead of being put down on the floor`);
        }
      }
    }
    const handHeldNow = new Set(b.holding.values());
    const standing = [...new Set([...settled, ...b.start, ...b.beats.flatMap((bt) => bt.lineup)])].filter((id) => !isChar(id) && !handHeldNow.has(id) && sitsOnSurface(ros.item.get(id)));
    if (spots.length && standing.length) {
      const seats = seatProps(
        standing.map((id) => ({ id, width: propWidth(ros.item.get(id)) })),
        spots,
      );
      for (const [id, at] of seats) {
        onSurface.set(id, at);
        b.start = b.start.filter((q) => q !== id);
        for (const bt of b.beats) bt.lineup = bt.lineup.filter((q) => q !== id);
      }
      if (seats.size) notes.push(`on a surface: ${[...seats.keys()].join(", ")}`);
    }
  }

  if (b.start.length === 0 && b.beats.every((bt) => bt.lineup.length === 0)) {
    const ids = [...used].filter(isChar).filter((id) => !fore.has(id));
    b.start.push(...(ids.length ? ids : ctx.cast.filter((c) => c.kind === "character").slice(0, 1).flatMap((c) => ros.members.get(c.id)!)));
  }

  /* state */
  const x = new Map<string, number>();
  const facing = new Map<string, 1 | -1>();
  const holds = new Map<string, Hold | null>();
  const heldBy = new Map<string, string[]>();
  const clips: (Clip & { filler?: boolean })[] = [];
  const ready = new Map<string, number>();
  const exited = new Set<string>();
  const onStage = () => [...x.keys()].filter((id) => !exited.has(id));
  const add = (c: Omit<Clip, "id">, filler = false) => {
    clips.push({ id: "", ...c, t0: r2(c.t0), t1: r2(c.t1), ...(filler ? { filler } : {}) });
    return c.t1;
  };
  const facingTo = (from: string, tx: number): 1 | -1 => (tx > x.get(from)! ? 1 : tx < x.get(from)! ? -1 : (facing.get(from) ?? 1));
  /** Adds a face clip if needed; returns when the actor is ready. */
  const faceToward = (a: string, tx: number, t: number): number => {
    const want = facingTo(a, tx);
    if (want === facing.get(a)) return t;
    add({ actor: a, verb: "face", t0: t, t1: t + 0.4, params: { dir: want === 1 ? "right" : "left" } });
    facing.set(a, want);
    return t + 0.45;
  };
  const walk = (a: string, to: number, t: number): number => {
    const from = x.get(a)!;
    if (Math.abs(to - from) < 12) return t;
    const d = Math.max(0.6, walkSeconds(to - from) * WALK_PACE);
    add({ actor: a, verb: "move", t0: t, t1: t + d, params: { x: Math.round(to) } });
    x.set(a, Math.round(to));
    facing.set(a, to > from ? 1 : -1);
    const h = holds.get(a);
    if (h?.actor) x.set(h.actor, Math.round(to));
    return t + d;
  };

  /* opening positions */
  const actors: SceneActor[] = [];
  const declared = new Set<string>();
  const declare = (id: string) => {
    if (declared.has(id)) return;
    declared.add(id);
    const it = ros.item.get(id)!;
    const a: SceneActor = { id, rig: it.id, ...(back.has(id) ? { row: "back" as const } : fore.has(id) ? { row: "fore" as const } : {}) };
    if (it.kind === "character" && b.holding.has(id)) {
      a.prop = b.holding.get(id)!;
      holds.set(id, { key: a.prop, at: "hand", hand: "R" });
    }
    actors.push(a);
  };
  const handHeld = new Set(b.holding.values());
  const startIds = b.start.filter((id) => !handHeld.has(id));
  // Those on stage at the start already stand where the first beat wants them.
  const first = b.beats[0].lineup.filter((id) => !handHeld.has(id));
  const opening = [...first];
  startIds.forEach((id, i) => {
    if (opening.includes(id)) return;
    const after = startIds.slice(0, i).reverse().find((o) => opening.includes(o));
    opening.splice(after ? opening.indexOf(after) + 1 : 0, 0, id);
  });
  const wideBounds = rowBounds(ctxIn.cast.find((c) => c.id === ctx.base.place));
  const bounds = compactBounds(
    wideBounds,
    new Set([...b.start, ...b.beats.flatMap((bt) => bt.lineup)].filter((id) => isChar(id) && !fore.has(id))).size,
    [...new Set([...b.start, ...b.beats.flatMap((bt) => bt.lineup)])].filter((id) => !isChar(id) && !holdable(id)).map((id) => propWidth(ros.item.get(id))),
  );
  const openingX = rowXs(opening, back, bounds);
  startIds.forEach((id) => x.set(id, openingX.get(id)!));
  const startX = startIds.map((id) => x.get(id)!);
  const mid = startX.length ? startX.reduce((s, v) => s + v, 0) / startX.length : CENTRE;
  for (const id of startIds) {
    declare(id);
    const a = actors.find((q) => q.id === id)!;
    a.x = x.get(id);
    if (isChar(id)) {
      const f: 1 | -1 = startIds.length === 1 ? 1 : x.get(id)! <= mid ? 1 : -1;
      a.facing = f;
      facing.set(id, f);
      const h = holds.get(id);
      if (h) h.hand = f === 1 ? "R" : "L";
    }
  }
  for (const id of b.holding.keys()) declare(id);
  for (const [id, at] of onSurface) {
    x.set(id, at.x);
    declare(id);
    const a = actors.find((q) => q.id === id)!;
    a.x = at.x;
    a.y = at.y;
  }
  const foreSides = foreSpots(ctxIn.cast.find((c) => c.id === ctx.base.place));
  [...fore].forEach((id, i) => {
    // The clearer side first, then the other; each faces the action.
    const fx = foreSides[i];
    x.set(id, fx);
    declare(id);
    const a = actors.find((q) => q.id === id)!;
    a.x = fx;
    a.facing = fx < CENTRE ? 1 : -1;
    facing.set(id, a.facing);
  });

  /* beats */
  let T = 0;
  const lastFiller = new Map<string, string>();
  const lastFace = new Map<string, Emotion>();
  /** The beat each emote was set in, and when each beat ends. */
  const emoteBeat = new Map<Clip, number>();
  const beatEnds: number[] = [];
  const mainActor = named.flatMap((c) => ros.members.get(c.id) ?? []).find((id) => !fore.has(id));
  const mainBeat = Math.max(0, b.beats.findIndex((q) => q.kind === "action") >= 0 ? b.beats.findIndex((q) => q.kind === "action") : b.beats.findIndex((q) => q.kind !== "hold"));
  const feeling = lineFeeling(ctx.base.line);
  let lastReceiver: string | undefined;
  for (const [bi, beat] of b.beats.entries()) {
    const beatStart = T;
    // "A takes it from B" is B giving it to A.
    const actsHere = beat.acts
      .filter((a) => ros.item.has(a.actor))
      .map((a): Act => {
        // A prop in someone's hand cannot act on its own: whoever holds it shows it.
        if (!isChar(a.actor) && !x.has(a.actor)) {
          const holder = [...holds].find(([, h]) => h && !h.actor && h.key === a.actor)?.[0];
          if (holder && !beat.acts.some((q) => q.actor === holder)) return { actor: holder, does: "present" };
        }
        if (a.does !== "take" || !a.to) return a;
        const giver = ros.resolve(a.to).find((id) => holds.get(id) && !holds.get(id)!.actor);
        return giver ? { actor: giver, does: "give", to: a.actor } : a;
      });
    if (beat.payoff) {
      // The finished thing: what was just handed over, else a prop the line names, else anything held.
      const holding = onStage().filter((id) => isChar(id) && holds.get(id) && !holds.get(id)!.actor);
      const who =
        (lastReceiver && holding.includes(lastReceiver) ? lastReceiver : undefined) ??
        // the thing the line names first (the film before the coffee)
        [...ctx.base.mentions].map((m) => holding.find((id) => holds.get(id)!.key === m.castId)).find(Boolean) ??
        holding[0] ??
        ctx.base.mentions.flatMap((m) => ros.members.get(m.castId) ?? []).find((id) => isChar(id) && x.has(id) && !exited.has(id));
      if (who) {
        const h = holds.get(who);
        actsHere.push(h ? { actor: who, does: "lift", prop: h.key } : { actor: who, does: "present" });
        notes.push(`payoff: ${who} ${h ? `lifts ${h.key}` : "presents"}, the others react`);
      }
    }
    if (beat.kind === "hold") {
      // The final picture: nobody moves.
      T = r2(beatStart + beat.seconds);
      continue;
    }
    const listed = beat.lineup.filter((id) => !handHeld.has(id) && !heldBy.has(id));
    const inHand = new Set([...holds.values()].filter((h) => h && !h.actor).map((h) => h!.key));
    for (const a of actsHere) if (!listed.includes(a.actor) && !x.has(a.actor) && !inHand.has(a.actor) && a.does !== "exit") listed.push(a.actor);
    // Lift and pick-up targets must stand on stage.
    for (const a of actsHere) {
      if (a.does !== "lift" && a.does !== "pick-up") continue;
      const p = ros.resolve(a.prop ?? a.to)[0];
      if (p && !isChar(p) && !handHeld.has(p) && !listed.includes(p) && !x.has(p)) listed.push(p);
    }
    // Carried in: a prop not yet on stage that arriving characters lift in this beat comes in with
    // them, held from their first step (it does not slide in on its own), and is set down on arrival.
    const carryIns: { prop: string; carriers: string[] }[] = [];
    for (const act of actsHere) {
      if (act.does !== "lift" || !isChar(act.actor)) continue;
      const p = ros.resolve(act.prop ?? act.to)[0];
      if (!p || isChar(p) || (x.has(p) && !exited.has(p)) || handHeld.has(p) || heldBy.has(p) || carryIns.some((c) => c.prop === p)) continue;
      const carriers = actsHere
        .filter((q) => q.does === "lift" && isChar(q.actor) && (ros.resolve(q.prop ?? q.to)[0] ?? p) === p)
        .map((q) => q.actor)
        .filter((id, i, all) => all.indexOf(id) === i);
      if (carriers.some((id) => x.has(id) && !exited.has(id))) continue;
      carryIns.push({ prop: p, carriers });
    }
    for (const c of carryIns) {
      const i = listed.indexOf(c.prop);
      if (i >= 0) listed.splice(i, 1);
      for (let j = actsHere.length - 1; j >= 0; j--) if (actsHere[j].does === "lift" && c.carriers.includes(actsHere[j].actor)) actsHere.splice(j, 1);
      const later = b.beats.slice(bi).some((bt) => bt.acts.some((q) => q.does === "putdown" && c.carriers.includes(q.actor)));
      if (!later) actsHere.push({ actor: c.carriers[0], does: "putdown" });
      notes.push(`${c.carriers.join(", ")} carry ${c.prop} in`);
    }
    // Keep whoever is on stage and not listed, in their current order.
    const order = [...listed];
    for (const id of onStage().sort((p, q) => x.get(p)! - x.get(q)!)) {
      if (order.includes(id) || heldBy.has(id) || fore.has(id) || (onSurface.has(id) && x.get(id) === onSurface.get(id)!.x)) continue;
      const after = order.filter((o) => x.has(o) && x.get(o)! < x.get(id)!).pop();
      order.splice(after ? order.indexOf(after) + 1 : 0, 0, id);
    }
    // Entities: carry groups move as one.
    const groupOf = new Map<string, string>();
    for (const [prop, carriers] of heldBy) if (carriers.length > 1 || holds.get(carriers[0])?.at === "overhead" || holds.get(carriers[0])?.at === "chest") for (const c of carriers) groupOf.set(c, prop);
    for (const c of carryIns) for (const id of c.carriers) groupOf.set(id, c.prop);
    const entities: { ids: string[]; width: number }[] = [];
    const seenGroup = new Set<string>();
    for (const id of order) {
      const g = groupOf.get(id);
      if (g) {
        if (seenGroup.has(g)) continue;
        seenGroup.add(g);
        const carry = carryIns.find((c) => c.prop === g);
        const ids = carry ? [...carry.carriers] : heldBy.get(g)!.slice().sort((p, q) => x.get(p)! - x.get(q)!);
        entities.push({ ids, width: (ids.length - 1) * CARRY_GAP });
      } else entities.push({ ids: [id], width: 0 });
    }
    const target = new Map<string, number>();
    const inBack = (e: { ids: string[] }) => e.ids.length === 1 && back.has(e.ids[0]);
    const front = entities.filter((e) => !inBack(e));
    // A prop already standing on the floor keeps its place; the others fill the room around it.
    const fixed = new Map<number, { x: number; w: number }>();
    front.forEach((e, i) => {
      const id = e.ids[0];
      if (e.ids.length === 1 && !isChar(id) && x.has(id) && !exited.has(id) && !heldBy.has(id) && !onSurface.has(id)) fixed.set(i, { x: x.get(id)!, w: propWidth(ros.item.get(id)) });
    });
    if (!fixed.size && entities.some(inBack)) {
      // Nothing standing fixed: one staggered row, upstage figures half a step from their neighbours.
      const xs = depthXs(entities.map(inBack), entities.map((e) => e.width), bounds.min, bounds.max);
      entities.forEach((e, i) => e.ids.forEach((id, k) => target.set(id, Math.round(xs[i] - e.width / 2 + k * CARRY_GAP))));
    } else {
      const centres = slotsAround(front.map((e) => e.width), fixed, bounds.min, bounds.max, wideBounds);
      front.forEach((e, i) => e.ids.forEach((id, k) => target.set(id, Math.round(centres[i] - e.width / 2 + k * CARRY_GAP))));
      const behind = entities.filter(inBack).map((e) => e.ids[0]);
      staggerXs(entities.map(inBack), centres, bounds).forEach((bx, i) => target.set(behind[i], bx));
    }

    // Locomotion: moves now, entrances staggered from each side, farthest first.
    let k = 0;
    for (const id of order) {
      const tx = target.get(id)!;
      if (!x.has(id) || exited.has(id)) continue;
      // A prop standing on the floor stays where it was set down.
      if (!isChar(id)) {
        target.set(id, x.get(id)!);
        k++;
        continue;
      }
      ready.set(id, walk(id, tx, Math.max(beatStart + 0.1 * k++, ready.get(id) ?? 0)));
    }
    const arrivals = order.filter((id) => !x.has(id) || exited.has(id));
    // Arrive from the side with fewer people standing in the way, else the nearer side.
    const staying = order.filter((id) => !arrivals.includes(id));
    const sideOf = new Map<string, "left" | "right">();
    for (const id of arrivals) {
      const tx = target.get(id)!;
      const inWay = (sd: "left" | "right") => staying.filter((o) => (sd === "left" ? target.get(o)! < tx : target.get(o)! > tx)).length;
      const l = inWay("left");
      const r = inWay("right");
      sideOf.set(id, l < r ? "left" : r < l ? "right" : tx < CENTRE || (tx === CENTRE && order.indexOf(id) < order.length / 2) ? "left" : "right");
    }
    // A carry group comes in from one side together.
    // It is set down where the group stands in the row (next to them, inside the compact row).
    for (const c of carryIns) {
      const side = sideOf.get(c.carriers[0]) ?? "right";
      for (const id of c.carriers) sideOf.set(id, side);
    }
    for (const sideName of ["left", "right"] as const) {
      const mine = arrivals
        .filter((id) => sideOf.get(id) === sideName)
        .sort((p, q) => (sideName === "left" ? target.get(q)! - target.get(p)! : target.get(p)! - target.get(q)!));
      mine.forEach((id, j) => {
        declare(id);
        exited.delete(id);
        const tx = target.get(id)!;
        const t0 = beatStart + j * 0.4;
        if (isChar(id)) {
          const d = Math.max(0.8, walkSeconds(tx - OFF[sideName]) * WALK_PACE);
          add({ actor: id, verb: "enter", t0, t1: t0 + d, params: { from: sideName, x: tx } });
          facing.set(id, sideName === "left" ? 1 : -1);
          ready.set(id, t0 + d);
        } else {
          const style = actsHere.find((a) => a.actor === id && ["pop", "drop", "slide"].includes(a.does))?.does ?? (holdable(id) ? "pop" : "drop");
          const d = natural(style) || 0.7;
          add({ actor: id, verb: "enter", t0, t1: t0 + d, params: { style, x: tx, ...(style === "slide" ? { from: sideName } : {}) } });
          ready.set(id, t0 + d);
        }
        x.set(id, tx);
      });
    }

    // Carry groups: one start and one arrival for all, holding the prop from the first step.
    for (const c of carryIns) {
      const enters = clips.filter((q) => q.verb === "enter" && c.carriers.includes(q.actor) && q.t0 >= beatStart - 1e-6);
      if (enters.length !== c.carriers.length) continue;
      const t0 = Math.min(...enters.map((q) => q.t0));
      const t1 = Math.max(...enters.map((q) => q.t1));
      for (const q of enters) {
        q.t0 = r2(t0);
        q.t1 = r2(t1);
        ready.set(q.actor, t1);
        // A group carry is held low in front (the engine carries big props so); overhead is a lift.
        add({ actor: q.actor, verb: "hold", t0, t1: t0 + 0.3, params: { prop: c.prop, at: "chest" } });
        holds.set(q.actor, { key: c.prop, at: "chest", actor: c.prop });
      }
      heldBy.set(c.prop, [...c.carriers].sort((p2, q2) => target.get(p2)! - target.get(q2)!));
      // The prop actor is declared where it will be set down (a free spot in the row); it is in
      // the carriers' hands from the first frame, so it never stands there before they bring it.
      declare(c.prop);
      const spot = Math.round(c.carriers.reduce((sum, id) => sum + target.get(id)!, 0) / c.carriers.length);
      x.set(c.prop, spot);
      const pa = actors.find((q) => q.id === c.prop);
      if (pa) pa.x = spot;
    }

    // Acts, in the order given; reactions by others start a little after the first act.
    const focal = actsHere.find((a) => isChar(a.actor) && a.does !== "exit")?.actor ?? actsHere[0]?.actor;
    // The focal actor's acts first; the others react once it has started.
    actsHere.sort((p, q) => Number(q.actor === focal) - Number(p.actor === focal));
    let focalStart: number | undefined;
    const did = new Set<string>();
    const liftDone = new Set<string>();
    actsHere.forEach((act, ai) => {
      const a = act.actor;
      if (!x.has(a) || exited.has(a)) return;
      if (!isChar(a)) {
        if ((PROP_ACTS as readonly string[]).includes(act.does)) {
          const t = Math.max(ready.get(a) ?? beatStart, beatStart + 0.2);
          const d = motionInfo(act.does)?.loop ? Math.max(1.2, beat.seconds) : natural(act.does);
          ready.set(a, add({ actor: a, verb: "do", t0: t, t1: t + d, params: { motion: act.does } }));
        }
        return;
      }
      const n = actsHere.filter((q) => q.actor === a).indexOf(act);
      if (n >= 2) return; // at most two acts per actor in a beat; the second is quicker
      const quick = n >= 1 ? 1.5 : 1;
      if (a !== focal && focalStart === undefined) {
        const main = clips.filter((c) => c.actor === focal && c.t0 >= beatStart - 1e-6 && ["do", "give", "hold", "emote"].includes(c.verb)).map((c) => c.t0);
        focalStart = main.length ? Math.min(...main) : beatStart;
      }
      let t = Math.max(ready.get(a) ?? beatStart, a === focal ? beatStart + 0.05 : focalStart! + 0.4 + 0.08 * ai) + groupLag(a);
      const toIds = act.to ? ros.resolve(act.to).filter((id) => x.has(id) && !exited.has(id) && id !== a) : [];
      const others = onStage().filter((id) => id !== a && !heldBy.has(id));
      const toX = toIds.length ? toIds.reduce((s, id) => s + x.get(id)!, 0) / toIds.length : others.length ? others.reduce((s, id) => s + x.get(id)!, 0) / others.length : undefined;
      let does = act.does;
      if (does === "take") does = "nod";
      if (does === "give") {
        const h = holds.get(a);
        const receiver = toIds.find(isChar) ?? others.filter(isChar).sort((p, q) => Math.abs(x.get(p)! - x.get(a)!) - Math.abs(x.get(q)! - x.get(a)!))[0];
        if (!h || h.actor || !receiver) does = "present";
        else {
          const rx = x.get(receiver)!;
          const gap = x.get(a)! - rx;
          if (Math.abs(gap) > GIVE_REACH + 15) t = walk(a, rx + Math.sign(gap || 1) * GIVE_REACH, t);
          t = faceToward(a, rx, t);
          const rt = Math.max(ready.get(receiver) ?? 0, 0);
          t = Math.max(t, rt - 0.3);
          const end = add({ actor: a, verb: "give", t0: t, t1: t + 1.4, params: { to: receiver } });
          holds.set(a, null);
          holds.set(receiver, { key: h.key, at: "hand", hand: rx < x.get(a)! ? "R" : "L" });
          lastReceiver = receiver;
          facing.set(receiver, rx > x.get(a)! ? -1 : 1);
          ready.set(a, end);
          ready.set(receiver, Math.max(ready.get(receiver) ?? 0, end));
          did.add(a).add(receiver);
          return;
        }
      }
      if (does === "lift" || does === "pick-up") {
        // Without a named prop, one held is raised; else the standing prop nearest is lifted.
        const p = ros.resolve(act.prop ?? act.to)[0] ?? (holds.get(a) ? undefined : [...x.keys()].find((id) => !isChar(id) && !heldBy.has(id) && !exited.has(id)));
        if (p && liftDone.has(p)) return;
        if (p && !isChar(p) && x.has(p) && !heldBy.has(p)) {
          liftDone.add(p);
          const carriers = does === "lift" ? actsHere.filter((q) => q.does === "lift" && (ros.resolve(q.prop ?? q.to)[0] ?? p) === p).map((q) => q.actor).filter((id, i, all) => all.indexOf(id) === i && x.has(id)) : [a];
          carriers.sort((p1, p2) => x.get(p1)! - x.get(p2)!);
          const px = x.get(p)!;
          let t0 = 0;
          carriers.forEach((c, ci) => {
            const cx = does === "lift" ? px + (ci - (carriers.length - 1) / 2) * CARRY_GAP : px + (x.get(c)! < px ? -60 : 60);
            const at = walk(c, carriers.length === 1 && does === "lift" ? px : cx, Math.max(ready.get(c) ?? beatStart, t));
            t0 = Math.max(t0, at);
          });
          const at: Hold["at"] = does !== "lift" ? "hand" : carriers.length > 1 ? "chest" : "overhead";
          for (const c of carriers) {
            const end = add({ actor: c, verb: "hold", t0, t1: t0 + 1.2, params: { prop: p, at } });
            holds.set(c, { key: p, at, actor: p });
            ready.set(c, end);
            did.add(c);
          }
          heldBy.set(p, carriers);
          const cxs = carriers.map((c) => x.get(c)!);
          x.set(p, Math.round(cxs.reduce((s, v) => s + v, 0) / cxs.length));
          return;
        }
        const h = holds.get(a);
        if (does === "lift" && h && !h.actor) {
          t = faceToward(a, toX ?? CENTRE, t);
          let end = add({ actor: a, verb: "hold", t0: t, t1: t + 1.2, params: { prop: h.key, at: "overhead" } });
          if (ctx.last && bi >= b.beats.length - 2) holds.set(a, { ...h, at: "overhead" });
          else {
            // Show it, then bring it down so the arms are free to act again.
            end = add({ actor: a, verb: "hold", t0: t + 1.6, t1: t + 1.9, params: { prop: h.key, at: "hand" } });
            holds.set(a, { ...h, at: "hand" });
          }
          ready.set(a, end);
          did.add(a);
          return;
        }
        does = h ? "present" : "lift";
      }
      if (does === "exit") {
        const cur = x.get(a)!;
        const sideName = cur < CENTRE ? "left" : "right";
        const d = Math.max(0.8, walkSeconds(OFF[sideName] - cur) * WALK_PACE);
        add({ actor: a, verb: "exit", t0: t, t1: t + d, params: { to: sideName } });
        exited.add(a);
        ready.set(a, t + d);
        did.add(a);
        return;
      }
      if (does === "emote") {
        const emotion = emotionOf(act.emotion) ?? "shocked";
        lastFace.set(a, emotion);
        ready.set(a, add({ actor: a, verb: "emote", t0: t, t1: t + 0.9, params: { emotion } }));
        emoteBeat.set(clips[clips.length - 1], bi);
        did.add(a);
        return;
      }
      if (!(ACTS as readonly string[]).includes(does) || !motionInfo(does)) {
        notes.push(`unknown act "${act.does}" for ${a}: ignored`);
        return;
      }
      if (does === "putdown") {
        const h = holds.get(a);
        if (!h) {
          notes.push(`${a} puts down nothing: ignored`);
          return;
        }
        const carriers = h.actor ? (heldBy.get(h.actor) ?? [a]) : [a];
        // A small thing is put down on a surface: step up to the nearest one first.
        if (carriers.length === 1 && spots.length && sitsOnSurface(ros.item.get(h.key))) {
          const ax = x.get(a)!;
          const spot = [...spots].sort((p, q) => Math.abs(p.x - ax) - Math.abs(q.x - ax))[0];
          const side = Math.sign(ax - spot.x) || -1;
          t = walk(a, Math.max(STAGE_X.min, Math.min(STAGE_X.max, spot.x + side * 70)), t);
          t = faceToward(a, spot.x, t);
          // The engine lands it on the surface when the holder's prop names a prop actor declared there.
          if (!declared.has(h.key)) {
            declare(h.key);
            const pa = actors.find((q) => q.id === h.key)!;
            pa.x = spot.x;
            pa.y = spot.y;
            spots.splice(spots.indexOf(spot), 1);
            notes.push(`${a} puts ${h.key} down on ${spot.piece}`);
          }
        }
        const end = Math.max(...carriers.map((c) => add({ actor: c, verb: "do", t0: t, t1: t + natural("putdown"), params: { motion: "putdown" } })));
        for (const c of carriers) {
          holds.set(c, null);
          ready.set(c, end);
          did.add(c);
        }
        if (h.actor) heldBy.delete(h.actor);
        return;
      }
      // Pressing, drawing and typing happen at the thing: step up beside it and face it.
      const thing = AT_THING.has(does) ? ros.resolve(act.prop ?? act.to).find((id) => !isChar(id) && x.has(id) && !heldBy.has(id)) : undefined;
      if (thing) {
        const px = x.get(thing)!;
        const side = Math.sign(x.get(a)! - px) || -1;
        const reach = does === "press" ? 120 : does === "present" ? 220 : 170;
        // Step up on a free side: never into someone already standing there (they keep MIN_GAP).
        const free = (tx: number) => [...x].every(([id, ox]) => id === a || id === thing || !isChar(id) || exited.has(id) || fore.has(id) || Math.abs(ox - tx) >= MIN_GAP);
        const spot = [px + side * reach, px - side * reach].find((tx) => tx >= STAGE_X.min && tx <= STAGE_X.max && free(tx));
        if (Math.abs(x.get(a)! - px) > reach + 60 && spot !== undefined) t = walk(a, spot, t);
        t = faceToward(a, px, t);
      } else if (["point", "present", "wave", "talk", "nod", "shrug", "clap", "react", "press"].includes(does) && toX !== undefined) t = faceToward(a, toX, t);
      const d = motionInfo(does)?.loop ? Math.min(2.2, Math.max(1.2, beat.seconds - 0.2)) : natural(does) / quick;
      const amp = groupAmp(a);
      ready.set(a, add({ actor: a, verb: "do", t0: t, t1: t + d, params: { motion: does, ...(quick > 1 && does !== "talk" ? { speed: quick } : {}), ...(amp !== 1 ? { amplitude: amp } : {}) } }));
      did.add(a);
    });

    // Faces: the model's valid asks, and the line's feeling on whom it is about in the main beat;
    // only where the motion's own face differs (the engine already gives each motion a face).
    const faceAt = (id: string, want: Emotion | undefined) => {
      if (!want || !x.has(id) || exited.has(id) || lastFace.get(id) === want) return;
      if (clips.some((c) => c.actor === id && c.verb === "emote" && c.t0 >= beatStart - 1e-6)) return;
      const first = clips
        .filter((c) => c.actor === id && c.t0 >= beatStart - 1e-6 && (c.verb === "do" || c.verb === "give" || c.verb === "hold"))
        .sort((p, q) => p.t0 - q.t0)[0];
      const own = first ? MOTION_FACE[first.verb === "do" ? String(first.params?.motion) : first.verb === "give" ? "give" : "lift"] : undefined;
      lastFace.set(id, want);
      if (own === want) return;
      const t = first ? first.t0 : beatStart + 0.1;
      add({ actor: id, verb: "emote", t0: t, t1: t + EMOTE_SECONDS, params: { emotion: want } });
      emoteBeat.set(clips[clips.length - 1], bi);
    };
    for (const act of actsHere) if (act.face && isChar(act.actor)) faceAt(act.actor, act.face);
    if (bi === mainBeat && mainActor && !actsHere.some((a) => a.actor === mainActor && a.face)) faceAt(mainActor, feeling);

    // Every character on stage does something in every beat but the hold.
    // The beat lasts until its main act and every walk are done; reactions may spill into the next beat.
    const mainClip = (c: Clip) => c.t0 >= beatStart - 1e-6 && (c.actor === focal || ["enter", "move", "exit", "give", "hold"].includes(c.verb));
    let end = Math.max(beatStart + beat.seconds, ...clips.filter(mainClip).map((c) => c.t1));
    {
      const focalX = focal && x.has(focal) ? x.get(focal)! : undefined;
      const focalMotion = clips.find((c) => c.actor === focal && c.t0 >= beatStart && c.verb === "do")?.params?.motion;
      for (const id of onStage()) {
        if (!isChar(id) || fore.has(id) || did.has(id) || clips.some((c) => c.actor === id && c.t1 > beatStart + 0.05 && c.t0 >= beatStart - 1e-6)) continue;
        const payoff = clips.some((c) => c.actor === focal && c.t0 >= beatStart - 1e-6 && (c.verb === "hold" || ["cheer", "clap", "jump", "present", "lift"].includes(String(c.params?.motion))));
        let motion = beat.kind === "reaction" ? (payoff || ["cheer", "clap", "jump"].includes(String(focalMotion)) ? "clap" : "nod") : "nod";
        if (lastFiller.get(id) === motion) motion = motion === "nod" ? "think" : "nod";
        let t = Math.max(ready.get(id) ?? beatStart, beatStart + 0.35) + groupLag(id);
        if (focalX !== undefined && focal !== id) t = faceToward(id, focalX, t);
        const d = natural(motion) / 1.25;
        if (t + d > end + 0.6) continue;
        ready.set(id, add({ actor: id, verb: "do", t0: t, t1: t + d, params: { motion, speed: 1.25 } }, true));
        lastFiller.set(id, motion);
      }
      end = Math.max(end, ...clips.filter(mainClip).map((c) => c.t1));
    }
    T = r2(end + (bi < b.beats.length - 1 ? 0.1 : 0));
    beatEnds[bi] = end;
  }

  /* nobody idle for long: fill gaps with a listening beat */
  let duration = r2(T + finalHold);
  const settled = duration - finalHold;
  for (const id of actors.map((a) => a.id).filter((q) => isChar(q) && !fore.has(q))) {
    for (let guard = 0; guard < 6; guard++) {
      const mine = clips.filter((c) => c.actor === id || (c.verb === "give" && c.params?.to === id)).sort((p, q) => p.t0 - q.t0);
      const enter = mine.find((c) => c.verb === "enter");
      const exit = mine.find((c) => c.verb === "exit");
      let from = enter ? enter.t1 : startIds.includes(id) ? 0 : Infinity;
      const until = exit ? exit.t0 : settled;
      let gap: [number, number] | null = null;
      for (const c of mine) {
        if (c.t0 - from > IDLE_MAX && c.t0 <= until) {
          gap = [from, c.t0];
          break;
        }
        from = Math.max(from, c.t1);
      }
      if (!gap && until - from > IDLE_MAX) gap = [from, until];
      if (!gap) break;
      const motion = lastFiller.get(id) === "nod" ? "think" : "nod";
      const t0 = gap[0] + 0.25;
      const d = Math.min(natural(motion), gap[1] - t0 - 0.05);
      if (d < 0.8) break;
      add({ actor: id, verb: "do", t0, t1: t0 + d, params: { motion, ...(d < natural(motion) - 0.05 ? { speed: r2(Math.min(2, natural(motion) / d)) } : {}) } }, true);
      lastFiller.set(id, motion);
    }
  }

  /* timing: fit the scene into SCENE_MIN..SCENE_MAX */
  const lastAction = Math.max(0, ...clips.filter((c) => c.verb !== "exit" && !(c.verb === "do" && motionInfo(String(c.params?.motion))?.loop)).map((c) => c.t1));
  duration = r2(Math.max(duration, lastAction + finalHold, SCENE_MIN, readSeconds(ctx.base.line)));
  if (duration > SCENE_MAX) {
    const f = Math.max(0.62, SCENE_MAX / duration);
    for (const c of clips) {
      c.t0 = r2(c.t0 * f);
      c.t1 = r2(c.t1 * f);
      if (c.verb === "do") c.params = { ...c.params, speed: r2(Math.min(2, (Number(c.params?.speed) || 1) / f)) };
    }
    duration = r2(Math.min(SCENE_MAX, duration * f));
    notes.push(`compressed by ${r2(f)} to fit ${SCENE_MAX}s`);
  }
  // Nothing but walks off and loops runs into the final hold: shorten (quicker) or cut what does.
  const holdFrom = Math.min(duration, SCENE_MAX) - Math.max(KEY_HOLD, ctx.last ? PAYOFF_HOLD - 0.05 : 0) - 0.05;
  for (const c of [...clips]) {
    if (c.t1 <= holdFrom || c.verb === "exit" || (c.verb === "do" && motionInfo(String(c.params?.motion))?.loop)) continue;
    const len = c.t1 - c.t0;
    const keep = holdFrom - c.t0;
    if (["do", "emote", "face"].includes(c.verb) && keep >= 0.5 && len / keep <= 2) {
      c.t1 = r2(holdFrom);
      if (c.verb === "do") c.params = { ...c.params, speed: r2(Math.min(2, (Number(c.params?.speed) || 1) * (len / keep))) };
    } else if ((c.verb === "hold" && keep >= 0.3) || (c.verb === "give" && keep >= 0.9) || (["move", "enter"].includes(c.verb) && keep >= 0.5 && len / keep <= 1.6)) {
      c.t1 = r2(holdFrom);
    } else if (c.filler || ["do", "emote", "face"].includes(c.verb)) {
      clips.splice(clips.indexOf(c), 1);
      notes.push(`cut ${c.actor} ${c.verb} that ran into the final hold`);
    }
  }

  if (duration > SCENE_MAX) {
    // Still too long: what starts in the final hold is cut.
    const cut = clips.filter((c) => c.t0 >= SCENE_MAX - finalHold);
    for (const c of cut) clips.splice(clips.indexOf(c), 1);
    duration = SCENE_MAX;
    notes.push(`cut ${cut.length} clips to fit ${SCENE_MAX}s`);
  }

  spanEmotes(clips, emoteBeat, beatEnds, duration, holdFrom);

  // A feeling the line names shows on whom it names, from its caption word to the final stillness.
  const caption = b.caption || ctx.base.line;
  const timing = captionTiming(caption, duration);
  const capWords = caption.split(/\s+/).filter(Boolean).map((w) => w.toLowerCase().replace(/[^a-z']/g, ""));
  const lineWords = ctx.base.line.split(/\s+/).filter(Boolean).map((w) => w.toLowerCase().replace(/[^a-z']/g, ""));
  const present = [...x.keys()].filter((id) => isChar(id) && !exited.has(id));
  const wordTime = (word: number) => {
    const w = lineWords[word];
    const ci = capWords[word] === w ? word : capWords.indexOf(w);
    return ci >= 0 && timing.starts[ci] !== undefined ? timing.starts[ci] : undefined;
  };
  /** Sets id's face to emotion over t0..t1, replacing what overlaps. */
  const setFace = (id: string, emotion: Emotion, t0: number, t1: number) => {
    for (const c of clips.filter((q) => q.actor === id && q.verb === "emote")) {
      if (c.t0 >= t0 - 1e-6 && c.t0 < t1 - 1e-6) clips.splice(clips.indexOf(c), 1);
      else if (c.t0 < t0 && c.t1 > t0) {
        if (t0 - c.t0 < 0.1) clips.splice(clips.indexOf(c), 1);
        else c.t1 = t0;
      }
    }
    clips.push({ id: "", actor: id, verb: "emote", t0, t1, params: { emotion } });
  };

  // A thing the line says breaks plays "break" at the word; the nearest named character reacts.
  for (const bw of breakWords(ctx.base.line)) {
    const m = [...ctx.base.mentions].filter((q) => q.end <= bw.at && isProp(ros.item.get(q.castId))).pop() ?? ctx.base.mentions.find((q) => isProp(ros.item.get(q.castId)));
    const prop = m && (ros.members.get(m.castId) ?? [m.castId]).find((id) => x.has(id) && !exited.has(id) && !heldBy.has(id));
    if (!prop) continue;
    // Until the engine has "break", a shake stands in (an unknown motion would fail the scene).
    const motion = motionInfo(BREAK_MOTION) ? BREAK_MOTION : "shake";
    const dur = motionInfo(BREAK_MOTION)?.duration ?? BREAK_SECONDS;
    const at = wordTime(bw.word) ?? holdFrom - dur;
    const t0 = r2(Math.max(0, Math.min(at, holdFrom - dur)));
    // Whatever else the prop was doing stops when it breaks.
    for (const c of clips.filter((q) => q.actor === prop && q.verb === "do")) {
      if (c.t0 >= t0 - 1e-6) clips.splice(clips.indexOf(c), 1);
      else if (c.t1 > t0) c.t1 = t0;
    }
    clips.push({ id: "", actor: prop, verb: "do", t0, t1: r2(t0 + dur), params: { motion } });
    const px = x.get(prop)!;
    const namedHere = named.flatMap((c) => ros.members.get(c.id) ?? []).filter((id) => present.includes(id));
    const reactor = (namedHere.length ? namedHere : present).slice().sort((p1, p2) => Math.abs(x.get(p1)! - px) - Math.abs(x.get(p2)! - px))[0];
    if (reactor) {
      const tr = r2(Math.min(t0 + 0.2, holdFrom - natural("react")));
      const te = r2(tr + natural("react"));
      for (const c of clips.filter((q) => q.actor === reactor && q.verb === "do" && q.t1 > tr && q.t0 < te)) clips.splice(clips.indexOf(c), 1);
      clips.push({ id: "", actor: reactor, verb: "face", t0: r2(Math.max(0, tr - 0.25)), t1: tr, params: { dir: px < x.get(reactor)! ? "left" : "right" } });
      clips.push({ id: "", actor: reactor, verb: "do", t0: tr, t1: te, params: { motion: "react" } });
      setFace(reactor, "shocked", tr, r2(Math.min(holdFrom, tr + EMOTE_MIN)));
    }
    notes.push(`${prop} breaks at ${t0}s${reactor ? `; ${reactor} reacts` : ""}`);
  }

  for (const f of namedFeelings(ctx.base.line)) {
    let who: string[];
    if (f.everyone) who = present;
    else {
      // Whom it is about: the last character named before the feeling word, else the scene's lead.
      const m = [...ctx.base.mentions].filter((q) => q.end <= f.at && ros.item.get(q.castId)?.kind === "character").pop();
      const ids = m ? (ros.members.get(m.castId) ?? []) : mainActor ? [mainActor] : [];
      who = ids.filter((id) => present.includes(id));
    }
    if (!who.length) continue;
    // The word's place in the caption (the same words unless the caption was rewritten).
    const at = wordTime(f.word) ?? holdFrom - EMOTE_MIN;
    const t0 = r2(Math.max(0, Math.min(at, holdFrom - EMOTE_MIN)));
    const t1 = r2(holdFrom);
    for (const id of who) setFace(id, f.emotion, t0, t1);
    notes.push(`line feeling: ${who.join(", ")} ${f.emotion} from ${t0}s`);

    // Bystanders follow a heavy mood: no smiles or celebrating while the named one is worried or sad.
    if (!f.everyone && NEGATIVE.has(f.emotion)) {
      const target = who[0];
      const tx = x.get(target)!;
      for (const id of present.filter((q) => !who.includes(q))) {
        for (const c of clips.filter((q) => q.actor === id && q.verb === "emote" && ["happy", "proud", "warm"].includes(String(q.params?.emotion)))) clips.splice(clips.indexOf(c), 1);
        for (const c of clips.filter((q) => q.actor === id && q.verb === "do" && CHEERFUL.has(String(q.params?.motion)))) {
          // A look toward the one in trouble instead.
          const i = clips.indexOf(c);
          clips.splice(i, 1, { ...c, verb: "face", t1: r2(Math.min(c.t1, c.t0 + 0.3)), params: { dir: tx < x.get(id)! ? "left" : "right" } });
        }
        setFace(id, "worried", t0, t1);
      }
    }
  }

  // On stage, or a prop actor waiting on a surface for the hands that hold it (see put-down).
  const placed = actors.filter((a) => x.has(a.id) || (a.y !== undefined && a.x !== undefined));
  const out = clips.filter((c) => x.has(c.actor)).map((c) => ({ actor: c.actor, verb: c.verb, t0: c.t0, t1: c.t1, ...(c.params ? { params: c.params } : {}) }));
  return {
    scene: {
      duration,
      actors: placed,
      clips: out,
      camera: [],
      caption: { text: b.caption ?? "", position: "bottom" },
    },
    notes,
    staged,
  };
}

/**
 * Emotes (face only in the engine) hold their face for their beat: to the beat's end, at least
 * EMOTE_MIN, never past the actor's next emote or into the final stillness; then a short neutral
 * emote lets the face go.
 */
function spanEmotes(clips: (Clip & { filler?: boolean })[], beatOf: Map<Clip, number>, beatEnds: number[], duration: number, holdFrom: number): void {
  const emotes = clips.filter((c) => c.verb === "emote" && beatOf.has(c)).sort((p, q) => p.t0 - q.t0);
  for (const c of emotes) {
    const mine = clips.filter((o) => o.actor === c.actor && o !== c);
    // Nothing acts in the final hold: a face set before it simply stays (the engine keeps the last face).
    const end = Math.min(duration, holdFrom);
    const nextEmote = Math.min(end, ...mine.filter((o) => o.verb === "emote" && o.t0 > c.t0 + 1e-6).map((o) => o.t0));
    const beatEnd = beatEnds[beatOf.get(c)!] ?? duration;
    c.t1 = r2(Math.max(c.t0 + EMOTE_SECONDS, Math.min(nextEmote, Math.max(beatEnd, c.t0 + EMOTE_MIN))));
    // Let the face go when the span ends, unless the next face or the final hold follows at once.
    if (c.params?.emotion !== "neutral" && c.t1 + EMOTE_SECONDS <= end && nextEmote - c.t1 > EMOTE_SECONDS) {
      clips.push({ id: "", actor: c.actor, verb: "emote", t0: c.t1, t1: r2(c.t1 + EMOTE_SECONDS), params: { emotion: "neutral" } });
    }
  }
}

/** A group member's start lag (seconds) and amplitude spread, seeded by its id. */
export const GROUP_LAG = { min: 0.06, max: 0.15 } as const;
export const GROUP_AMP = 0.1;
function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

/** Acts that tie two figures together at one depth (hands meet) or to a thing on the floor. */
const LEVEL_ACTS = new Set(["give", "take", "lift", "pick-up", "putdown", "press", "write", "type"]);

/**
 * Who steps upstage (the back row) so the cast stands in depth: with two on stage one of them,
 * with more about half, never the lead, whom the line is about (when one figure), anyone who holds,
 * hands over, receives, lifts or works at a thing, or a foreground watcher. Group members alternate
 * (a loose cluster), and no two picked stand next to each other in the lineup.
 */
export function stagger(b: Blocking, ros: Roster, who: { lead: Set<string>; about: string[]; fore: Set<string>; back: Set<string> }): string[] {
  const isChar = (id: string) => ros.item.get(id)?.kind === "character";
  // Lineup order across the scene: the opening, then each beat's lineup and actors as they come.
  const order: string[] = [];
  const see = (id: string) => isChar(id) && !who.fore.has(id) && !order.includes(id) && order.push(id);
  b.start.forEach(see);
  for (const bt of b.beats) {
    bt.lineup.forEach(see);
    bt.acts.forEach((a) => see(a.actor));
  }
  // Most on stage at once (nobody leaves for long in a short scene).
  const most = order.length;
  if (most < 2) return [];
  const tied = new Set<string>([...b.holding.keys()]);
  for (const bt of b.beats)
    for (const a of bt.acts) {
      if (!LEVEL_ACTS.has(a.does)) continue;
      tied.add(a.actor);
      if (a.does === "give" || a.does === "take") for (const id of ros.resolve(a.to)) tied.add(id);
    }
  const about = who.about.length === 1 ? new Set(who.about) : new Set<string>();
  const ok = (id: string) => !who.lead.has(id) && !about.has(id) && !tied.has(id) && !who.back.has(id);
  const want = Math.max(1, Math.floor(most / 2)) - [...who.back].filter((id) => order.includes(id)).length;
  if (want <= 0) return [];
  // Group members first (every other one), then the others; never two neighbours in the lineup.
  const memberNo = (id: string) => (ros.members.get(ros.item.get(id)!.id) ?? []).indexOf(id);
  const pool = order.filter(ok).sort((p, q) => Number(memberNo(q) % 2 === 1) - Number(memberNo(p) % 2 === 1));
  const out: string[] = [];
  const upstage = (id: string) => who.back.has(id) || out.includes(id);
  for (const id of pool) {
    if (out.length >= want) break;
    const i = order.indexOf(id);
    if ((i > 0 && upstage(order[i - 1])) || (i < order.length - 1 && upstage(order[i + 1]))) continue;
    // Somebody stays downstage: a pair keeps one in front, a row keeps at least two.
    if (order.filter((q) => !upstage(q)).length - 1 < (most === 2 ? 1 : 2)) break;
    out.push(id);
  }
  return out;
}

/** Counts for the evidence run: clips per character actor and the longest idle stretch. */
export function actingReport(doc: SceneDoc, cast: CastItem[]): { actor: string; clips: number; idle: number }[] {
  const chars = new Set(cast.filter((c) => c.kind === "character").map((c) => c.id));
  return doc.actors
    .filter((a) => chars.has(a.rig))
    .map((a) => {
      const mine = doc.clips.filter((c) => c.actor === a.id || (c.verb === "give" && c.params?.to === a.id)).sort((p, q) => p.t0 - q.t0);
      const enter = mine.find((c) => c.verb === "enter");
      let from = enter ? enter.t1 : 0;
      let idle = 0;
      for (const c of mine) {
        idle = Math.max(idle, c.t0 - from);
        from = Math.max(from, c.t1);
      }
      idle = Math.max(idle, doc.duration - KEY_HOLD - from);
      return { actor: a.id, clips: mine.length, idle: r2(Math.max(0, idle)) };
    });
}
