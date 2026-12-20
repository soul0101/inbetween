/**
 * Scene evaluation: compiles a scene's clips into per-actor timelines (memoised per scene)
 * and evaluates any time t purely (same inputs, deep-equal frame).
 *
 * Characters are authored facing screen-right; facing left mirrors the POSE (never the
 * drawing), and a `look` channel moves eyes and shoes toward the direction of travel.
 * Actors whose rig is a key of `scene.props` are prop actors (props and imported drawings).
 */
import { accentMarks } from "./accents";
import { ease, smoothstep } from "./easing";
import { anchorWorld, boneTransforms, jointWorld } from "./fk";
import { KIT_SCALE, NOMINAL_GEOMETRY } from "./kit/house";
import { stowChannel } from "./kit/character";
import { blendPoses, restPose, sampleMotion } from "./motion";
import { CAPTION_V2, captionChunkAt, captionChunks, captionTiming } from "./captions";
import { emotionOf, faceAt, motionHands } from "./acting";
import { armAngles, solveLegs } from "./motions/author";
import { ARM_BONES, ARMS_UP, LIFT_GRAB, ONE_HAND, PUT_RELEASE, PUT_RELEASE_HIGH, WALK_DEFAULT_STRIDE, WALK_PASSING, WALKS, walkAdvance, WALK_STRIDES, mirrorPose } from "./motions/biped";
import { getMotion, hasMotion } from "./motions";
import { isSecondary, planSecondary, type SecondaryActor } from "./secondary";
import { TURN_TO, setYaw } from "./turn";
import type { ActorFrame, CaptionWord, Clip, Motion, PieceFit, Pose, Prop, Rig, Scene, SceneActor, SceneFrame, Vec2 } from "./types";
import { STAGE } from "./types";
import { svgBox } from "./svgbbox";

/** Stage x just outside the frame, for enter/exit. */
export const OFFSTAGE = { left: -160, right: STAGE.width + 160 } as const;
const DEFAULT_GROUND = 924;
/** Depth rows: a back-row actor stands this far up the floor (stage px) at this scale. */
export const BACK_ROW = { lift: 42, scale: 0.88, mute: 0.1 } as const;
/**
 * The fore row: a watcher on the foreground plane, larger than the cast and cropped by the
 * bottom of the frame at the chest; tinted toward the shade colour and a little out of focus.
 * `feet` is the frame-space y of the feet before the plane's own zoom; `depth` its parallax.
 */
export const FORE_ROW = { scale: 1.4, feet: 1535, depth: 1.3, tint: 0.2, blur: 1.5 } as const;
/** World y of the floor line every plane is pinned to when the camera zooms (the set's floor). */
const PLANE_PIN_Y = 816;
const rowK = (a: SceneActor) => (a.row === "back" ? BACK_ROW.scale : 1);
const rowLift = (a: SceneActor) => (a.row === "back" ? BACK_ROW.lift : 0);

/** Delay between entrances that start together. */
export const ENTER_STAGGER = 0.08;
const TURN_TIME = 0.22;

type Side = "L" | "R";
/** "waist": a big load carried low in front by several (it covers their middles, not their faces). */
type HoldAt = "hand" | "chest" | "overhead" | "waist";
/** A prop drawn at least this tall (stage px) is a big load: carried by several, it goes low in front. */
const BIG_LOAD = 200;
/** A thing narrower than this (stage px) is held up in one hand. */
const ONE_HAND_UP = 60;
/** Held up in both hands, a thing up to this wide (stage px) is gripped by its sides. */
const SIDES_MAX = 150;

/* ------------------------------------------------------------------ */
/* Walk calibration                                                    */
/* ------------------------------------------------------------------ */

const advanceCache = new WeakMap<Rig, number[]>();

/** Body advance per walk cycle on this rig for every stride variant, measured with FK. */
function advances(rig: Rig): number[] {
  const hit = advanceCache.get(rig);
  if (hit) return hit;
  const out = WALKS.map((walk) => {
    const ankleX = (phase: number) => jointWorld(rig, boneTransforms(rig, sampleMotion(walk, phase * walk.duration)), "foot.L").x;
    return (ankleX(0.15) - ankleX(0.4)) / 0.25;
  });
  advanceCache.set(rig, out);
  return out;
}

/** Character units travelled per cycle of the default walk on this rig. */
export function walkCycleAdvance(rig: Rig): number {
  return advances(rig)[WALK_STRIDES.indexOf(WALK_DEFAULT_STRIDE)];
}

/** Natural walking speed in character units per second on the default build (brisk explainer pace). */
export const NATURAL_WALK_SPEED = 180;

/** A comfortable duration for walking a distance (stage units) at the natural pace. */
export function naturalWalkDuration(rig: Rig, distance: number, scale = 1): number {
  const rigK = walkCycleAdvance(rig) / walkAdvance(WALK_DEFAULT_STRIDE);
  const D = Math.abs(distance) / (scale * (rig.scale ?? 1));
  return Math.max(0.5, D / (NATURAL_WALK_SPEED * rigK) + 0.25);
}

/** Choose a stride variant and a whole number of steps for a walk of D character units in T seconds. */
export function planWalk(rig: Rig, D: number, T: number): { variant: number; steps: number } {
  const adv = advances(rig);
  const nominal = walkAdvance(WALK_DEFAULT_STRIDE);
  const rigK = adv[WALK_STRIDES.indexOf(WALK_DEFAULT_STRIDE)] / nominal;
  const v = D / Math.max(T, 1e-3);
  // Longer steps when faster (step length grows with the square root of speed).
  const target = Math.min(66, Math.max(18, 52 * Math.sqrt(v / (NATURAL_WALK_SPEED * rigK)))) * rigK;
  let best = { variant: 2, steps: 1, err: Infinity };
  for (let n = Math.max(1, Math.floor(D / (target * 1.6))); n <= Math.max(1, Math.ceil(D / (target * 0.6))); n++) {
    const step = D / n;
    adv.forEach((a, i) => {
      const err = Math.abs(a / 2 - step) / (a / 2) + 0.35 * Math.abs(Math.log(step / target));
      if (err < best.err) best = { variant: i, steps: n, err };
    });
  }
  return { variant: best.variant, steps: best.steps };
}

/* ------------------------------------------------------------------ */
/* Compile                                                             */
/* ------------------------------------------------------------------ */

interface Event<T> {
  t: number;
  value: T;
}
interface MoveSeg {
  clip: Clip;
  from: number;
  to: number;
  toY?: number;
  fromY?: number;
}
export interface Hold {
  key: string;
  /** Prop actor id when the held thing is a prop actor. */
  actor?: string;
  /** "auto": the hand away from where the character faces (the front hand stays free for gestures). */
  hand: Side | "both" | "auto";
  at: HoldAt;
  /** A pass from the other hand (prop glides between hands for a moment). */
  from?: { hand: Side; t: number };
  /** When the hands close on it (attach blend starts). */
  grab: number;
  /** Lift clip window, when the pickup is animated. */
  lift?: { t0: number; t1: number; motion: string };
  /** A crew carry: stage px from this carrier to the middle of the crew (the hands reach that way). */
  reach?: number;
  /** Taken up from a surface (the prop actor's own y): the lift reaches there, not to the floor. */
  surface?: Surface;
  /** Held up in both hands by one person: the hands close on its sides. */
  sides?: boolean;
}
/** Where a put-down sets its prop when the prop actor stands on a surface (its own `y`, and `x` if given). */
interface Surface {
  y: number;
  x?: number;
  key: string;
  at: HoldAt;
  hand: Hold["hand"];
  /** The prop actor's scale (row included). */
  scale: number;
}
interface Synthetic {
  clip: Clip;
  motion: string;
  /** Mirror the motion (authored for the right hand). */
  mirror: boolean;
  absolute: boolean;
}
interface CharTL {
  kind: "rig";
  actor: SceneActor;
  x0: number;
  moves: MoveSeg[];
  facing: Event<1 | -1>[];
  holds: Event<Hold | null>[];
  y: Event<number>[];
  scale: Event<number>[];
  clips: Clip[];
  synth: Synthetic[];
  /** Put-down windows: the hold overlay fades out from t0 and the hands let go at rel. */
  putdowns: { t0: number; rel: number; high: boolean; surface?: Surface }[];
  /** Hand-offs to another actor: around `mid` the prop travels from this hand to theirs. */
  gives: { to: string; mid: number; hand: Side; hold: Hold }[];
  /** Code-owned secondary motion between this actor's clips (see secondary.ts); never counts as acting. */
  extra: Clip[];
}
interface PropTL {
  kind: "prop";
  actor: SceneActor;
  x0: number;
  y0: number | null;
  moves: MoveSeg[];
  scale: Event<number>[];
  enter?: { clip: Clip; style: string; from: number };
  exit?: { clip: Clip; style: string; to: number };
  clips: Clip[];
  /** Holder sets over time. */
  holders: Event<{ ids: string[]; hold: Hold | null }>[];
  /** Releases (holders became empty): the prop falls from the last grip. */
  releases: { t: number; by: string[] }[];
  /** Hidden before this time (a held prop that becomes its own actor when put down). */
  appear?: number;
  /** Created by a put-down of a held prop: attaches to its holder at once. */
  synthetic?: boolean;
}
type TL = CharTL | PropTL;

const compiled = new WeakMap<Scene, Map<string, Map<string, TL>>>();
const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const side = (v: unknown, d: "left" | "right") => (v === "left" || v === "right" ? v : d);
const isProp = (scene: Scene, a: SceneActor) => !!scene.props?.[a.rig];

/** Clips sorted by start, with simultaneous entrances staggered by 80 ms. */
export function preparedClips(scene: Scene): Clip[] {
  const sorted = scene.clips
    .map((c, i) => ({ c, i }))
    .sort((a, b) => a.c.t0 - b.c.t0 || a.i - b.i)
    .map(({ c }) => c);
  const groups = new Map<number, number>();
  const order = new Map(scene.actors.map((a, i) => [a.id, i]));
  const enters = sorted.filter((c) => c.verb === "enter").sort((a, b) => a.t0 - b.t0 || (order.get(a.actor) ?? 0) - (order.get(b.actor) ?? 0));
  const shift = new Map<Clip, number>();
  for (const c of enters) {
    const key = Math.round(c.t0 * 1000);
    const n = groups.get(key) ?? 0;
    groups.set(key, n + 1);
    if (n > 0) shift.set(c, n * ENTER_STAGGER);
  }
  return crewLanding(
    scene,
    sorted.map((c) => {
      const s = shift.get(c);
      return s ? { ...c, t0: c.t0 + s, t1: c.t1 + s } : c;
    }),
  );
}

/** A figure's torso half-width (stage px): a load set down over it hides it. */
const TORSO_HALF = 36;

/**
 * A load carried by several and put down lands at its declared x (the crew walks it there), or, when
 * a figure's final spot would stand behind it, in the nearest free gap. The crew's last positioning
 * before the put-down is shifted by the same amount so they carry it there together.
 */
function crewLanding(scene: Scene, clips: Clip[]): Clip[] {
  let out = clips;
  for (const pa of scene.actors) {
    const prop = isProp(scene, pa) ? scene.props![pa.rig] : undefined;
    if (!prop || typeof pa.y === "number") continue;
    const holds = out.filter((c) => c.verb === "hold" && c.params?.prop === pa.id && c.params?.at !== "hand");
    const crew = [...new Set(holds.map((c) => c.actor))];
    if (crew.length < 2) continue;
    const puts = out.filter((c) => crew.includes(c.actor) && c.verb === "do" && c.params?.motion === "putdown" && holds.some((h) => h.actor === c.actor && h.t0 <= c.t0));
    if (puts.length < 2) continue;
    const tPut = Math.min(...puts.map((c) => c.t0));
    const posClip = (id: string, before: number) =>
      [...out].reverse().find((c) => c.actor === id && (c.verb === "enter" || c.verb === "move") && c.t0 < before && typeof c.params?.x === "number");
    const xAtPut = (id: string) => {
      const c = posClip(id, tPut);
      return c ? (c.params!.x as number) : scene.actors.find((a) => a.id === id)?.x;
    };
    const xs = crew.map(xAtPut);
    if (xs.some((x) => x === undefined)) continue;
    const mid = (xs as number[]).reduce((a, b) => a + b, 0) / xs.length;
    const hw = (prop.bounds.w / 2) * (prop.scale ?? 1) * KIT_SCALE * (pa.scale ?? 1) * rowK(pa);
    // Where everyone else ends up (final spots), and other things standing on the floor.
    const taken: [number, number][] = [];
    for (const a of scene.actors) {
      if (a.id === pa.id || a.row) continue;
      if (out.some((c) => c.actor === a.id && c.verb === "exit")) continue;
      const last = [...out].reverse().find((c) => c.actor === a.id && (c.verb === "enter" || c.verb === "move") && typeof c.params?.x === "number");
      const x = last ? (last.params!.x as number) : a.x;
      if (x === undefined) continue;
      if (isProp(scene, a)) {
        if (typeof a.y === "number" || out.some((c) => c.verb === "hold" && c.params?.prop === a.id)) continue;
        const q = scene.props![a.rig];
        const h = (q.bounds.w / 2) * (q.scale ?? 1) * KIT_SCALE * (a.scale ?? 1);
        taken.push([x - h, x + h]);
      } else taken.push([x - TORSO_HALF * (a.scale ?? 1), x + TORSO_HALF * (a.scale ?? 1)]);
    }
    const m = 4;
    const free = (L: number) => L - hw >= 20 && L + hw <= STAGE.width - 20 && taken.every(([l, r]) => L + hw + m <= l || L - hw - m >= r);
    const L0 = pa.x ?? mid;
    let L = L0;
    if (!free(L0)) {
      const cands = taken.flatMap(([l, r]) => [r + hw + m + 1, l - hw - m - 1]).filter(free);
      if (!cands.length) continue;
      L = cands.reduce((a, b) => (Math.abs(b - L0) < Math.abs(a - L0) ? b : a));
    }
    const delta = L - mid;
    if (Math.abs(delta) < 1) continue;
    const shifted = new Map<Clip, Clip>();
    for (const id of crew) {
      const c = posClip(id, tPut);
      if (c) shifted.set(c, { ...c, params: { ...c.params, x: (c.params!.x as number) + delta } });
    }
    // Without a clip to shift (they start holding it in place) the scene's own spots stand.
    out = out.map((c) => shifted.get(c) ?? c);
  }
  return out;
}

/**
 * Compile clips into per-actor timelines. `off` is where entrances start and exits end
 * (evaluateScene passes just outside the framed view; the default is just outside the stage).
 */
export function compileScene(scene: Scene, off: { left: number; right: number } = OFFSTAGE): Map<string, TL> {
  const key = `${off.left},${off.right}`;
  let byOff = compiled.get(scene);
  if (!byOff) compiled.set(scene, (byOff = new Map()));
  const hit = byOff.get(key);
  if (hit) return hit;
  const out = new Map<string, TL>();
  const clips = preparedClips(scene);
  const ground = scene.groundY ?? DEFAULT_GROUND;
  const run = new Map<string, { x: number; hold: Hold | null; facing: 1 | -1 }>();

  for (const actor of scene.actors) {
    const firstEnter = clips.find((c) => c.actor === actor.id && c.verb === "enter");
    const prop = isProp(scene, actor);
    const enterFrom = side(firstEnter?.params?.from, "left");
    const style = String(firstEnter?.params?.style ?? (prop ? "pop" : "walk"));
    const x0 =
      actor.x ??
      (firstEnter
        ? !prop || style === "slide"
          ? off[enterFrom]
          : num(firstEnter.params?.x, STAGE.width / 2)
        : STAGE.width / 2);
    if (prop) {
      out.set(actor.id, { kind: "prop", actor, x0, y0: actor.y ?? (actor.row === "back" ? ground - BACK_ROW.lift : null), moves: [], scale: [{ t: -Infinity, value: (actor.scale ?? 1) * rowK(actor) }], clips: [], holders: [{ t: -Infinity, value: { ids: [], hold: null } }], releases: [] });
    } else {
      out.set(actor.id, {
        kind: "rig",
        actor,
        x0,
        moves: [],
        facing: [{ t: -Infinity, value: actor.facing ?? 1 }],
        holds: [{ t: -Infinity, value: actor.prop ? { key: actor.prop, hand: actor.hand === "L" || actor.hand === "R" ? actor.hand : "auto", at: "hand", grab: -Infinity } : null }],
        y: [{ t: -Infinity, value: actor.y ?? ground - rowLift(actor) }],
        scale: [{ t: -Infinity, value: (actor.scale ?? 1) * rowK(actor) }],
        clips: [],
        synth: [],
        putdowns: [],
        gives: [],
        extra: [],
      });
    }
    run.set(actor.id, { x: x0, hold: null, facing: actor.facing ?? 1 });
    const tl = out.get(actor.id)!;
    if (tl.kind === "rig") run.get(actor.id)!.hold = tl.holds[0].value;
  }

  // Holder bookkeeping for prop actors.
  const holderSet = new Map<string, Set<string>>();
  const heldSince = new Map<string, number>();
  // A character whose `prop` names a prop actor holds that actor from the start (so a put-down sets it
  // where the scene placed it, e.g. on a desk).
  for (const a of scene.actors) {
    const tl = out.get(a.id);
    const target = a.prop ? scene.actors.find((q) => q.id === a.prop && isProp(scene, q)) : undefined;
    const ptl = target ? out.get(target.id) : undefined;
    if (!target || tl?.kind !== "rig" || ptl?.kind !== "prop" || holderSet.get(target.id)?.size) continue;
    const hold: Hold = { ...tl.holds[0].value!, key: target.rig, actor: target.id };
    tl.holds[0] = { t: -Infinity, value: hold };
    run.get(a.id)!.hold = hold;
    holderSet.set(target.id, new Set([a.id]));
    heldSince.set(target.id, -Infinity);
    ptl.holders[0] = { t: -Infinity, value: { ids: [a.id], hold } };
  }
  const setHolders = (propId: string, t: number, hold: Hold | null) => {
    const p = out.get(propId);
    if (!p || p.kind !== "prop") return;
    const ids = [...(holderSet.get(propId) ?? [])].sort((a, b) => scene.actors.findIndex((x) => x.id === a) - scene.actors.findIndex((x) => x.id === b));
    const before = p.holders[p.holders.length - 1].value;
    // Holders that let go at the same instant release together (a crew's put-down lands in their middle).
    const prior = [...p.holders].reverse().find((h) => h.t < t - 1e-6)?.value ?? before;
    if (before.ids.length > 0 && ids.length === 0) p.releases.push({ t, by: [...new Set([...prior.ids, ...before.ids])] });
    p.holders.push({ t, value: { ids, hold: ids.length ? (hold ?? before.hold) : null } });
  };
  const release = (charId: string, t: number) => {
    const r = run.get(charId)!;
    const tl = out.get(charId) as CharTL;
    if (!r.hold) return;
    const old = r.hold;
    tl.holds.push({ t, value: null });
    r.hold = null;
    if (old.actor) {
      holderSet.get(old.actor)?.delete(charId);
      setHolders(old.actor, t, null);
    }
  };

  for (const clip of clips) {
    const tl = out.get(clip.actor);
    const r = run.get(clip.actor);
    if (!tl || !r) continue;
    const p = clip.params ?? {};
    tl.clips.push(clip);

    if (tl.kind === "prop") {
      switch (clip.verb) {
        case "enter": {
          const style = String(p.style ?? "pop");
          const to = num(p.x, style === "slide" ? STAGE.width / 2 : r.x);
          const from = style === "slide" ? off[side(p.from, "left")] : to;
          tl.enter = { clip, style, from };
          tl.moves.push({ clip, from, to, toY: typeof p.y === "number" ? p.y : undefined });
          r.x = to;
          break;
        }
        case "exit": {
          const style = String(p.style ?? "pop");
          const to = style === "slide" ? off[side(p.to, r.x < STAGE.width / 2 ? "left" : "right")] : r.x;
          tl.exit = { clip, style, to };
          if (to !== r.x) tl.moves.push({ clip, from: r.x, to });
          break;
        }
        case "move":
          tl.moves.push({ clip, from: r.x, to: num(p.x, r.x), toY: typeof p.y === "number" ? p.y : undefined });
          r.x = num(p.x, r.x);
          break;
        case "set":
          if (typeof p.x === "number") {
            tl.moves.push({ clip: { ...clip, t1: clip.t0 }, from: p.x, to: p.x, toY: typeof p.y === "number" ? p.y : undefined });
            r.x = p.x;
          }
          if (typeof p.scale === "number") tl.scale.push({ t: clip.t0, value: p.scale * rowK(tl.actor) });
          break;
        default:
          break;
      }
      continue;
    }

    const walkTo = (from: number, to: number) => {
      tl.moves.push({ clip, from, to });
      if (to !== from) {
        const f = to > from ? 1 : -1;
        tl.facing.push({ t: clip.t0, value: f });
        r.facing = f;
      }
      r.x = to;
    };
    switch (clip.verb) {
      case "enter":
        walkTo(off[side(p.from, "left")], num(p.x, STAGE.width / 2));
        break;
      case "move":
        walkTo(r.x, num(p.x, r.x));
        break;
      case "exit":
        walkTo(r.x, off[side(p.to, r.x < STAGE.width / 2 ? "left" : "right")]);
        break;
      case "face": {
        const flip = clip.t0 + 0.3 * (clip.t1 - clip.t0);
        const f = p.dir === "left" || p.dir === -1 ? -1 : 1;
        tl.facing.push({ t: flip, value: f });
        r.facing = f;
        break;
      }
      case "hold":
      case "set": {
        if (clip.verb === "set") {
          if (typeof p.x === "number") {
            tl.moves.push({ clip: { ...clip, t1: clip.t0 }, from: p.x, to: p.x });
            r.x = p.x;
          }
          if (typeof p.y === "number") tl.y.push({ t: clip.t0, value: p.y });
          const fv = p.facing === "left" ? -1 : p.facing === "right" ? 1 : p.facing;
          if (fv === 1 || fv === -1) {
            tl.facing.push({ t: clip.t0, value: fv });
            r.facing = fv;
          }
          if (typeof p.scale === "number") tl.scale.push({ t: clip.t0, value: p.scale * rowK(tl.actor) });
          if (!("prop" in p)) break;
        }
        const key = p.prop;
        if (key === null || key === undefined || key === "") {
          release(clip.actor, clip.t0);
          break;
        }
        if (typeof key !== "string") break;
        release(clip.actor, clip.t0);
        const target = scene.actors.find((a) => a.id === key && isProp(scene, a));
        const propKey = target ? target.rig : key;
        let at: HoldAt = p.at === "overhead" || p.at === "chest" ? p.at : p.at === "hand" ? "hand" : target ? "chest" : "hand";
        // A big load taken up by several, or any load several take at chest height, is carried low in
        // front of them (overhead stays overhead for smaller things).
        let reach: number | undefined;
        if (target && at !== "hand") {
          const big = scene.props?.[target.rig];
          const tall = big ? big.bounds.h * (big.scale ?? 1) * KIT_SCALE * (target.scale ?? 1) : 0;
          const crew = [...new Set([...(holderSet.get(target.id) ?? []), ...clips.filter((c) => c.verb === "hold" && c.params?.prop === target.id && Math.abs(c.t0 - clip.t0) < 0.1).map((c) => c.actor)])].filter((id) => run.has(id));
          // At chest height between several it would sit behind them at their faces: carried low too.
          if ((tall >= BIG_LOAD || at === "chest") && crew.length >= 2) {
            at = "waist";
            const mid = crew.reduce((a, id) => a + run.get(id)!.x, 0) / crew.length;
            reach = mid - r.x;
          }
        }
        const handParam = p.hand === "L" || p.hand === "R" || p.hand === "both" ? p.hand : null;
        // A small thing held up by one person is raised in one hand (the one already holding it), the
        // other arm free; two hands only for something wide enough to need them.
        const small = (() => {
          const pr = scene.props?.[propKey];
          if (!pr) return false;
          const w = pr.bounds.w * (pr.scale ?? 1) * KIT_SCALE * (target?.scale ?? 1);
          return w < ONE_HAND_UP && (holderSet.get(target?.id ?? "")?.size ?? 0) === 0;
        })();
        const oneUp = at === "overhead" && !handParam && small && !clips.some((c) => c !== clip && c.verb === "hold" && c.params?.prop === p.prop && Math.abs(c.t0 - clip.t0) < 0.1);
        const prevHand = r.hold && r.hold.key === propKey && (r.hold.hand === "L" || r.hold.hand === "R") ? r.hold.hand : undefined;
        const hand: Hold["hand"] = handParam ?? (oneUp ? (prevHand ?? "auto") : at === "hand" ? "auto" : "both");
        const alone = !clips.some((c) => c !== clip && c.verb === "hold" && c.params?.prop === p.prop && Math.abs(c.t0 - clip.t0) < 0.1) && (holderSet.get(target?.id ?? "")?.size ?? 0) === 0;
        const sides = at === "overhead" && hand === "both" && alone && (() => {
          const pr = scene.props?.[propKey];
          return !!pr && pr.bounds.w * (pr.scale ?? 1) * KIT_SCALE * (target?.scale ?? 1) <= SIDES_MAX;
        })();
        const dur = clip.t1 - clip.t0;
        // Joining a carry that is already under way attaches at once; holds that start together lift together.
        const since = target ? heldSince.get(target.id) : undefined;
        const alreadyHeld = target ? (holderSet.get(target.id)?.size ?? 0) > 0 && since !== undefined && since < clip.t0 - 0.05 : false;
        const doLift = clip.verb === "hold" && !!target && !alreadyHeld && dur >= 0.6 && at !== "hand";
        const hold: Hold = {
          key: propKey,
          actor: target?.id,
          hand,
          at,
          grab: doLift ? clip.t0 + LIFT_GRAB * dur : clip.t0,
          lift: doLift ? { t0: clip.t0, t1: clip.t1, motion: at === "overhead" ? "lift" : at === "waist" ? "lift.low" : "lift.chest" } : undefined,
          ...(reach !== undefined ? { reach } : {}),
          ...(sides ? { sides: true } : {}),
          ...(doLift && target && typeof target.y === "number"
            ? { surface: { y: target.y, x: target.x, key: target.rig, at, hand, scale: (target.scale ?? 1) * rowK(target) } }
            : {}),
        };
        tl.holds.push({ t: clip.t0, value: hold });
        r.hold = hold;
        if (target) {
          if (!holderSet.get(target.id)?.size) heldSince.set(target.id, clip.t0);
          if (!holderSet.has(target.id)) holderSet.set(target.id, new Set());
          holderSet.get(target.id)!.add(clip.actor);
          setHolders(target.id, hold.grab, hold);
        }
        break;
      }
      case "give": {
        const to = typeof p.to === "string" ? p.to : null;
        const rt = to ? out.get(to) : undefined;
        const held = r.hold;
        if (!to || !rt || rt.kind !== "rig" || !held) break;
        const mid = (clip.t0 + clip.t1) / 2;
        // Give with the front hand; a prop in the back hand passes across first.
        const front: Side = r.facing === 1 ? "R" : "L";
        const giverHand: Side = held.hand === "L" || held.hand === "R" ? held.hand : front;
        if (held.hand === "auto") {
          const passed: Hold = { ...held, hand: front, from: { hand: front === "R" ? "L" : "R", t: clip.t0 } };
          tl.holds.push({ t: clip.t0, value: passed });
        }
        tl.synth.push({ clip, motion: "give", mirror: giverHand === "L", absolute: true });
        const rr = run.get(to)!;
        // Giver and receiver turn to each other: a receiver facing away turns as the hand comes over.
        const toGiver: 1 | -1 = r.x > rr.x ? 1 : -1;
        if (rr.facing !== toGiver && Math.abs(r.x - rr.x) > 1) {
          rt.facing.push({ t: Math.max(0, clip.t0 - 0.05), value: toGiver });
          rt.facing.sort((p1, p2) => p1.t - p2.t);
          rr.facing = toGiver;
        }
        const takeHand: Side = rr.x < r.x ? "R" : "L";
        rt.synth.push({ clip: { ...clip, id: `${clip.id}.take`, actor: to }, motion: "take", mirror: takeHand === "L", absolute: true });
        tl.holds.push({ t: mid, value: null });
        r.hold = null;
        const recv: Hold = { key: held.key, actor: held.actor, hand: takeHand, at: "hand", grab: mid };
        rt.holds.push({ t: mid, value: recv });
        rr.hold = recv;
        tl.gives.push({ to, mid, hand: giverHand, hold: recv });
        if (held.actor) {
          holderSet.get(held.actor)?.delete(clip.actor);
          holderSet.get(held.actor)?.add(to);
          setHolders(held.actor, mid, recv);
        }
        break;
      }
      case "do": {
        if (p.motion !== "putdown" || !r.hold) break;
        const held = r.hold;
        const rel = clip.t0 + (held.at === "overhead" ? PUT_RELEASE_HIGH : PUT_RELEASE) * (clip.t1 - clip.t0);
        const ptl = held.actor ? out.get(held.actor) : undefined;
        const surface: Surface | undefined =
          ptl?.kind === "prop" && typeof ptl.actor.y === "number" && !ptl.synthetic
            ? { y: ptl.actor.y, x: ptl.actor.x, key: ptl.actor.rig, at: held.at, hand: held.hand, scale: (ptl.actor.scale ?? 1) * rowK(ptl.actor) }
            : undefined;
        tl.putdowns.push({ t0: clip.t0, rel, high: held.at === "overhead", ...(surface ? { surface } : {}) });
        if (!held.actor && scene.props?.[held.key]) {
          // A prop held from the start (or by key) becomes its own actor on the floor.
          let id = `${clip.actor}.${held.key}`;
          while (out.has(id)) id += "'";
          held.actor = id;
          const since = held.grab;
          out.set(id, {
            kind: "prop",
            actor: { id, rig: held.key },
            x0: r.x,
            y0: null,
            moves: [],
            scale: [{ t: -Infinity, value: 1 }],
            clips: [],
            holders: [
              { t: -Infinity, value: { ids: since === -Infinity ? [clip.actor] : [], hold: since === -Infinity ? held : null } },
              ...(since === -Infinity ? [] : [{ t: since, value: { ids: [clip.actor], hold: held } }]),
            ],
            releases: [],
            appear: since,
            synthetic: true,
          });
          holderSet.set(id, new Set([clip.actor]));
          heldSince.set(id, since);
        }
        release(clip.actor, rel);
        break;
      }
      default:
        break;
    }
  }
  for (const tl of out.values()) {
    const lists: Event<unknown>[][] = tl.kind === "rig" ? [tl.facing, tl.holds, tl.y, tl.scale] : [tl.scale, tl.holders];
    for (const list of lists) list.sort((a, b) => a.t - b.t);
  }
  addSecondary(scene, out);
  byOff.set(key, out);
  return out;
}

/** Secondary motion for every standing character between its own clips (engine-internal, see secondary.ts). */
function addSecondary(scene: Scene, out: Map<string, TL>) {
  const input: SecondaryActor[] = [];
  for (const tl of out.values()) {
    if (tl.kind !== "rig" || tl.actor.row === "fore") continue;
    const own = [...tl.clips, ...tl.synth.map((s) => s.clip)];
    const enter = own.find((c) => c.verb === "enter");
    const exit = own.find((c) => c.verb === "exit");
    const a = tl.actor;
    const names = new Set([a.id.replace(/-\d+$/, ""), a.rig.replace(/~\d+$/, "")].flatMap((v) => v.toLowerCase().split(/[^a-z0-9]+/)).filter((v) => v.length >= 3).flatMap((v) => [v, v.replace(/s$/, ""), `${v}s`]));
    input.push({
      id: a.id,
      clips: own,
      from: enter ? enter.t1 : 0,
      until: exit ? exit.t0 : scene.duration,
      xAt: (t) => xAt(tl.moves, tl.x0, t).x,
      facingAt: (t) => (facingSignal(tl.facing, t) >= 0 ? 1 : -1),
      names,
    });
  }
  // The key action (keyBeat's weights, among the characters and props on stage).
  let key: { actor: string; t: number; motion: string; w: number } | null = null;
  for (const c of scene.clips) {
    const tl = out.get(c.actor);
    if (!tl || (tl.kind === "rig" && tl.actor.row === "fore")) continue;
    const id = c.verb === "do" ? String(c.params?.motion ?? "") : c.verb;
    const w = KEY_WEIGHT[id] ?? 0;
    if (w >= 4 && (!key || w > key.w)) key = { actor: c.actor, t: c.t0 + Math.min(0.4, (c.t1 - c.t0) * 0.4), motion: id, w };
  }
  for (const c of planSecondary(input, { duration: scene.duration, caption: scene.caption }, key)) {
    const tl = out.get(c.actor);
    if (tl?.kind === "rig") tl.extra.push(c);
  }
}

/** Code-owned secondary clips of a scene (not part of scene.clips; for measuring and tests). */
export function secondaryClips(scene: Scene): Clip[] {
  return [...compileScene(scene).values()].flatMap((tl) => (tl.kind === "rig" ? tl.extra : []));
}

function eventAt<T>(events: Event<T>[], t: number): { value: T; since: number } {
  let cur = events[0];
  for (const e of events) if (e.t <= t) cur = e;
  return { value: cur.value, since: cur.t };
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Position profile with short accelerate/decelerate ramps (trapezoidal velocity). */
function travel(u: number, duration: number): number {
  const a = Math.min(0.45, 0.3 / Math.max(duration, 1e-6));
  const v = 1 / (1 - a);
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  if (u < a) return (v * u * u) / (2 * a);
  if (u > 1 - a) return 1 - (v * (1 - u) ** 2) / (2 * a);
  return v * (u - a / 2);
}

function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

function fadeWeight(t: number, t0: number, t1: number, fadeIn: number, fadeOut: number, noFadeIn: boolean): number {
  if (t < t0 || t > t1) return 0;
  const fin = noFadeIn || fadeIn <= 0 ? 1 : (t - t0) / fadeIn;
  const fout = fadeOut <= 0 ? 1 : (t1 - t) / fadeOut;
  return smoothstep(Math.min(1, fin, fout));
}

function xAt(moves: MoveSeg[], x0: number, t: number): { x: number; seg?: MoveSeg; u: number } {
  let x = x0;
  let active: MoveSeg | undefined;
  let u = 1;
  for (const m of moves) {
    if (m.clip.t0 > t) break;
    const dur = m.clip.t1 - m.clip.t0;
    if (t >= m.clip.t1 || dur <= 0) x = m.to;
    else {
      u = (t - m.clip.t0) / dur;
      x = m.from + (m.to - m.from) * travel(u, dur);
      active = m;
    }
  }
  return { x, seg: active, u };
}

/** Smoothed facing in [-1, 1]. */
function facingSignal(events: Event<1 | -1>[], t: number): number {
  let v: number = events[0].value;
  for (let i = 1; i < events.length; i++) {
    const e = events[i];
    if (e.t > t) break;
    const w = ease("inOutSine", (t - e.t) / TURN_TIME);
    v = v + (e.value - v) * w;
  }
  return v;
}


function clipMotion(template: string, clip: Clip): Motion | null {
  const p = clip.params ?? {};
  switch (clip.verb) {
    case "do": {
      const id = typeof p.motion === "string" ? p.motion : "";
      return hasMotion(template, id) ? getMotion(template, id) : null;
    }
    case "emote": {
      // An emote is face only: the direction sets body motions with `do`.
      return null;
    }
    case "face":
      return getMotion(template, "turn");
    default:
      return null;
  }
}

const HOLD_MOTION: Record<HoldAt, string> = { hand: "hold", chest: "hold.chest", overhead: "hold.up", waist: "hold.low" };

/* ------------------------------------------------------------------ */
/* Characters                                                          */
/* ------------------------------------------------------------------ */

interface CharState {
  frame: ActorFrame;
  rig: Rig;
  /** Current hold with "auto" resolved to a side. */
  hold: Hold | null;
  /** Stage units per character unit. */
  s: number;
  /** Facing mirror fraction (0 facing right, 1 facing left). */
  m: number;
}

/** The side an "auto" hold uses: the back hand (left when facing right). */
function resolveHold(h: Hold | null, m: number): Hold | null {
  if (!h || h.hand !== "auto") return h;
  return { ...h, hand: m < 0.5 ? "L" : "R" };
}

function stageScale(rig: Rig, actorScale: number) {
  return actorScale * (rig.scale ?? 1);
}

function charState(scene: Scene, rigs: Record<string, Rig>, tl: CharTL, t: number): CharState {
  const rig = rigs[tl.actor.rig];
  const tpl = rig.template;
  const hold = eventAt(tl.holds, t);
  const actorScale = eventAt(tl.scale, t).value;
  const s = stageScale(rig, actorScale);
  const y = eventAt(tl.y, t).value;
  const { x } = xAt(tl.moves, tl.x0, t);
  const active: string[] = [];
  const f = facingSignal(tl.facing, t);
  const m = (1 - f) / 2;
  const held = hold.value && t >= hold.value.grab ? resolveHold(hold.value, m) : null;
  const heldSide = held && held.hand !== "both" && held.hand !== "auto" && held.at === "hand" ? held.hand : null;
  /** How much of the hold overlay stays on (two-arm gestures and put-downs take the arms). */
  let overlay = 1;

  // 1. Facing frame: idle, gestures, lifts, walks.
  const idle = getMotion(tpl, "idle");
  let pose: Pose = sampleMotion(idle, t + hash01(tl.actor.id) * idle.duration);
  let walkW = 0;
  /** How far the body turns toward its facing (turn.ts): each running clip pulls it to its own. */
  let turnTo: number = TURN_TO.rest;
  const pull = (to: number, w: number) => (turnTo += (to - turnTo) * Math.max(0, Math.min(1, w)));
  for (const clip of tl.extra.length ? [...tl.clips, ...tl.extra] : tl.clips) {
    if (t < clip.t0 || t > clip.t1) continue;
    const dur = Math.max(clip.t1 - clip.t0, 1e-6);
    const local = t - clip.t0;
    const p = clip.params ?? {};
    if (clip.verb === "enter" || clip.verb === "move" || clip.verb === "exit") {
      const seg = tl.moves.find((m) => m.clip.id === clip.id);
      if (!seg || seg.from === seg.to) continue;
      const D = Math.abs(seg.to - seg.from) / s;
      const plan = planWalk(rig, D, dur);
      const walk = WALKS[plan.variant];
      const phase = WALK_PASSING + (plan.steps / 2) * travel(local / dur, dur);
      const wp = sampleMotion(walk, phase * walk.duration);
      const f = Math.min(0.12, dur / 4);
      const w = fadeWeight(t, clip.t0, clip.t1, f, f, clip.t0 <= 0);
      pose = blendPoses(pose, wp, w);
      walkW = Math.max(walkW, w);
      pull(TURN_TO.walk, w);
      active.push(clip.id);
      continue;
    }
    if (clip.verb === "hold" && hold.value?.lift && hold.since === clip.t0 && hold.value.lift.t0 === clip.t0) {
      const m = getMotion(tpl, hold.value.lift.motion);
      let mp = sampleMotion(m, local, { speed: m.duration / dur });
      const sf = hold.value.surface;
      if (sf && scene.props?.[sf.key]) {
        // From a surface: the hands meet it there (no deeper crouch), then rise with it into the carry.
        const k = t < hold.value.grab ? 1 : 1 - smoothstep(Math.min(1, (t - hold.value.grab) / Math.max(0.05, clip.t1 - hold.value.grab)));
        if (k > 0) mp = blendPoses(mp, onSurface(mp, sf, scene.props[sf.key], rig, s, x, y, f), k);
      }
      const w = fadeWeight(t, clip.t0, clip.t1 + 1, Math.min(0.15, dur / 5), 0, clip.t0 <= 0);
      pose = blendPoses(pose, mp, w);
      pull(TURN_TO.lift, w);
      active.push(clip.id);
      continue;
    }
    let motion = clipMotion(tpl, clip);
    if (!motion) continue;
    const baseId = motion.id;
    // A put-down of an overhead load brings the hands down together in front first.
    if (baseId === "putdown" && tl.putdowns.some((pd) => pd.t0 === clip.t0 && pd.high)) motion = getMotion(tpl, "putdown.high");
    let speed = num(p.speed, 1);
    let fade = Math.min(0.25, dur / 4);
    if (clip.verb === "face") {
      speed = motion.duration / dur;
      fade = Math.min(0.08, dur / 6);
    }
    // A non-looping gesture shorter than its clip plays once and holds its last pose.
    let mPose = sampleMotion(motion, local, { speed, amplitude: num(p.amplitude, 1) });
    const w = fadeWeight(t, clip.t0, clip.t1, fade, fade, clip.t0 <= 0);
    mPose = { ...mPose, channels: motionHands(baseId, mPose.channels) };
    // Secondary motion is authored toward the facing side; `mirror` turns it to the other.
    if (p.mirror === true && isSecondary(clip)) mPose = mirrorPose(mPose);
    if (ONE_HAND.has(baseId)) {
      // Gestures are authored with the front hand; use the free hand when that one holds something,
      // or the hand the clip names.
      const lead: Side = f >= 0 ? "R" : "L";
      const want: Side = p.hand === "L" || p.hand === "R" ? p.hand : heldSide === lead ? (lead === "R" ? "L" : "R") : lead;
      if (want !== lead) mPose = mirrorPose(mPose);
    }
    if (heldSide && ARMS_UP.has(baseId)) overlay = Math.min(overlay, 1 - w);
    // The hold overlay lets go only once the put-down has fully taken over (both start from the hold pose).
    if (baseId === "putdown") {
      const sf = tl.putdowns.find((q) => q.t0 === clip.t0)?.surface;
      if (sf && scene.props?.[sf.key]) mPose = onSurface(mPose, sf, scene.props[sf.key], rig, s, x, y, f);
      fade = Math.min(fade, 0.12);
      overlay = Math.min(overlay, 1 - smoothstep(Math.min(1, Math.max(0, local - fade) / 0.12)));
    }
    pose = blendPoses(pose, mPose, w);
    {
      // A listener's lean toward someone on its other side turns it that way (a negative turn).
      const to = TURN_TO.motion[baseId] ?? TURN_TO.rest;
      pull(p.mirror === true && isSecondary(clip) && baseId === "idle.attend" ? -to : to, w);
    }
    if (!isSecondary(clip)) active.push(clip.id);
  }

  // 1b. Walks start with a small lean back against the way they go and land with a lean on that
  //     overshoots and settles (the body arrives after the feet).
  pose = walkAccents(pose, tl.moves, t, f);

  // 2. Mirror for facing left.
  if (m > 0) pose = m >= 1 ? mirrorPose(pose) : blendPoses(pose, mirrorPose(pose), m);

  // 3. Hold overlay on the holding arm(s), absolute sides. An "auto" hold follows the back hand
  //    through a turn (the overlay cross-fades between arms with the mirror).
  const h = hold.value;
  let letGo: { side: Side; k: number } | null = null;
  for (const pd of tl.putdowns) if (t >= pd.t0 && t < pd.rel + 0.5 && t >= pd.t0) overlay = Math.min(overlay, 1 - smoothstep(Math.min(1, Math.max(0, t - pd.t0 - 0.12) / 0.12)));
  if (h && overlay > 0) {
    const liftEnd = h.lift ? h.lift.t1 : -Infinity;
    if (t >= liftEnd) {
      const hpR = sampleMotion(getMotion(tpl, HOLD_MOTION[h.at]), t);
      const since = h.lift ? h.lift.t1 : hold.since;
      const w = (h.lift ? 1 : since === -Infinity ? 1 : smoothstep(Math.min(1, (t - since) / 0.3))) * overlay;
      if (h.hand === "both") {
        let hp = hpR;
        if (h.at === "waist" && h.reach) {
          // A crew carry: both hands reach toward the middle of the crew, onto the load (eased in after the lift).
          const NJ = NOMINAL_GEOMETRY.joints;
          const kN = rig.joints["arm.R.upper"].y / NJ["arm.R.upper"].y;
          const k = h.lift ? smoothstep(Math.min(1, (t - h.lift.t1) / 0.3)) : 1;
          const dx = Math.max(-30, Math.min(30, h.reach / (s * kN))) * k;
          if (Math.abs(dx) > 0.01) {
            hp = { ...hpR, rot: { ...hpR.rot } };
            for (const side of ["L", "R"] as const) {
              const a = armAngles(side, { x: Math.round(((side === "L" ? -25 : 25) + dx) * 4) / 4, y: -88 }, "out");
              hp.rot[`arm.${side}.upper`] = a.upper;
              hp.rot[`arm.${side}.lower`] = a.lower;
            }
          }
        }
        if (h.at === "overhead" && h.sides && scene.props?.[h.key]) {
          // Held up alone in both hands: the hands close on its sides, as high as its middle can be
          // while it clears the head.
          const pr = scene.props[h.key];
          const ps = pr.scale ?? 1;
          const NJ = NOMINAL_GEOMETRY.joints;
          const kN = rig.joints["arm.R.upper"].y / NJ["arm.R.upper"].y;
          const top = anchorWorld(rig, boneTransforms(rig, restPose()), rig.anchors.top).y / kN;
          const half = ((pr.bounds.w / 2) * ps) / kN;
          const yc = top - 4 - ((pr.bounds.h / 2) * ps) / kN;
          hp = { ...hp, rot: { ...hp.rot } };
          for (const side of ["L", "R"] as const) {
            const a = armAngles(side, { x: Math.round((side === "L" ? -half : half) * 4) / 4, y: Math.round(yc * 4) / 4 }, "out");
            hp.rot[`arm.${side}.upper`] = a.upper;
            hp.rot[`arm.${side}.lower`] = a.lower;
          }
        }
        pose = blendPoses(pose, hp, w, (b) => ARM_BONES.L.includes(b) || ARM_BONES.R.includes(b));
      } else {
        const sides: [Side, number][] = h.hand === "auto" ? [["L", 1 - m], ["R", m]] : [[h.hand, 1]];
        for (const [side, k] of sides) {
          if (k <= 0) continue;
          const hp = side === "L" ? mirrorPose(hpR) : hpR;
          pose = blendPoses(pose, hp, w * k, (b) => ARM_BONES[side].includes(b));
        }
        // Passed from the other hand: that arm lets go gradually instead of snapping to rest.
        if (h.from && t - h.from.t < 0.45) {
          const side = h.from.hand;
          const k = (1 - smoothstep(Math.max(0, (t - h.from.t) / 0.45))) * overlay;
          letGo = { side, k };
          const hp = side === "L" ? mirrorPose(hpR) : hpR;
          if (k > 0) pose = blendPoses(pose, hp, k, (b) => ARM_BONES[side].includes(b));
        }
      }
    }
  }

  // 4. Give/take, in absolute sides.
  for (const sy of tl.synth) {
    const c = sy.clip;
    if (t < c.t0 || t > c.t1) continue;
    const motion = getMotion(tpl, sy.motion);
    const dur = Math.max(c.t1 - c.t0, 1e-6);
    let mp = sampleMotion(motion, t - c.t0, { speed: motion.duration / dur });
    mp = { ...mp, channels: motionHands(sy.motion, mp.channels) };
    if (sy.mirror) mp = mirrorPose(mp);
    const w = fadeWeight(t, c.t0, c.t1, Math.min(0.1, dur / 6), Math.min(0.1, dur / 6), c.t0 <= 0);
    if (letGo && letGo.k > 0) {
      // The hand that just passed the prop across lets go at its own pace.
      const lg = letGo;
      pose = blendPoses(pose, mp, w, (b) => !ARM_BONES[lg.side].includes(b), true);
      pose = blendPoses(pose, mp, w * (1 - lg.k), (b) => ARM_BONES[lg.side].includes(b));
    } else pose = blendPoses(pose, mp, w);
    pull(TURN_TO.motion[sy.motion] ?? TURN_TO.motion.give, w);
    active.push(c.id);
  }

  // The body turns three-quarters toward its facing (screen space, like look): through a turn the
  // facing signal passes 0, so the figure swings through front-on.
  pose.channels = setYaw({ ...pose.channels, look: f * (0.5 + 0.5 * walkW) }, f * turnTo);
  // A held prop is gripped in a fist.
  if (h && overlay > 0 && t >= h.grab) {
    const sides: [Side, number][] = h.hand === "both" ? [["L", 1], ["R", 1]] : h.hand === "auto" ? [["L", 1 - m], ["R", m]] : [[h.hand, 1]];
    for (const [side, k] of sides) {
      const ch = `hand.${side}.fist`;
      pose.channels[ch] = Math.max(pose.channels[ch] ?? 0, k * overlay);
    }
  }

  // A hand-held extra (clipboard, pencil) steps aside while that hand holds, lifts, carries or gives a
  // prop: it fades out over a few frames from the hold's start and back in after the release.
  {
    const STOW = 0.15;
    const sidesOf = (hd: Hold): [Side, number][] => (hd.hand === "both" ? [["L", 1], ["R", 1]] : hd.hand === "auto" ? [["L", 1 - m], ["R", m]] : [[hd.hand, 1]]);
    const cur = eventAt(tl.holds, t);
    const ease01 = (u: number) => smoothstep(Math.min(1, Math.max(0, u)));
    const prev = [...tl.holds].reverse().find((e) => e.t < cur.since);
    let held: Hold | null = cur.value;
    // One hold straight after another (a pass, a new grip) keeps the extra stowed.
    let w = cur.since === -Infinity || prev?.value ? 1 : ease01((t - cur.since) / STOW);
    if (!held) {
      held = prev?.value ?? null;
      w = 1 - ease01((t - cur.since) / STOW);
    }
    if (held && w > 0) for (const [side, k] of sidesOf(held)) pose.channels[stowChannel(side)] = Math.max(pose.channels[stowChannel(side)] ?? 0, k * w);
  }

  const frame: ActorFrame = {
    id: tl.actor.id,
    rig: tl.actor.rig,
    x,
    y,
    facing: f >= 0 ? 1 : -1,
    scale: s,
    pose,
    prop: null,
    active,
    kind: "rig",
    ...(tl.actor.row === "back" || tl.actor.row === "fore" ? { row: tl.actor.row } : {}),
  };
  return { frame, rig, hold: resolveHold(h, m), s, m };
}

/** Walk accents (seconds, degrees): the lean back before a walk and the lean through its arrival. */
export const WALK_ACCENT = { antic: 0.16, anticLean: 3.2, settle: 0.42, settleLean: 5.5 } as const;

/** Adds the walk accents to a pose in the facing frame (before it is mirrored for facing left). */
function walkAccents(pose: Pose, moves: MoveSeg[], t: number, f: number): Pose {
  let lean = 0;
  for (const mv of moves) {
    const d = Math.abs(mv.to - mv.from);
    if (d < 40 || mv.clip.verb === "exit") continue;
    const dir = Math.sign(mv.to - mv.from);
    // How much of a lean "toward the travel" means in the facing frame.
    const k = dir * (f >= 0 ? 1 : -1) * Math.min(1, d / 260);
    const a0 = mv.clip.t0 - WALK_ACCENT.antic;
    if (mv.clip.verb === "move" && t >= a0 && t < mv.clip.t0) lean -= k * WALK_ACCENT.anticLean * Math.sin((Math.PI * (t - a0)) / WALK_ACCENT.antic);
    const u = (t - mv.clip.t1) / WALK_ACCENT.settle;
    // Forward past rest, then a little back, then still: sin over one and a half half-waves, damped.
    if (u > 0 && u < 1) lean += k * WALK_ACCENT.settleLean * Math.sin(Math.PI * 1.5 * u) * (1 - u) * (1 - u);
  }
  if (Math.abs(lean) < 1e-3) return pose;
  const rot = { ...pose.rot, spine: (pose.rot.spine ?? 0) + lean * 0.6, chest: (pose.rot.chest ?? 0) + lean * 0.3, head: (pose.rot.head ?? 0) - lean * 0.35 };
  return { ...pose, rot };
}

/** Deepest root drop of the put-down crouch (motions/biped.ts putdown). */
const PUT_CROUCH = 26.5;
/** How far (stage px) a holder reaches to set a prop down at the surface's own x. */
const SURFACE_REACH = 180;
const PALM = new WeakMap<Rig, number>();

/**
 * A put-down onto a surface: the hands lower to the height where the prop meets the surface top (and
 * lean toward its x) instead of to the floor; the crouch is only as deep as that needs. Works on the
 * facing-right motion pose; the put-down's own timing (how far into its crouch it is) drives the blend.
 */
function onSurface(mp: Pose, sf: Surface, prop: Prop, rig: Rig, s: number, x: number, y: number, f: number): Pose {
  const NJ = NOMINAL_GEOMETRY.joints;
  const kN = rig.joints["arm.R.upper"].y / NJ["arm.R.upper"].y;
  const sp = sf.scale * (prop.scale ?? 1) * KIT_SCALE;
  const restY = surfaceRestY(prop, sp, sf.y);
  // Where the hands are when the prop rests on the surface (see gripLocal).
  const handY = sf.at === "overhead" ? sf.y : prop.grip ? restY : restY - (prop.bounds.h / 2) * (prop.scale ?? 1) * s;
  // Into the nominal arm's frame: measured from the shoulder, in arm lengths.
  const arm = (j: Record<string, Vec2>) => Math.hypot(j["arm.R.lower"].x - j["arm.R.upper"].x, j["arm.R.lower"].y - j["arm.R.upper"].y) + Math.hypot(j["hand.R"].x - j["arm.R.lower"].x, j["hand.R"].y - j["arm.R.lower"].y);
  const kArm = arm(rig.joints) / arm(NJ);
  // The grip (palm) sits a little below the wrist joint the arm is solved for.
  let palm = PALM.get(rig);
  if (palm === undefined) {
    palm = anchorWorld(rig, boneTransforms(rig, restPose()), rig.anchors.handR).y - rig.joints["hand.R"].y;
    PALM.set(rig, palm);
  }
  const H = -(NJ["arm.R.upper"].y + ((handY - y) / s - palm - rig.joints["arm.R.upper"].y) / kArm);
  // Low enough for the floor reach: the put-down as authored.
  if (H <= 58) return mp;
  const lam = Math.max(0, Math.min(1, mp.root.dy / PUT_CROUCH));
  const dyS = Math.max(0, Math.min(PUT_CROUCH, 84 - H));
  const dy = mp.root.dy * (dyS / PUT_CROUCH);
  // Lean toward the surface's x with the gripping hand(s) (facing-right frame: R is +x).
  const front = (side: Side): Side => (f >= 0 ? side : side === "L" ? "R" : "L");
  const grip: Side | "both" = sf.hand === "both" ? "both" : sf.hand === "auto" ? "L" : front(sf.hand);
  const gx = grip === "both" ? 0 : grip === "R" ? 22 : -22;
  const reach = sf.x !== undefined && Math.abs(sf.x - x) <= SURFACE_REACH ? ((sf.x - x) * (f >= 0 ? 1 : -1)) / s / kN - gx : 0;
  const dx = Math.max(-40, Math.min(40, reach)) * lam;
  const out: Pose = { ...mp, rot: { ...mp.rot }, root: { ...mp.root, dy } };
  const rad = Math.PI / 180;
  for (const side of ["L", "R"] as const) {
    // The hands follow the put-down until they meet the surface, and stop there.
    const A = NJ[`arm.${side}.upper`];
    const B = NJ[`arm.${side}.lower`];
    const E = NJ[`hand.${side}`];
    const l1 = Math.hypot(B.x - A.x, B.y - A.y);
    const l2 = Math.hypot(E.x - B.x, E.y - B.y);
    const u = (Math.atan2(B.y - A.y, B.x - A.x) / rad + (mp.rot[`arm.${side}.upper`] ?? 0)) * rad;
    const l = (Math.atan2(E.y - B.y, E.x - B.x) / rad + (mp.rot[`arm.${side}.upper`] ?? 0) + (mp.rot[`arm.${side}.lower`] ?? 0)) * rad;
    const wx = A.x + l1 * Math.cos(u) + l2 * Math.cos(l);
    const wy = A.y + l1 * Math.sin(u) + l2 * Math.sin(l);
    const ty = Math.min(wy, -H - dy);
    // Only the gripping hand(s) lean toward the spot; a free hand does not reach across the body.
    const sx = grip === "both" || grip === side ? dx : 0;
    if (ty === wy && sx === 0) continue;
    const a = armAngles(side, { x: Math.round((wx + sx) * 4) / 4, y: Math.round(ty * 4) / 4 }, "out");
    out.rot[`arm.${side}.upper`] = a.upper;
    out.rot[`arm.${side}.lower`] = a.lower;
  }
  solveLegs(out, "splay");
  return out;
}

/** Grip point of a hold in character space for a posed rig. */
function gripLocal(rig: Rig, pose: Pose, hold: Hold, prop: Prop | undefined, t?: number): Vec2 {
  const bt = boneTransforms(rig, pose);
  const L = anchorWorld(rig, bt, rig.anchors.handL);
  const R = anchorWorld(rig, bt, rig.anchors.handR);
  let g = hold.hand === "both" ? { x: (L.x + R.x) / 2, y: (L.y + R.y) / 2 } : hold.hand === "L" ? L : R;
  if (hold.from && t !== undefined && t - hold.from.t < 0.25 && hold.hand !== "both") {
    const a = hold.from.hand === "L" ? L : R;
    const u = smoothstep(Math.max(0, (t - hold.from.t) / 0.25));
    g = { x: a.x + (g.x - a.x) * u, y: a.y + (g.y - a.y) * u };
  }
  if ((hold.at === "chest" || hold.at === "hand" || hold.at === "waist") && prop && !prop.grip) {
    // Centre a floor prop on the hands.
    const ps = prop.scale ?? 1;
    return { x: g.x, y: g.y + ((prop.bounds.h / 2) * ps) / 1 };
  }
  // Raised in one hand: held by its own grip point (or its foot) in that hand, beside the head.
  if (hold.at === "overhead" && hold.hand !== "both") {
    if (!prop || prop.grip) return g;
    return { x: g.x, y: g.y - 2 - (prop.bounds.y + prop.bounds.h) * (prop.scale ?? 1) };
  }
  // Held up alone in both hands, by its sides: its middle at the hands, clear of the head.
  if (hold.at === "overhead" && hold.sides && prop) {
    const ps = prop.scale ?? 1;
    const top = anchorWorld(rig, bt, rig.anchors.top).y - 3;
    const neck = jointWorld(rig, bt, "neck").y;
    const k = smoothstep(Math.min(1, Math.max(0, (neck - g.y) / Math.max(1, neck - top))));
    const y = g.y - (prop.bounds.y + prop.bounds.h / 2) * ps;
    const clear = top - (prop.bounds.y + prop.bounds.h) * ps;
    return { x: g.x, y: y + (Math.min(y, clear) - y) * k };
  }
  // Overhead, the load rests on the hands: its bottom edge sits at the grip, whatever its own grip point.
  if (hold.at === "overhead") {
    // ...and never lower than just above the top of the hair, so it clears the head.
    // Eased in as the hands rise from the neck to the top of the head, so a lift stays continuous.
    const top = anchorWorld(rig, bt, rig.anchors.top).y - 3;
    const neck = jointWorld(rig, bt, "neck").y;
    const k = smoothstep(Math.min(1, Math.max(0, (neck - g.y) / Math.max(1, neck - top))));
    const bottom = g.y - 2 + (Math.min(g.y - 2, top) - (g.y - 2)) * k;
    return { x: g.x, y: bottom - (prop ? (prop.bounds.y + prop.bounds.h) * (prop.scale ?? 1) : 0) };
  }
  return g;
}

function shadowFor(rig: Rig, frame: ActorFrame): ActorFrame["shadow"] {
  const bt = boneTransforms(rig, frame.pose);
  const a = jointWorld(rig, bt, "foot.L");
  const b = jointWorld(rig, bt, "foot.R");
  const ground = rig.joints["foot.L"].y;
  const lift = Math.max(0, ground - Math.max(a.y, b.y));
  const k = Math.max(0.35, 1 - lift / 70);
  const s = frame.scale;
  return {
    x: frame.x + ((a.x + b.x) / 2) * s,
    y: frame.y,
    rx: (Math.abs(a.x - b.x) / 2 + 17) * s * k,
    ry: 4.2 * s * k,
    opacity: 0.11 * k,
  };
}

/* ------------------------------------------------------------------ */
/* Props                                                               */
/* ------------------------------------------------------------------ */

/** Bottom of a prop's drawing (its ink, outline included) in its own units: art often stops short of its box. */
const INK_BOTTOM = new WeakMap<Prop, number>();
function inkBottom(prop: Prop): number {
  let v = INK_BOTTOM.get(prop);
  if (v === undefined) {
    const box = prop.bounds.y + prop.bounds.h;
    try {
      const b = svgBox(prop.svg);
      v = Number.isFinite(b.maxY) && b.maxY < box ? Math.min(box, b.maxY + 1.2) : box;
    } catch {
      v = box;
    }
    INK_BOTTOM.set(prop, v);
  }
  return v;
}

/** Where a prop resting on a surface stands: its drawn bottom on the surface line (not its box's bottom). */
function surfaceRestY(prop: Prop, s: number, y: number): number {
  return y - inkBottom(prop) * s;
}

/** Where a prop resting on the floor (or its row's line) stands: its drawn bottom on that line. */
function propFloorY(scene: Scene, prop: Prop, s: number, y0: number | null): number {
  const ground = y0 ?? scene.groundY ?? DEFAULT_GROUND;
  return ground - inkBottom(prop) * s;
}

/** Prop motions that keep their last shape after the clip, fitted to the clip's length. */
const KEEP_END = new Set(["break"]);

function propFrame(
  scene: Scene,
  rigs: Record<string, Rig>,
  timelines: Map<string, TL>,
  tl: PropTL,
  t: number,
  chars: Map<string, CharState>,
): ActorFrame {
  const prop = scene.props![tl.actor.rig];
  const s = eventAt(tl.scale, t).value * (prop.scale ?? 1) * KIT_SCALE;
  // On a surface (the scene gives the prop's own y) the drawing itself touches the top.
  const onTop = typeof tl.actor.y === "number" && !tl.synthetic;
  const restY = onTop ? surfaceRestY(prop, s, tl.actor.y!) : propFloorY(scene, prop, s, tl.y0);
  const mv = xAt(tl.moves, tl.x0, t);
  let x = mv.x;
  let y = restY;
  for (const m of tl.moves) {
    if (m.toY === undefined || m.clip.t0 > t) continue;
    y = m.toY;
  }
  // Arc on moves.
  if (mv.seg && mv.seg.clip.verb === "move") {
    y -= Math.sin(Math.PI * mv.u) * Math.min(90, Math.abs(mv.seg.to - mv.seg.from) * 0.15);
  }
  let pose: Pose = { rot: {}, root: { dx: 0, dy: 0, sx: 1, sy: 1 }, channels: {} };
  let opacity = 1;
  let rotation = 0;
  const active: string[] = [];

  // Entrance and exit.
  if (tl.enter) {
    const c = tl.enter.clip;
    const dur = Math.max(1e-3, c.t1 - c.t0);
    if (t < c.t0) opacity = 0;
    else if (tl.enter.style === "fade") opacity = ease("outQuad", (t - c.t0) / dur);
    else if (tl.enter.style === "pop" || tl.enter.style === "drop") pose = sampleMotion(getMotion("prop", tl.enter.style), t - c.t0);
    else if (tl.enter.style === "slide") {
      const u = Math.min(1, (t - c.t0) / dur);
      const e = ease("outCubic", u);
      x = tl.enter.from + (mv.seg?.to ?? x - tl.enter.from) * 0;
      const target = tl.moves.find((m) => m.clip === c)!.to;
      x = tl.enter.from + (target - tl.enter.from) * (e + 0.05 * Math.sin(Math.PI * Math.min(1, u * 1.15)) * (u > 0.6 ? 1 : 0));
      rotation = (1 - e) * -6 * Math.sign(target - tl.enter.from);
    }
    if (t >= c.t0 && t <= c.t1) active.push(c.id);
  }
  if (tl.exit && t >= tl.exit.clip.t0) {
    const c = tl.exit.clip;
    const dur = Math.max(1e-3, c.t1 - c.t0);
    const u = Math.min(1, (t - c.t0) / dur);
    if (tl.exit.style === "fade") opacity *= 1 - ease("inQuad", u);
    else if (tl.exit.style === "pop") pose = sampleMotion(getMotion("prop", "pop.out"), (t - c.t0) * (0.42 / dur));
    if (t > c.t1) opacity = 0;
    if (t <= c.t1) active.push(c.id);
  }

  // Prop motions.
  for (const c of tl.clips) {
    if (c.verb !== "do" || t < c.t0) continue;
    const id = String(c.params?.motion ?? "");
    if (!hasMotion("prop", id)) continue;
    const m = getMotion("prop", id);
    const dur = c.t1 - c.t0;
    if (KEEP_END.has(id)) {
      // Plays fitted to the clip, then holds its last shape (a broken thing stays slumped); the
      // smoke channels end with the clip.
      const u = Math.min(1, (t - c.t0) / Math.max(1e-3, dur));
      const mp = sampleMotion(m, u * m.duration * 0.9999);
      const channels = t > c.t1 ? Object.fromEntries(Object.entries(mp.channels).filter(([k]) => !k.startsWith("puff"))) : mp.channels;
      pose = blendPoses(pose, { ...mp, channels }, 1);
      if (t <= c.t1) active.push(c.id);
      continue;
    }
    if (t > c.t1) continue;
    const w = m.loop ? fadeWeight(t, c.t0, c.t1, Math.min(0.2, dur / 4), Math.min(0.2, dur / 4), false) : 1;
    const mp = sampleMotion(m, t - c.t0, { amplitude: num(c.params?.amplitude, 1) });
    pose = blendPoses(pose, mp, w);
    active.push(c.id);
  }
  rotation += pose.rot.root ?? 0;
  if (pose.channels.opacity !== undefined) opacity *= Math.max(0, Math.min(1, pose.channels.opacity));

  // Held: follow the hands.
  const holders = eventAt(tl.holders, t);
  let hidden = false;
  let behind: string | undefined;
  let over: string[] | undefined;
  const gripStage = (ids: string[], hold: Hold, at: number, states?: Map<string, CharState>) => {
    const pts: Vec2[] = [];
    for (const id of ids) {
      const ctl = timelines.get(id);
      if (!ctl || ctl.kind !== "rig" || !rigs[ctl.actor.rig]) continue;
      const st = states?.get(id) ?? charState(scene, rigs, ctl, at);
      const h = st.hold ?? resolveHold(hold, st.m)!;
      const g = gripLocal(st.rig, st.frame.pose, h, prop, at);
      pts.push({ x: st.frame.x + g.x * st.s, y: st.frame.y + g.y * st.s });
    }
    return pts;
  };
  if (holders.value.ids.length && holders.value.hold) {
    const pts = gripStage(holders.value.ids, holders.value.hold, t, chars);
    if (pts.length) {
      const gx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
      const gy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
      // Attach blend from where it was.
      const since = holders.since;
      const w = tl.synthetic ? 1 : smoothstep(Math.min(1, (t - since) / 0.18));
      const before = w < 1 ? propRestBefore(scene, rigs, timelines, tl, since, x, y, holders) : { x: gx, y: gy };
      x = before.x + (gx - before.x) * w;
      y = before.y + (gy - before.y) * w;
      if (pts.length > 1) {
        const l = pts.reduce((a, p) => (p.x < a.x ? p : a));
        const r = pts.reduce((a, p) => (p.x > a.x ? p : a));
        rotation += Math.max(-10, Math.min(10, (Math.atan2(r.y - l.y, r.x - l.x) * 180) / Math.PI));
        // In front of the crew from the moment their hands close on it.
        if (holders.value.hold.at === "waist") over = holders.value.ids;
        else behind = holders.value.ids[0];
      } else if (w >= 1) hidden = true;
      pose = { ...pose, root: { ...pose.root, dx: 0, dy: 0 } };
    }
  } else {
    // After a release the prop falls to the floor.
    const rel = [...tl.releases].reverse().find((r) => r.t <= t);
    if (rel) {
      const last = [...tl.holders].reverse().find((h) => h.t < rel.t && h.value.ids.length && h.value.hold);
      if (last) {
        const pts = gripStage(rel.by, last.value.hold!, rel.t);
        if (pts.length) {
          const sx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
          const sy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
          const fall = Math.max(0.2, Math.sqrt(Math.max(0, restY - sy) / 2600));
          const u = Math.min(1, (t - rel.t) / fall);
          x = sx;
          // Set down on a surface: it lands at the surface's x when the holder could reach it.
          const ax = tl.actor.x;
          if (typeof tl.actor.y === "number" && !tl.synthetic && ax !== undefined && Math.abs(ax - sx) <= SURFACE_REACH) x = sx + (ax - sx) * ease("inOutSine", Math.min(1, (t - rel.t) / Math.max(fall, 0.25)));
          y = sy + (restY - sy) * ease("inQuad", u);
          const land = (t - rel.t - fall) / 0.25;
          if (land > 0 && land < 1) {
            const sq = Math.sin(Math.PI * land) * 0.12;
            pose = { ...pose, root: { ...pose.root, sy: pose.root.sy * (1 - sq), sx: pose.root.sx * (1 + sq) } };
          }
        }
      }
    }
  }

  if (tl.appear !== undefined && t < tl.appear) opacity = 0;
  const height = Math.max(0, restY - (y + pose.root.dy * s));
  const k = Math.max(0.3, 1 - height / 260);
  const shadow =
    !hidden && !behind && !over && holders.value.ids.length === 0 && opacity > 0
      ? { x: x + pose.root.dx * s, y: restY + inkBottom(prop) * s, rx: prop.bounds.w * s * 0.42 * k * pose.root.sx, ry: 4 * KIT_SCALE * k, opacity: 0.1 * k * opacity }
      : undefined;
  return {
    id: tl.actor.id,
    rig: tl.actor.rig,
    x,
    y,
    facing: 1,
    scale: s,
    pose,
    prop: null,
    active,
    kind: "prop",
    opacity,
    rotation,
    hidden,
    behind,
    ...(over ? { over } : {}),
    ...(tl.actor.row === "back" ? { row: "back" as const } : {}),
    shadow,
  };
}

/** Where a prop actor was just before an attach began (floor, or the previous holders' hands). */
function propRestBefore(
  scene: Scene,
  rigs: Record<string, Rig>,
  timelines: Map<string, TL>,
  tl: PropTL,
  since: number,
  x: number,
  y: number,
  cur: { value: { ids: string[]; hold: Hold | null } },
): Vec2 {
  const prev = [...tl.holders].reverse().find((h) => h.t < since);
  if (!prev || !prev.value.ids.length || !prev.value.hold) return { x, y };
  const ids = prev.value.ids.filter((id) => !cur.value.ids.includes(id)).length ? prev.value.ids : prev.value.ids;
  const pts: Vec2[] = [];
  for (const id of ids) {
    const ctl = timelines.get(id);
    if (!ctl || ctl.kind !== "rig") continue;
    const st = charState(scene, rigs, ctl, since);
    const g = gripLocal(st.rig, st.frame.pose, st.hold ?? resolveHold(prev.value.hold, st.m)!, scene.props![tl.actor.rig], since);
    pts.push({ x: st.frame.x + g.x * st.s, y: st.frame.y + g.y * st.s });
  }
  if (!pts.length) return { x, y };
  return { x: pts.reduce((a, p) => a + p.x, 0) / pts.length, y: pts.reduce((a, p) => a + p.y, 0) / pts.length };
}

/* ------------------------------------------------------------------ */
/* Caption (screen space)                                              */
/* ------------------------------------------------------------------ */

/** Estimated advance of a word in Hanken Grotesk, in em. */
export function wordWidth(word: string): number {
  let w = 0;
  for (const ch of word) {
    if ("ilj.,;:'!|".includes(ch)) w += 0.25;
    else if ("ftrI()-".includes(ch)) w += 0.34;
    else if ("mwMW".includes(ch)) w += 0.82;
    else if (ch >= "A" && ch <= "Z") w += 0.64;
    else w += 0.53;
  }
  return w;
}

/** Kinetic caption craft. Sizes are in frame pixels (1920 x 1080); the caption ignores the camera. */
export const CAPTION = { size: 46, lineHeight: 1.22, maxWords: 6, maxWidth: 1500, stagger: 0.06, start: 0.25, rise: 14, topY: 0.09, bottomPad: 44 };

export function captionLines(text: string): string[][] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const width = (ws: string[]) => ws.reduce((a, x) => a + wordWidth(x) + 0.27, -0.27) * CAPTION.size;
  // Fewest lines that respect the limits, with the words spread evenly (no orphans).
  for (let n = Math.max(1, Math.ceil(words.length / CAPTION.maxWords)); n <= words.length; n++) {
    const lines: string[][] = [];
    let i = 0;
    for (let l = 0; l < n; l++) {
      const take = Math.ceil((words.length - i) / (n - l));
      lines.push(words.slice(i, i + take));
      i += take;
    }
    if (lines.every((ln) => ln.length <= CAPTION.maxWords && (ln.length === 1 || width(ln) <= CAPTION.maxWidth))) return lines;
  }
  return words.map((w) => [w]);
}

export interface CaptionLayout {
  lines: string[][];
  position: "top" | "bottom";
  baselines: number[];
  /** Frame-space rows the caption occupies (framing keeps everything out of it). */
  band: { top: number; bottom: number };
}

/**
 * Where a scene's caption sits in the frame (captions v2: one chunk on one line). A bottom caption
 * sits about 81.5 % down, over the lower legs as in the style frame; a top caption about 17 % down.
 */
export function captionLayout(scene: Scene): CaptionLayout | null {
  const c = scene.caption;
  if (!c || !c.text?.trim()) return null;
  const position = c.position === "bottom" ? "bottom" : "top";
  const size = CAPTION_V2.size;
  const y = Math.round(STAGE.height * (position === "top" ? CAPTION_V2.topY : CAPTION_V2.bottomY));
  return { lines: captionChunks(c.text), position, baselines: [y], band: { top: y - size * 0.86 - 6, bottom: y + size * 0.28 + 8 } };
}

function captionFrame(scene: Scene, t: number): SceneFrame["caption"] {
  const c = scene.caption;
  if (!c || !c.text?.trim()) return undefined;
  const position = c.position === "bottom" ? "bottom" : "top";
  const ch = captionChunkAt(c.text, scene.duration, t, position, STAGE.height, STAGE.width);
  if (!ch) return { words: [], size: CAPTION_V2.size, position };
  const outStart = scene.duration - SCENE_OUT;
  const fadeOut = t > outStart ? 1 - ease("inQuad", (t - outStart) / SCENE_OUT) : 1;
  const words: CaptionWord[] = ch.words.map((w) => ({ text: w.text, x: w.x, w: w.w, y: ch.y, opacity: fadeOut, dy: 0 }));
  return { words, size: ch.size, position, on: ch.on, pop: ch.pop };
}

/* ------------------------------------------------------------------ */
/* Auto-framing                                                        */
/* ------------------------------------------------------------------ */

/** Framing craft, as fractions of the frame. */
export const FRAMING = {
  /** Feet line. */
  feet: 0.8,
  /** Tallest character: alone, with two or three, and the cap for larger groups (style frame: 62%). */
  tallSolo: 0.66,
  tall: 0.63,
  tallGroup: 0.62,
  /** With a bottom caption, the feet stand this far above its band. */
  aboveCaption: 0.008,
  /** Side margin when a group sets the width. */
  side: 0.1,
  /** Side margin kept for arms, held things and props at rest at the ends of the line. */
  propSide: 0.025,
  /** Slow push-in added when the scene has no camera keys. */
  push: 0.05,
  /** Gap kept between the caption band (or the top edge) and the highest point of the action. */
  headroom: 0.06,
  fps: 12,
  /** Follow the acting sub-group when fitting everyone would shrink the cast below this share of the ideal size. */
  follow: 0.85,
  /** ...and when an empty stretch wider than this share of the ideal view splits the cast. */
  followGap: 0.22,
  /** Side margin around the acting sub-group, and the camera smoothing radius (s). */
  followSide: 0.14,
  followSmooth: 0.9,
  /** Places bleed 680 px past the stage: zooming out further would show their edges. */
  minZoom: 0.62,
  maxZoom: 2.4,
};
/** @deprecated kept for callers of the old default; the push is FRAMING.push. */
export const DEFAULT_PUSH = FRAMING.push;

export interface Framing {
  /** World x at the frame centre and base zoom (before the push-in or authored keys). */
  x: number;
  zoom: number;
  /** Largest zoom that keeps the action clear of the caption band. */
  maxZoom: number;
  /** Frame-space y of the feet line. */
  feet: number;
  ground: number;
  /** World extent of everything at rest, and the highest point any of it reaches. */
  content: { left: number; right: number; top: number };
  /** Where entrances start and exits end: just outside the framed view. */
  offstage: { left: number; right: number };
  /** For widely spread casts: a smoothed camera track that follows whoever is acting. */
  track?: { dt: number; x: number[]; zoom: number[] };
  /** Shot variety: cuts to a medium or close framing on beats (the wide shot between them). */
  shots?: Shot[];
  /** The scene's continuous move without camera keys: x and zoom (a multiple of `zoom`) from start to end. */
  move?: CameraMove;
}

export interface CameraMove {
  kind: "push" | "pan" | "drift";
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

interface Box {
  l: number;
  r: number;
  t: number;
}

function charBox(rig: Rig, a: ActorFrame, props: Scene["props"]): Box {
  const bt = boneTransforms(rig, a.pose);
  let l = Infinity;
  let r = -Infinity;
  let top = Infinity;
  for (const id of Object.keys(rig.joints)) {
    const p = jointWorld(rig, bt, id);
    l = Math.min(l, p.x);
    r = Math.max(r, p.x);
    top = Math.min(top, p.y - 6);
  }
  top = Math.min(top, anchorWorld(rig, bt, rig.anchors.top).y);
  l -= 8;
  r += 8;
  const prop = a.prop ? props?.[a.prop] : undefined;
  if (prop && a.propAt) {
    const ps = prop.scale ?? 1;
    l = Math.min(l, a.propAt.x + prop.bounds.x * ps);
    r = Math.max(r, a.propAt.x + (prop.bounds.x + prop.bounds.w) * ps);
    top = Math.min(top, a.propAt.y + prop.bounds.y * ps);
  }
  return { l: a.x + l * a.scale, r: a.x + r * a.scale, t: a.y + top * a.scale };
}

function propBox(prop: Prop, a: ActorFrame): Box {
  const s = a.scale * a.pose.root.sx;
  const x = a.x + a.pose.root.dx * a.scale;
  const y = a.y + a.pose.root.dy * a.scale;
  return { l: x + prop.bounds.x * s, r: x + (prop.bounds.x + prop.bounds.w) * s, t: y + prop.bounds.y * s * a.pose.root.sy };
}

const framings = new WeakMap<Scene, WeakMap<object, Framing>>();

/**
 * The camera a scene gets from its action: frames where the actors rest (with margins),
 * sizes the tallest character, keeps feet on the feet line and the highest point of the
 * action (jumps, overhead carries) below the caption band. Pure and memoised.
 */
export function frameScene(scene: Scene, rigs: Record<string, Rig>): Framing {
  let byRigs = framings.get(scene);
  if (!byRigs) framings.set(scene, (byRigs = new WeakMap()));
  const hit = byRigs.get(rigs);
  if (hit) return hit;

  const H = STAGE.height;
  const W = STAGE.width;
  const ground = scene.groundY ?? DEFAULT_GROUND;
  const lay = captionLayout(scene);
  // The cast is the subject: feet stand just above a bottom caption's band (the set may crop).
  const feet = lay?.position === "bottom" ? Math.min(FRAMING.feet * H, lay.band.top - FRAMING.aboveCaption * H) : FRAMING.feet * H;
  const topLimit = (lay?.position === "top" ? lay.band.bottom : 0) + FRAMING.headroom * H;

  const timelines = compileScene(scene);
  const n = Math.max(2, Math.ceil(scene.duration * FRAMING.fps) + 1);
  type Sample = { x: number; box: Box; tall: number; rig: boolean; acting: boolean; half?: number };
  const samples: Map<string, Sample>[] = [];
  let pad = 0;
  for (let i = 0; i < n; i++) {
    const t = (scene.duration * i) / (n - 1);
    const m = new Map<string, Sample>();
    for (const a of actorsAt(scene, rigs, timelines, t)) {
      if (a.hidden || (a.opacity ?? 1) < 0.3 || a.row === "fore") continue;
      if (a.kind === "prop") {
        const prop = scene.props?.[a.rig];
        const ptl = timelines.get(a.id);
        // A prop dropping in from above (or popping out) does not set the frame.
        const passing = ptl?.kind === "prop" && [ptl.enter?.clip.id, ptl.exit?.clip.id].some((id) => id && a.active.includes(id));
        if (prop && !passing) m.set(a.id, { x: a.x, box: propBox(prop, a), tall: 0, rig: false, acting: a.active.length > 0 });
        continue;
      }
      const rig = rigs[a.rig];
      if (!rig) continue;
      m.set(a.id, { x: a.x, box: charBox(rig, a, scene.props), tall: -rig.bounds.y * a.scale, rig: true, acting: a.active.length > 0, half: (rig.bounds.w / 2) * a.scale });
      pad = Math.max(pad, (rig.bounds.w / 2) * a.scale + 40);
    }
    samples.push(m);
  }

  const rest: Box[] = [];
  const restCast: Box[] = [];
  const present: Box[] = [];
  const restChars = new Set<string>();
  let tallest = 0;
  samples.forEach((m, i) => {
    for (const [id, v] of m) {
      if (v.box.r < 0 || v.box.l > W) continue;
      present.push(v.box);
      const prev = samples[i - 1]?.get(id);
      const next = samples[i + 1]?.get(id);
      const still = (!prev || Math.abs(prev.x - v.x) < 1.5) && (!next || Math.abs(next.x - v.x) < 1.5);
      if (!still) continue;
      rest.push(v.box);
      if (v.rig) {
        // The body (not a flung arm or what it holds) keeps the side margin.
        const half = Math.min(v.half ?? Infinity, (v.box.r - v.box.l) / 2);
        restCast.push({ ...v.box, l: Math.max(v.box.l, v.x - half), r: Math.min(v.box.r, v.x + half) });
        restChars.add(id);
        tallest = Math.max(tallest, v.tall);
      }
    }
  });
  const use = rest.length ? rest : present;
  if (!use.length) {
    const fr: Framing = {
      x: W / 2,
      zoom: 1,
      maxZoom: 1 + FRAMING.push,
      feet,
      ground,
      content: { left: 0, right: W, top: ground - H / 2 },
      offstage: { left: OFFSTAGE.left, right: OFFSTAGE.right },
    };
    byRigs.set(rigs, fr);
    return fr;
  }
  const left = Math.min(...use.map((b) => b.l));
  const right = Math.max(...use.map((b) => b.r));
  let top = Math.min(...use.map((b) => b.t));
  for (const b of present) if (b.r > left - 60 && b.l < right + 60) top = Math.min(top, b.t);

  const clampZ = (z: number) => Math.min(FRAMING.maxZoom, Math.max(FRAMING.minZoom, z));
  const zTop = (feet - topLimit) / Math.max(ground - top, 1);
  const share = restChars.size <= 1 ? FRAMING.tallSolo : restChars.size <= 3 ? FRAMING.tall : FRAMING.tallGroup;
  const zTall = tallest > 0 ? (share * H) / tallest : Infinity;
  // The cast's bodies keep the side margin; arms, held things and props at rest at the ends of the
  // line may come nearer the edge.
  const castSpan = restCast.length ? Math.max(...restCast.map((b) => b.r)) - Math.min(...restCast.map((b) => b.l)) : right - left;
  const zWide = Math.min((W * (1 - 2 * FRAMING.side)) / Math.max(castSpan, 1), (W * (1 - 2 * FRAMING.propSide)) / Math.max(right - left, 1));
  // Room is kept for part of the slow push (at least 2%); the rest is clamped to zTop in cameraAt,
  // so the push does not shrink the base framing much.
  const zIdeal = clampZ(Math.min(zTall, zTop / (1 + FRAMING.push * 0.4)));
  const zoom = clampZ(Math.min(zIdeal, zWide));
  const x = (left + right) / 2;
  const half = W / 2 / zoom;
  const fr: Framing = {
    x,
    zoom,
    maxZoom: clampZ(Math.max(zoom, zTop)),
    feet,
    ground,
    content: { left, right, top },
    offstage: { left: Math.round(x - half - (pad || 120)), right: Math.round(x + half + (pad || 120)) },
  };
  // Largest empty stretch between where things rest: a split cast, not just a wide one.
  const spans = [...use].sort((p, q) => p.l - q.l);
  let gap = 0;
  let reach = spans[0].r;
  for (const b of spans) {
    gap = Math.max(gap, b.l - reach);
    reach = Math.max(reach, b.r);
  }
  // Whether to follow is judged on the whole line with the full margin (as before the looser fit).
  const zLine = clampZ(Math.min(zIdeal, (W * (1 - 2 * FRAMING.side)) / Math.max(right - left, 1)));
  if (restChars.size >= 2 && zLine < FRAMING.follow * zIdeal && gap > (FRAMING.followGap * W) / zIdeal) {
    const track = followTrack(samples, zIdeal, zLine, (scene.duration) / (n - 1));
    if (track) {
      fr.track = track;
      let l = Infinity;
      let r = -Infinity;
      track.x.forEach((tx, i) => {
        l = Math.min(l, tx - W / 2 / track.zoom[i]);
        r = Math.max(r, tx + W / 2 / track.zoom[i]);
      });
      fr.offstage = { left: Math.round(l - (pad || 120)), right: Math.round(r + (pad || 120)) };
    }
  }
  const key = keyBeat(scene, rigs);
  if (!scene.camera.length && !fr.track) {
    // The move may not cost a front piece the plain push would keep: else it travels less, then not at all.
    const tries = [1, 0.5, 0].map((travel) => planMove(scene, fr, key, travel));
    const hasFront = scene.layers.some((l) => l.plane === "front" && !l.screen && l.pieces?.length);
    fr.move = tries[0];
    if (hasFront) {
      const hidden = (mv: CameraMove) => frontsHidden(scene, rigs, { ...fr, move: mv });
      const floor = hidden(tries[2]);
      fr.move = tries.find((mv, i) => i === 2 || hidden(mv) <= floor) ?? tries[2];
    }
  }
  const shots = planShots(scene, rigs, timelines, fr, lay);
  if (!shots.length && key) {
    const sh = keyShot(scene, rigs, timelines, fr, lay, key);
    if (sh) shots.push(sh);
  }
  if (shots.length) fr.shots = shots;
  byRigs.set(rigs, fr);
  return fr;
}

/* ------------------------------------------------------------------ */
/* Camera move and the key beat                                        */
/* ------------------------------------------------------------------ */

/** The continuous move a scene without camera keys gets (multiples of the wide zoom). */
export const MOVE = {
  /** Push-in: zoom from 1 to this; drift: from driftFrom to this. */
  push: 1.06,
  driftFrom: 1.02,
  drift: 1.055,
  /** Pan: held at this zoom, travelling up to this share of the frame width. */
  panZoom: 1.06,
  pan: 0.06,
  /** How far toward the action the push and drift travel (share of the way). */
  toward: 0.6,
  /** Least sideways travel (share of the frame width) when headroom leaves little zoom. */
  pushTravel: 0.035,
  driftTravel: 0.045,
} as const;

/** What moves first and settles last: 1.6u - 0.6u^2 (already moving at the first frame). */
export const moveCurve = (u: number) => {
  const x = Math.min(1, Math.max(0, u));
  return 1.6 * x - 0.6 * x * x;
};

/** Scenes in a row take turns: the trailing number of the id (scene-3) picks the move, else a hash of it. */
export function moveKind(scene: Pick<Scene, "id">): CameraMove["kind"] {
  const m = /(\d+)$/.exec(scene.id ?? "");
  const n = m ? Number(m[1]) : Math.floor(hash01(scene.id ?? "") * 3);
  return (["drift", "push", "pan"] as const)[n % 3];
}

/** Weight of a clip as the scene's key beat. */
const KEY_WEIGHT: Record<string, number> = { break: 10, give: 9, react: 8, cheer: 8, jump: 8, hold: 7, lift: 7, putdown: 6, clap: 6, present: 6, point: 5, wave: 5, press: 5, take: 5, shrug: 4, think: 4, talk: 3, write: 3, type: 3, nod: 2 };

export interface KeyBeat {
  t0: number;
  t1: number;
  actor: string;
}

/** The scene's key beat: its strongest action (a break, a hand-over, a reaction, a cheer), the main actor's on a tie. */
export function keyBeat(scene: Scene, rigs: Record<string, Rig>): KeyBeat | null {
  const on = new Set(scene.actors.filter((a) => a.row !== "fore" && (rigs[a.rig] || scene.props?.[a.rig])).map((a) => a.id));
  const busy = new Map<string, number>();
  for (const c of scene.clips) if (on.has(c.actor) && c.verb !== "emote") busy.set(c.actor, (busy.get(c.actor) ?? 0) + c.t1 - c.t0);
  let best: { c: Clip; w: number } | null = null;
  for (const c of scene.clips) {
    if (!on.has(c.actor)) continue;
    const id = c.verb === "do" ? String(c.params?.motion ?? "") : c.verb;
    const w = (KEY_WEIGHT[id] ?? 0) + (busy.get(c.actor) ?? 0) / 100;
    if (w >= 1 && (!best || w > best.w + 1e-9)) best = { c, w };
  }
  return best ? { t0: best.c.t0, t1: best.c.t1, actor: best.c.actor } : null;
}

/** x range the camera may take at zoom z without cutting anything at rest. */
function panRange(fr: Framing, z: number): [number, number] {
  const half = STAGE.width / 2 / z;
  const m = (0.03 * STAGE.width) / z;
  const lo = fr.content.right + m - half;
  const hi = fr.content.left - m + half;
  return lo <= hi ? [lo, hi] : [(fr.content.left + fr.content.right) / 2, (fr.content.left + fr.content.right) / 2];
}

/** A gentle move toward where the action is: a push-in, a small pan or a drift-in, by turns. */
function planMove(scene: Scene, fr: Framing, key: KeyBeat | null, travel = 1): CameraMove {
  const tls = compileScene(scene);
  const ktl = key ? tls.get(key.actor) : undefined;
  const focus = ktl ? xAt(ktl.moves, ktl.x0, key!.t0).x : fr.x;
  const kind = moveKind(scene);
  const cap = Math.max(1, fr.maxZoom / fr.zoom);
  const within = (z: number, x: number) => {
    const [lo, hi] = panRange(fr, fr.zoom * z);
    return Math.min(hi, Math.max(lo, x));
  };
  // Never more than a small share of the frame sideways (front pieces ride the parallax faster).
  const reach = (z: number) => (travel * MOVE.pan * STAGE.width) / (fr.zoom * z);
  const toward = (z: number) => within(z, fr.x + Math.max(-reach(z) * 0.6, Math.min(reach(z) * 0.6, (focus - fr.x) * MOVE.toward)));
  const dir = Math.sign(focus - fr.x) || (hash01(scene.id ?? "") < 0.5 ? 1 : -1);
  if (kind === "pan") {
    const z = Math.min(MOVE.panZoom, cap);
    const [lo, hi] = panRange(fr, fr.zoom * z);
    const span = Math.min(hi - lo, reach(z));
    if (span >= 24) {
      const mid = within(z, fr.x + (dir * span) / 4);
      const x0 = within(z, mid - (dir * span) / 2);
      return { kind, x0, x1: within(z, x0 + dir * span), z0: z, z1: z };
    }
  }
  /** Ends toward the action, starting at least `travel` (share of the frame) away from it. */
  const sideways = (z0: number, z1: number, least: number): [number, number] => {
    const x1 = toward(z1);
    const need = (least * travel * STAGE.width) / (fr.zoom * z1);
    const x0 = Math.abs(x1 - fr.x) * 1.5 >= need ? within(z0, fr.x - (x1 - fr.x) * 0.5) : within(z0, x1 - dir * Math.min(need, reach(z1)));
    return [x0, x1];
  };
  if (kind === "drift") {
    const z0 = Math.min(MOVE.driftFrom, cap);
    const z1 = Math.min(MOVE.drift, cap);
    const [x0, x1] = sideways(z0, z1, MOVE.driftTravel);
    return { kind, x0, x1, z0, z1 };
  }
  const z1 = Math.min(MOVE.push, cap);
  // Little room to push (headroom): the push travels sideways toward the action instead.
  const [x0, x1] = z1 < 1.05 ? sideways(1, z1, MOVE.pushTravel) : [fr.x, toward(z1)];
  return { kind: "push", x0, x1, z0: 1, z1 };
}

/* ------------------------------------------------------------------ */
/* Shot variety                                                        */
/* ------------------------------------------------------------------ */

/** A cut-to framing: from t0 to t1 the camera holds this centre and zoom (with the slow push). */
export interface Shot {
  t0: number;
  t1: number;
  kind: "medium" | "close";
  actor: string;
  x: number;
  y: number;
  zoom: number;
}

/** Shot craft: cuts land on beats, never closer than `minShot` apart, never near the scene's ends. */
export const SHOTS = {
  minShot: 1.2,
  /** Medium and close: how much tighter than the wide shot they may go. */
  mediumZoom: 1.6,
  closeZoom: 2.4,
  /** The kept box fills at most this share of the frame. */
  fillW: 0.8,
  fillH: 0.74,
  /** Margin above the kept box, as a share of the frame height. */
  top: 0.1,
  /** Back to the wide shot this long after the beat's clip ends. */
  hold: 0.4,
  /** Scenes shorter than this keep one shot. */
  minScene: 3.6,
} as const;

/** Emotions a close-up is for (a face that reacts). */
const CLOSE_EMOTES = new Set(["shocked", "happy", "sad", "worried", "proud"]);
const CLOSE_MOTIONS = new Set(["react", "think"]);
/** Emotions that only earn a close-up with a big motion or as the last beat. */
const SOFT_EMOTES = new Set(["happy", "proud"]);
const BIG_MOTIONS = new Set(["cheer", "react", "clap", "jump"]);
const MEDIUM_MOTIONS = new Set(["wave", "point", "talk", "present", "press", "write", "type", "clap", "cheer", "shrug", "nod", "give", "take"]);
const UPPER = (id: string) => id !== "root" && !id.startsWith("leg.") && !id.startsWith("foot.");

/** Verbs that carry the story: while another actor does one of these, the camera stays wide. */
const STORY_VERBS = new Set(["enter", "exit", "move", "give", "hold"]);
const STORY_MOTIONS = new Set(["putdown", "lift", "pick-up", "give", "take"]);
const EVERYONE = new Set(["everyone", "everybody", "all", "together", "they", "them", "both", "crowd", "team"]);

/**
 * Whether a cut to `actor` over [t0, t1] would hide the story: another actor (or prop) enters, leaves,
 * walks, carries, gives, takes, lifts or puts down then; for a close-up, anyone else moving at all
 * (a face-only emote or a turn is holding still); or the caption is saying another actor's name.
 */
function storyElsewhere(scene: Scene, actor: string, kind: "medium" | "close", t0: number, t1: number, named: { id: string; t0: number; t1: number }[]): boolean {
  const fore = new Set(scene.actors.filter((a) => a.row === "fore").map((a) => a.id));
  for (const c of scene.clips) {
    if (c.actor === actor || fore.has(c.actor) || c.t0 >= t1 || c.t1 <= t0) continue;
    if (STORY_VERBS.has(c.verb)) return true;
    if (c.verb === "do" && STORY_MOTIONS.has(String(c.params?.motion ?? ""))) return true;
    if (kind === "close" && c.verb !== "emote" && c.verb !== "face") return true;
  }
  return named.some((w) => w.id !== actor && w.t0 < t1 && w.t1 > t0);
}

/** When the caption's chunk with another actor's name in it is on screen (words matched to actor and cast ids). */
function captionNames(scene: Scene, rigs: Record<string, Rig>): { id: string; t0: number; t1: number }[] {
  const text = scene.caption?.text;
  if (!text) return [];
  const tm = captionTiming(text, scene.duration);
  const norm = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, "");
  const stems = scene.actors.map((a) => {
    const names = [a.id.replace(/-\d+$/, ""), a.rig.replace(/~\d+$/, ""), rigs[a.rig]?.name ?? ""].flatMap((v) => v.toLowerCase().split(/[^a-z0-9]+/)).filter((v) => v.length >= 3);
    return { id: a.id, names: new Set(names.flatMap((v) => [v, v.replace(/s$/, ""), `${v}s`])) };
  });
  const out: { id: string; t0: number; t1: number }[] = [];
  let i = 0;
  tm.chunks.forEach((chunk, k) => {
    const start = tm.starts[i] ?? 0;
    const next = tm.starts[i + chunk.length] ?? scene.duration;
    for (const w of chunk) {
      // "Everyone cheers": the whole cast is the subject.
      if (EVERYONE.has(norm(w))) out.push({ id: "*", t0: start, t1: next });
      for (const st of stems) if (st.names.has(norm(w))) out.push({ id: st.id, t0: start, t1: next });
    }
    i += chunk.length;
    void k;
  });
  return out;
}

/**
 * Plan cuts for a scene with no camera keys: on each beat (a gesture or a reaction) cut to a medium
 * on the actor (hands and held prop kept in frame) or a close on a reacting face, then back to the
 * wide shot. Deterministic; cuts are at least SHOTS.minShot apart and clear of both ends.
 */
function planShots(scene: Scene, rigs: Record<string, Rig>, timelines: Map<string, TL>, fr: Framing, lay: CaptionLayout | null): Shot[] {
  if (scene.camera.length || scene.duration < SHOTS.minScene || fr.track) return [];
  const H = STAGE.height;
  const W = STAGE.width;
  const chars = scene.actors.filter((a) => a.row !== "fore" && rigs[a.rig]);
  if (!chars.length) return [];
  type Beat = { t0: number; t1: number; actor: string; kind: "medium" | "close"; hands: boolean; soft?: boolean };
  const beats: Beat[] = [];
  for (const c of scene.clips) {
    if (!chars.some((a) => a.id === c.actor)) continue;
    if (c.verb === "emote") {
      const e = emotionOf(c.params?.emotion) ?? "shocked";
      const m = clipMotion("biped", c);
      // Happy and proud are close-ups only with a big motion (or as the last beat, see below).
      const big = !!m && BIG_MOTIONS.has(m.id);
      if (m?.id === "react" || (CLOSE_EMOTES.has(e) && !SOFT_EMOTES.has(e)) || (SOFT_EMOTES.has(e) && big))
        beats.push({ t0: c.t0, t1: c.t1, actor: c.actor, kind: "close", hands: !!m });
      else if (SOFT_EMOTES.has(e)) beats.push({ t0: c.t0, t1: c.t1, actor: c.actor, kind: "close", hands: !!m, soft: true });
    } else if (c.verb === "do") {
      const id = String(c.params?.motion ?? "");
      if (CLOSE_MOTIONS.has(id)) beats.push({ t0: c.t0, t1: c.t1, actor: c.actor, kind: "close", hands: true });
      else if (MEDIUM_MOTIONS.has(id)) beats.push({ t0: c.t0, t1: c.t1, actor: c.actor, kind: "medium", hands: true });
    }
  }
  beats.sort((a, b) => a.t0 - b.t0 || a.actor.localeCompare(b.actor));
  // A soft emote (happy, proud) earns its close-up only as the scene's last beat.
  for (let i = beats.length - 2; i >= 0; i--) if (beats[i].soft) beats.splice(i, 1);
  const out: Shot[] = [];
  let lastCut = 0;
  const end = scene.duration - SHOTS.minShot;
  const named = captionNames(scene, rigs);
  const topLimit = Math.max(SHOTS.top * H, lay?.position === "top" ? lay.band.bottom + 12 : 0);
  const bottomLimit = lay?.position === "bottom" ? lay.band.top - 12 : 0.94 * H;
  for (const b of beats) {
    const t0 = b.t0;
    if (t0 - lastCut < SHOTS.minShot || t0 > end - SHOTS.minShot) continue;
    // Somebody else acting at the same time: stay wide.
    if (scene.clips.some((c) => c.actor !== b.actor && c.verb === "do" && c.t0 < b.t1 && c.t1 > t0 && chars.some((a) => a.id === c.actor))) continue;
    const t1 = Math.min(end, Math.max(t0 + SHOTS.minShot, b.t1 + SHOTS.hold));
    // The story is elsewhere (someone comes or goes, carries, gives, lifts, puts down): stay wide.
    if (storyElsewhere(scene, b.actor, b.kind, t0, t1, named)) continue;
    // What the shot must keep: the face, and the hands and held prop while they act.
    let l = Infinity;
    let r = -Infinity;
    let top = Infinity;
    let bot = -Infinity;
    for (let t = t0; t <= t1 + 1e-9; t += 1 / FRAMING.fps) {
      const a = actorsAt(scene, rigs, timelines, t).find((x) => x.id === b.actor);
      if (!a || a.hidden) continue;
      const rig = rigs[a.rig];
      const bt = boneTransforms(rig, a.pose);
      const pts: Vec2[] = [anchorWorld(rig, bt, rig.anchors.top), anchorWorld(rig, bt, rig.anchors.mouth), jointWorld(rig, bt, "neck")];
      const head = rig.joints.head ? jointWorld(rig, bt, "head") : pts[2];
      const hw = 32;
      pts.push({ x: head.x - hw, y: head.y }, { x: head.x + hw, y: head.y });
      if (b.kind === "medium" || b.hands) {
        for (const id of Object.keys(rig.joints)) if (UPPER(id)) pts.push(jointWorld(rig, bt, id));
        pts.push(anchorWorld(rig, bt, rig.anchors.handL), anchorWorld(rig, bt, rig.anchors.handR));
        if (b.kind === "medium") pts.push({ x: 0, y: rig.joints.hips?.y ?? -86 });
      }
      const prop = a.prop ? scene.props?.[a.prop] : undefined;
      if (prop && a.propAt) {
        const ps = prop.scale ?? 1;
        pts.push({ x: a.propAt.x + prop.bounds.x * ps, y: a.propAt.y + prop.bounds.y * ps }, { x: a.propAt.x + (prop.bounds.x + prop.bounds.w) * ps, y: a.propAt.y + (prop.bounds.y + prop.bounds.h) * ps });
      }
      for (const p of pts) {
        const x = a.x + p.x * a.scale;
        const y = a.y + p.y * a.scale;
        l = Math.min(l, x - 12);
        r = Math.max(r, x + 12);
        top = Math.min(top, y - 10);
        bot = Math.max(bot, y + 12);
      }
    }
    if (!(l < r && top < bot)) continue;
    const want = fr.zoom * (b.kind === "close" ? SHOTS.closeZoom : SHOTS.mediumZoom);
    const room = bottomLimit - topLimit;
    let z = Math.min(want, (SHOTS.fillW * W) / (r - l), (Math.min(SHOTS.fillH * H, room) / (bot - top)), FRAMING.maxZoom);
    // Not worth a cut when it is barely tighter than the wide shot.
    if (z < fr.zoom * 1.22) continue;
    z = Math.max(z, fr.zoom);
    // The kept box sits just under the top margin (or centred in the room when it is short).
    const boxH = (bot - top) * z;
    const yTop = topLimit + Math.max(0, (room - boxH) * (b.kind === "close" ? 0.35 : 0.15));
    const y = top + (H / 2 - yTop) / z;
    out.push({ t0, t1, kind: b.kind, actor: b.actor, x: (l + r) / 2, y, zoom: z });
    lastCut = t1;
  }
  return out;
}

/**
 * When no single actor earns a cut, the key beat may: a medium on everyone acting in it (and what they
 * hold or hand over), so the cut never leaves an action out of frame. Same craft as planShots: clear
 * of both ends, the caption band kept, and only when it is clearly tighter than the wide shot.
 */
function keyShot(scene: Scene, rigs: Record<string, Rig>, timelines: Map<string, TL>, fr: Framing, lay: CaptionLayout | null, key: KeyBeat): Shot | null {
  if (scene.camera.length || scene.duration < SHOTS.minScene || fr.track) return null;
  const H = STAGE.height;
  const W = STAGE.width;
  const end = scene.duration - SHOTS.minShot;
  const t0 = key.t0;
  if (t0 < SHOTS.minShot || t0 > end - SHOTS.minShot) return null;
  const t1 = Math.min(end, Math.max(t0 + SHOTS.minShot, key.t1 + SHOTS.hold));
  const fore = new Set(scene.actors.filter((a) => a.row === "fore").map((a) => a.id));
  // Someone else comes, goes, walks, carries or hands over meanwhile: that is the story, stay wide.
  for (const c of scene.clips) {
    if (c.actor === key.actor || fore.has(c.actor) || c.t0 >= t1 || c.t1 <= t0) continue;
    if (STORY_VERBS.has(c.verb) || (c.verb === "do" && STORY_MOTIONS.has(String(c.params?.motion ?? "")))) return null;
  }
  const group = new Set([key.actor]);
  for (const c of scene.clips) if (c.verb !== "emote" && c.t0 < t1 && c.t1 > t0 && !fore.has(c.actor)) group.add(c.actor);
  for (const c of scene.clips) {
    if (!group.has(c.actor)) continue;
    if (c.verb === "give" && typeof c.params?.to === "string") group.add(c.params.to);
    if (c.verb === "hold" && typeof c.params?.prop === "string" && scene.actors.some((a) => a.id === c.params!.prop)) group.add(c.params.prop);
  }
  const chars = scene.actors.filter((a) => a.row !== "fore" && rigs[a.rig]);
  // The caption names someone outside the shot (or everyone, and not all are in it): stay wide.
  const named = captionNames(scene, rigs).filter((w) => w.t0 < t1 && w.t1 > t0);
  if (named.some((w) => (w.id === "*" ? chars.some((a) => !group.has(a.id)) : !group.has(w.id)))) return null;
  let l = Infinity;
  let r = -Infinity;
  let top = Infinity;
  let bot = -Infinity;
  const keep = (x: number, y: number) => {
    l = Math.min(l, x - 12);
    r = Math.max(r, x + 12);
    top = Math.min(top, y - 10);
    bot = Math.max(bot, y + 12);
  };
  for (let t = t0; t <= t1 + 1e-9; t += 1 / FRAMING.fps) {
    for (const a of actorsAt(scene, rigs, timelines, t)) {
      if (!group.has(a.id) || a.hidden || (a.opacity ?? 1) < 0.3) continue;
      if (a.kind === "prop") {
        const prop = scene.props?.[a.rig];
        if (!prop) continue;
        const b = propBox(prop, a);
        // A medium keeps a prop's top half (a machine that breaks, a load handed over).
        keep(b.l, b.t);
        keep(b.r, b.t + (a.y - b.t) * 0.5);
        continue;
      }
      const rig = rigs[a.rig];
      if (!rig) continue;
      const bt = boneTransforms(rig, a.pose);
      const pts: Vec2[] = [anchorWorld(rig, bt, rig.anchors.top), anchorWorld(rig, bt, rig.anchors.handL), anchorWorld(rig, bt, rig.anchors.handR), { x: 0, y: rig.joints.hips?.y ?? -86 }];
      for (const id of Object.keys(rig.joints)) if (UPPER(id)) pts.push(jointWorld(rig, bt, id));
      const prop = a.prop ? scene.props?.[a.prop] : undefined;
      if (prop && a.propAt) {
        const ps = prop.scale ?? 1;
        pts.push({ x: a.propAt.x + prop.bounds.x * ps, y: a.propAt.y + prop.bounds.y * ps }, { x: a.propAt.x + (prop.bounds.x + prop.bounds.w) * ps, y: a.propAt.y + (prop.bounds.y + prop.bounds.h) * ps });
      }
      for (const p of pts) keep(a.x + p.x * a.scale, a.y + p.y * a.scale);
    }
  }
  if (!(l < r && top < bot)) return null;
  const topLimit = Math.max(SHOTS.top * H, lay?.position === "top" ? lay.band.bottom + 12 : 0);
  const bottomLimit = lay?.position === "bottom" ? lay.band.top - 12 : 0.94 * H;
  const room = bottomLimit - topLimit;
  let z = Math.min(fr.zoom * SHOTS.mediumZoom, (SHOTS.fillW * W) / (r - l), Math.min(SHOTS.fillH * H, room) / (bot - top), FRAMING.maxZoom);
  if (z < fr.zoom * 1.22) return null;
  z = Math.max(z, fr.zoom);
  const yTop = topLimit + Math.max(0, (room - (bot - top) * z) * 0.15);
  return { t0, t1, kind: "medium", actor: key.actor, x: (l + r) / 2, y: top + (H / 2 - yTop) / z, zoom: z };
}

/** Smoothed camera path that frames whoever is acting (held between actions). */
function followTrack(samples: Map<string, { box: Box; acting: boolean }>[], zIdeal: number, zMin: number, dt: number): Framing["track"] | null {
  const W = STAGE.width;
  const want: ({ x: number; z: number } | null)[] = samples.map((m) => {
    let l = Infinity;
    let r = -Infinity;
    for (const v of m.values()) {
      if (!v.acting || v.box.r < 0 || v.box.l > W) continue;
      l = Math.min(l, v.box.l);
      r = Math.max(r, v.box.r);
    }
    if (l === Infinity) return null;
    const z = Math.max(zMin, Math.min(zIdeal, (W * (1 - 2 * FRAMING.followSide)) / Math.max(r - l, 1)));
    return { x: (l + r) / 2, z };
  });
  const first = want.find((w) => w);
  if (!first) return null;
  let last = first;
  const xs: number[] = [];
  const zs: number[] = [];
  for (const w of want) {
    if (w) last = w;
    xs.push(last.x);
    zs.push(last.z);
  }
  // Three box blurs approximate a gaussian: a gentle, deterministic move.
  const k = Math.max(1, Math.round(FRAMING.followSmooth / Math.max(dt, 1e-3)));
  const blur = (a: number[]) => a.map((_, i) => {
    let sum = 0;
    let c = 0;
    for (let j = i - k; j <= i + k; j++) {
      sum += a[Math.min(a.length - 1, Math.max(0, j))];
      c++;
    }
    return sum / c;
  });
  let x = xs;
  let z = zs;
  for (let i = 0; i < 3; i++) {
    x = blur(x);
    z = blur(z);
  }
  return { dt, x, zoom: z };
}

function trackAt(track: NonNullable<Framing["track"]>, t: number): { x: number; zoom: number } {
  const f = Math.max(0, Math.min(track.x.length - 1, t / track.dt));
  const i = Math.min(track.x.length - 2, Math.floor(f));
  if (i < 0) return { x: track.x[0], zoom: track.zoom[0] };
  const u = f - i;
  return { x: track.x[i] + (track.x[i + 1] - track.x[i]) * u, zoom: track.zoom[i] + (track.zoom[i + 1] - track.zoom[i]) * u };
}

function sampleKeys(scene: Scene, t: number): { x: number; y: number; zoom: number } | null {
  const keys = [...scene.camera].sort((a, b) => a.t - b.t);
  if (keys.length === 0) return null;
  if (t <= keys[0].t) return keys[0];
  const last = keys[keys.length - 1];
  if (t >= last.t) return last;
  let i = 0;
  while (t >= keys[i + 1].t) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const w = ease(a.ease ?? "inOutCubic", (t - a.t) / (b.t - a.t));
  return { x: a.x + (b.x - a.x) * w, y: a.y + (b.y - a.y) * w, zoom: a.zoom + (b.zoom - a.zoom) * w };
}

/**
 * Camera at t. Without keys: the auto frame plus a slow push-in that keeps the feet line.
 * Authored keys are read relative to the auto frame (zoom multiplies it, x pans from the
 * stage centre), clamped so nothing at rest is cut and the action stays below the caption.
 */
export function cameraAt(scene: Scene, fr: Framing, t: number): { x: number; y: number; zoom: number } {
  const k = sampleKeys(scene, t);
  const shot = !k ? fr.shots?.find((sh) => t >= sh.t0 && t < sh.t1) : undefined;
  if (shot) {
    // A cut-to shot holds its framing with a gentle push of its own.
    const u = ease("inOutSine", Math.min(1, (t - shot.t0) / Math.max(shot.t1 - shot.t0, 1e-3)));
    return { x: shot.x, y: shot.y, zoom: shot.zoom * (1 + 0.6 * FRAMING.push * u) };
  }
  const base = fr.track ? trackAt(fr.track, t) : { x: fr.x, zoom: fr.zoom };
  let z: number;
  let x = base.x;
  if (!k && fr.move && !fr.track) {
    const w = moveCurve(t / Math.max(scene.duration, 1e-3));
    const mv = fr.move;
    z = base.zoom * (mv.z0 + (mv.z1 - mv.z0) * w);
    x = mv.x0 + (mv.x1 - mv.x0) * w;
  } else if (!k) {
    const u = ease("inOutSine", Math.min(1, Math.max(0, t / Math.max(scene.duration, 1e-3))));
    z = base.zoom * (1 + FRAMING.push * u);
  } else {
    // Authored keys keep the slow push underneath them.
    const u = ease("inOutSine", Math.min(1, Math.max(0, t / Math.max(scene.duration, 1e-3))));
    z = base.zoom * (Number.isFinite(k.zoom) && k.zoom > 0 ? k.zoom : 1) * (1 + FRAMING.push * u);
    x = base.x + (Number.isFinite(k.x) ? k.x - STAGE.width / 2 : 0);
  }
  z = Math.min(Math.max(z, FRAMING.minZoom), Math.max(fr.maxZoom, base.zoom));
  if (!fr.track) {
    // Nothing at rest is cut (a following camera frames the acting group instead).
    const half = STAGE.width / 2 / z;
    const m = (0.03 * STAGE.width) / z;
    const lo = fr.content.right + m - half;
    const hi = fr.content.left - m + half;
    x = lo <= hi ? Math.min(hi, Math.max(lo, x)) : (fr.content.left + fr.content.right) / 2;
  }
  return { x, y: fr.ground - (fr.feet - STAGE.height / 2) / z, zoom: z };
}

/** Camera at t for a scene and its rigs (auto-framed). */
export function sampleCamera(scene: Scene, t: number, rigs: Record<string, Rig> = {}): { x: number; y: number; zoom: number } {
  return cameraAt(scene, frameScene(scene, rigs), t);
}

/**
 * The part of a set layer (at a horizontal parallax depth) that stays in frame for the
 * whole scene, in that layer's coordinates. compose places the set's shape inside it.
 */
export function setWindow(scene: Scene, rigs: Record<string, Rig>, depth = 0.85): { left: number; right: number; top: number; bottom: number } {
  const fr = frameScene(scene, rigs);
  let left = -Infinity;
  let right = Infinity;
  let top = -Infinity;
  let bottom = Infinity;
  const views = Array.from({ length: 11 }, (_, i) => cameraAt(scene, fr, (scene.duration * i) / 10));
  for (const c of views) {
    const mid = STAGE.width / 2 + depth * (c.x - STAGE.width / 2);
    left = Math.max(left, mid - STAGE.width / 2 / c.zoom);
    right = Math.min(right, mid + STAGE.width / 2 / c.zoom);
    top = Math.max(top, c.y - STAGE.height / 2 / c.zoom);
    bottom = Math.min(bottom, c.y + STAGE.height / 2 / c.zoom);
  }
  // A camera that travels far: place the shape for the middle of the scene (a pan may reveal it).
  if (right - left < 600) {
    const c = views[5];
    const mid = STAGE.width / 2 + depth * (c.x - STAGE.width / 2);
    return { left: mid - STAGE.width / 2 / c.zoom, right: mid + STAGE.width / 2 / c.zoom, top, bottom };
  }
  return { left, right, top, bottom };
}

/**
 * A good still for thumbnails: the moment between 40 % and 60 % of the scene with the most
 * actors on stage and at rest (ties go to the middle).
 */
export function posterTime(scene: Scene): number {
  const d = scene.duration;
  if (!(d > 0)) return 0;
  const tls = compileScene(scene);
  let best = d / 2;
  let bestScore = -Infinity;
  for (let i = 0; i <= 20; i++) {
    const t = d * (0.4 + (0.2 * i) / 20);
    let score = -Math.abs(t / d - 0.5);
    for (const tl of tls.values()) {
      const { x } = xAt(tl.moves, tl.x0, t);
      if (x < -40 || x > STAGE.width + 40) continue;
      const moving = tl.moves.some((m) => m.from !== m.to && t >= m.clip.t0 && t <= m.clip.t1);
      if (tl.kind === "prop") {
        if (tl.enter && t < tl.enter.clip.t1) continue;
        if (tl.exit && t > tl.exit.clip.t0) continue;
      }
      if (!moving) score += 1;
    }
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = t;
    }
  }
  return Math.round(best * 100) / 100;
}

/* ------------------------------------------------------------------ */
/* Evaluate                                                            */
/* ------------------------------------------------------------------ */

function actorsAt(scene: Scene, rigs: Record<string, Rig>, timelines: Map<string, TL>, t: number): ActorFrame[] {
  const chars = new Map<string, CharState>();
  for (const a of scene.actors) {
    const tl = timelines.get(a.id);
    if (tl?.kind === "rig" && rigs[a.rig]) chars.set(a.id, charState(scene, rigs, tl, t));
  }
  const actors: ActorFrame[] = [];
  for (const tl of timelines.values()) {
    const a = tl.actor;
    if (tl.kind === "prop") {
      actors.push(propFrame(scene, rigs, timelines, tl, t, chars));
      continue;
    }
    const st = chars.get(a.id);
    if (!st) continue;
    const frame = st.frame;
    const h = st.hold;
    if (h) {
      const propActorTl = h.actor ? timelines.get(h.actor) : undefined;
      const holders = propActorTl?.kind === "prop" ? eventAt(propActorTl.holders, t) : null;
      const single = !holders || holders.value.ids.length <= 1;
      const attached = !holders || t - holders.since >= 0.18 || (propActorTl?.kind === "prop" && !!propActorTl.synthetic);
      const beforeGrab = h.lift ? t < h.grab : false;
      if (single && attached && !beforeGrab && t >= h.grab) {
        frame.prop = h.key;
        frame.propAt = gripLocal(st.rig, frame.pose, h, scene.props?.[h.key], t);
      }
    }
    if (frame.row !== "fore") {
      const sh = shadowFor(st.rig, frame);
      // Contact shadows fall away from the place's light (a little; they stay under the feet).
      if (sh && scene.look) sh.x -= scene.look.light * sh.rx * 0.28;
      frame.shadow = sh;
    }
    actors.push(frame);
  }
  handOff(scene, timelines, chars, t);
  return actors;
}

/** Half-width (s) of the hand-off window around a give's midpoint. */
const HANDOFF = 0.12;
/** Rise (character units) of the arc a handed-over prop travels on. */
const HANDOFF_ARC = 9;

/** Through a give the prop glides from the giver's hand to the taker's instead of jumping between them. */
function handOff(scene: Scene, timelines: Map<string, TL>, chars: Map<string, CharState>, t: number) {
  for (const tl of timelines.values()) {
    if (tl.kind !== "rig") continue;
    for (const g of tl.gives) {
      if (Math.abs(t - g.mid) >= HANDOFF) continue;
      const a = chars.get(tl.actor.id);
      const b = chars.get(g.to);
      if (!a || !b) continue;
      const prop = scene.props?.[g.hold.key];
      const ga = gripLocal(a.rig, a.frame.pose, { ...g.hold, hand: g.hand }, prop);
      const gb = gripLocal(b.rig, b.frame.pose, g.hold, prop);
      const wa = { x: a.frame.x + a.s * ga.x, y: a.frame.y + a.s * ga.y };
      const wb = { x: b.frame.x + b.s * gb.x, y: b.frame.y + b.s * gb.y };
      const u = smoothstep((t - (g.mid - HANDOFF)) / (2 * HANDOFF));
      // On a small arc between the hands, not a straight slide.
      const arc = Math.sin(Math.PI * u) * Math.min(HANDOFF_ARC * a.s, Math.abs(wb.x - wa.x) * 0.25);
      const w = { x: wa.x + (wb.x - wa.x) * u, y: wa.y + (wb.y - wa.y) * u - arc };
      const holder = t < g.mid ? a : b;
      if (holder.frame.prop !== g.hold.key || !holder.frame.propAt) continue;
      holder.frame.propAt = { x: (w.x - holder.frame.x) / holder.s, y: (w.y - holder.frame.y) / holder.s };
    }
  }
}

/** Scene in/out craft (seconds, frame px): a soft cut that needs nothing from neighbouring scenes. */
export const SCENE_IN = { shape: 0.35, rise: 18, shapeRise: 14, each: 0.26, spread: 0.12 } as const;
export const SCENE_OUT = 0.22;

const openers = new WeakMap<Scene, Map<string, number>>();

/** Actors on stage at t = 0 (not entering), each with its arrival delay, staggered left to right. */
function sceneOpeners(scene: Scene, fr: Framing, timelines: Map<string, TL>): Map<string, number> {
  const hit = openers.get(scene);
  if (hit) return hit;
  const cam = cameraAt(scene, fr, 0);
  const half = STAGE.width / 2 / cam.zoom;
  const on: { id: string; x: number }[] = [];
  for (const tl of timelines.values()) {
    if (tl.kind === "prop" && (tl.synthetic || (tl.enter && tl.enter.clip.t0 < 0.5))) continue;
    const x = xAt(tl.moves, tl.x0, 0).x;
    if (x > cam.x - half - 40 && x < cam.x + half + 40) on.push({ id: tl.actor.id, x });
  }
  on.sort((a, b) => a.x - b.x);
  const step = on.length > 1 ? Math.min(0.05, SCENE_IN.spread / (on.length - 1)) : 0;
  const out = new Map(on.map((a, i) => [a.id, i * step]));
  openers.set(scene, out);
  return out;
}

/** Soft cut: actors already on stage rise and fade in over the first ~0.4 s; everything on stage eases out over the last 0.22 s. */
function applySceneInOut(scene: Scene, fr: Framing, timelines: Map<string, TL>, actors: ActorFrame[], t: number) {
  const open = sceneOpeners(scene, fr, timelines);
  const outStart = scene.duration - SCENE_OUT;
  const out = t > outStart ? 1 - ease("inQuad", Math.min(1, (t - outStart) / SCENE_OUT)) : 1;
  for (const a of actors) {
    let k = out;
    const delay = open.get(a.id);
    if (delay !== undefined) {
      const e = ease("outCubic", Math.min(1, Math.max(0, (t - delay) / SCENE_IN.each)));
      k *= e;
      if (e < 1) a.y += (1 - e) * SCENE_IN.rise;
    }
    if (k >= 1) continue;
    a.opacity = (a.opacity ?? 1) * k;
    if (a.shadow) a.shadow = { ...a.shadow, opacity: a.shadow.opacity * k };
  }
}

/** Characters with nothing to do glance at whoever is acting (eyes only, eased in). */
function applyGaze(actors: ActorFrame[], timelines: Map<string, TL>, t: number) {
  const chars = actors.filter((a) => a.kind !== "prop");
  const acting = chars.filter((a) => a.active.length > 0 && a.row !== "fore");
  for (const a of chars) {
    if (a.active.length > 0) continue;
    let target: ActorFrame | null = null;
    for (const b of acting) if (b.id !== a.id && (!target || Math.abs(b.x - a.x) < Math.abs(target.x - a.x))) target = b;
    if (!target || Math.abs(target.x - a.x) < 1) continue;
    const tl = timelines.get(target.id);
    const clips = tl?.kind === "rig" ? [...tl.clips, ...tl.synth.map((s) => s.clip)] : [];
    const since = Math.min(...clips.filter((c) => target!.active.includes(c.id)).map((c) => c.t0), t);
    const w = smoothstep(Math.min(1, Math.max(0, (t - since - 0.1) / 0.35)));
    const look = a.pose.channels.look ?? 0;
    const want = Math.sign(target.x - a.x) * 0.9;
    a.pose.channels = { ...a.pose.channels, gaze: (want - look) * w };
  }
}

/**
 * Per-layer transforms for a camera: each plane scales by zoom^depth and pans by depth (parallax),
 * pinned so the floor line stays put relative to the actors; screen layers stay fixed to the frame.
 * Applied as translate(960 540) scale(scale) translate(-960 -540) translate(dx dy).
 */
export function layerTransform(depth: number, camera: { x: number; y: number; zoom: number }): { dx: number; dy: number; scale: number } {
  const W2 = STAGE.width / 2;
  const H2 = STAGE.height / 2;
  const s = Math.pow(camera.zoom, depth);
  // Screen y of the floor line on the actors' plane; every plane keeps it there.
  const pinY = H2 + camera.zoom * (PLANE_PIN_Y - camera.y);
  return { dx: -(camera.x - W2) * depth, dy: (pinY - H2) / s + H2 - PLANE_PIN_Y, scale: s };
}

/** Front-plane pieces yield to the cast: caps in the wide shot, the clearance kept, the least worth showing. */
export const FRONT_YIELD = {
  capW: 0.22,
  capH: 0.55,
  /** The head and chest: this top share of a figure's box is never covered. */
  upper: 0.55,
  /** At most this share of a figure's box area may be covered. */
  area: 0.25,
  /** Scales tried after sliding alone fails (of the capped size). */
  scales: [1, 0.9, 0.8, 0.7],
  /** Least that still reads as a corner accent: on-screen width and height shares. */
  sliver: 0.05,
  sliverH: 0.08,
  dt: 1 / 6,
} as const;

type FitSegment = { t0: number; t1: number; fits: Map<string, PieceFit[]> };
const frontFitCache = new WeakMap<Scene, WeakMap<object, Map<string, FitSegment[]>>>();

/**
 * Per shot (cut to cut), where each front-plane piece goes. It may overlap a figure's edge or legs
 * (that is the depth it is for) but never a head or chest, nor more than a quarter of a figure, nor
 * the middle of a carried thing. Capped in size against the wide frame; when it would cover too much
 * it slides outward off its frame edge just far enough, then shrinks (to 70%), and is left out only
 * when no corner accent would remain. Constant through a shot, so nothing pops while the camera
 * eases. Pure and memoised.
 */
function frontFits(scene: Scene, rigs: Record<string, Rig>, fr: Framing, wide: boolean): FitSegment[] {
  let byRigs = frontFitCache.get(scene);
  if (!byRigs) frontFitCache.set(scene, (byRigs = new WeakMap()));
  let byMode = byRigs.get(rigs);
  if (!byMode) byRigs.set(rigs, (byMode = new Map()));
  const key = wide ? "wide" : "auto";
  const hit = byMode.get(key);
  if (hit) return hit;
  const out = fitFronts(scene, rigs, fr, wide);
  byMode.set(key, out);
  return out;
}

/** How many front pieces a framing leaves out of its wide shot (they cannot fit through the move). */
function frontsHidden(scene: Scene, rigs: Record<string, Rig>, fr: Framing): number {
  return fitFronts(scene, rigs, fr, true).reduce((n, seg) => n + [...seg.fits.values()].flat().filter((f) => f.hidden).length, 0);
}

function fitFronts(scene: Scene, rigs: Record<string, Rig>, fr: Framing, wide: boolean): FitSegment[] {
  const out: FitSegment[] = [];
  const fronts = scene.layers.filter((l) => l.plane === "front" && !l.screen && l.pieces?.length);
  if (!fronts.length) return out;
  const W = STAGE.width;
  const H = STAGE.height;
  const C = { x: W / 2, y: H / 2 };
  const frWide: Framing = { ...fr, shots: undefined };
  const frUse = wide ? frWide : fr;
  const timelines = compileScene(scene, fr.offstage);
  // The cap, against the wide shot.
  const camW = cameraAt(scene, frWide, scene.duration / 2);
  const caps = new Map<string, { k: number; ox: number; oy: number; dir: -1 | 1 }>();
  for (const l of fronts) {
    const tf = layerTransform(l.depth, camW);
    for (const pc of l.pieces!) {
      const sx = (v: number) => C.x + tf.scale * (v + tf.dx - C.x);
      const sy = (v: number) => C.y + tf.scale * (v + tf.dy - C.y);
      const dir: -1 | 1 = sx(pc.x + pc.w / 2) < W / 2 ? -1 : 1;
      const visW = Math.max(1, Math.min(W, sx(pc.x + pc.w)) - Math.max(0, sx(pc.x)));
      const visH = Math.max(1, Math.min(H, sy(pc.y + pc.h)) - Math.max(0, sy(pc.y)));
      const k = Math.min(1, (FRONT_YIELD.capW * W) / visW, (FRONT_YIELD.capH * H) / visH);
      // It shrinks toward the frame corner it stands in (not toward a foot far off screen).
      const lx = (v: number) => (v - C.x) / tf.scale + C.x - tf.dx;
      const ly = (v: number) => (v - C.y) / tf.scale + C.y - tf.dy;
      const ox = dir < 0 ? Math.max(pc.x, lx(0)) : Math.min(pc.x + pc.w, lx(W));
      const oy = Math.min(pc.y + pc.h, ly(H));
      caps.set(`${l.id}|${pc.id}`, { k, ox, oy, dir });
    }
  }
  // Cuts split the scene into shots.
  const cuts = new Set<number>([0, scene.duration]);
  if (!wide) for (const sh of fr.shots ?? []) cuts.add(sh.t0).add(sh.t1);
  const edges = [...cuts].filter((t) => t >= 0 && t <= scene.duration).sort((a, b) => a - b);
  for (let i = 0; i + 1 < edges.length; i++) {
    const t0 = edges[i];
    const t1 = edges[i + 1];
    if (t1 - t0 < 1e-6) continue;
    // The cast's screen boxes through the shot.
    const samples: { t: number; cam: { x: number; y: number; zoom: number }; boxes: Box2[] }[] = [];
    const n = Math.max(2, Math.ceil((t1 - t0) / FRONT_YIELD.dt) + 1);
    for (let j = 0; j < n; j++) {
      const t = Math.min(t1 - 1e-4, t0 + ((t1 - t0) * j) / (n - 1));
      const cam = cameraAt(scene, frUse, t);
      const X = (v: number) => W / 2 + cam.zoom * (v - cam.x);
      const Y = (v: number) => H / 2 + cam.zoom * (v - cam.y);
      const boxes: Box2[] = [];
      for (const a of actorsAt(scene, rigs, timelines, t)) {
        if (a.row === "fore" || (a.opacity ?? 1) < 0.3) continue;
        let b: Box | null = null;
        if (a.kind === "prop") {
          const prop = scene.props?.[a.rig];
          if (!prop || a.hidden || !(a.over?.length || a.behind)) continue;
          b = propBox(prop, a);
          const bottom = a.y + (a.pose.root.dy + (prop.bounds.y + prop.bounds.h) * a.pose.root.sy) * a.scale;
          boxes.push({ l: X(b.l), r: X(b.r), t: Y(b.t), b: Y(bottom), prop: true });
          continue;
        }
        const rig = rigs[a.rig];
        if (!rig || a.hidden) continue;
        b = charBox(rig, a, scene.props);
        boxes.push({ l: X(b.l), r: X(b.r), t: Y(b.t), b: Y(a.y) });
      }
      samples.push({ t, cam, boxes });
    }
    const fits = new Map<string, PieceFit[]>();
    for (const l of fronts) {
      const list: PieceFit[] = [];
      for (const pc of l.pieces!) {
        const cap = caps.get(`${l.id}|${pc.id}`)!;
        // Screen box of the piece at a slide (layer units, outward) and a scale (about its outer foot).
        const at = (smp: (typeof samples)[number], slide: number, k: number) => {
          const tf = layerTransform(l.depth, smp.cam);
          const sx = (v: number) => C.x + tf.scale * (v + cap.dir * slide + tf.dx - C.x);
          const sy = (v: number) => C.y + tf.scale * (v + tf.dy - C.y);
          return {
            l: sx(cap.ox + (pc.x - cap.ox) * k),
            r: sx(cap.ox + (pc.x + pc.w - cap.ox) * k),
            t: sy(cap.oy + (pc.y - cap.oy) * k),
            b: sy(cap.oy + (pc.y + pc.h - cap.oy) * k),
          };
        };
        // Overlapping an edge or the legs is wanted (depth); a head or chest, a quarter of a figure or
        // the middle of a carried thing is not.
        const clear = (p: Box2, boxes: Box2[]) =>
          boxes.every((b) => {
            if (b.prop) {
              const cx = (b.l + b.r) / 2;
              const cy = (b.t + b.b) / 2;
              return cx < p.l || cx > p.r || cy < p.t || cy > p.b;
            }
            const ow = Math.min(p.r, b.r) - Math.max(p.l, b.l);
            if (ow <= 0) return true;
            const chestB = b.t + (b.b - b.t) * FRONT_YIELD.upper;
            const oh = Math.min(p.b, b.b) - Math.max(p.t, b.t);
            if (oh <= 0) return true;
            if (ow > 4 && Math.min(p.b, chestB) - Math.max(p.t, b.t) > 4) return false;
            return ow * oh <= FRONT_YIELD.area * (b.r - b.l) * (b.b - b.t);
          });
        const accent = (p: Box2) => Math.min(W, p.r) - Math.max(0, p.l) >= FRONT_YIELD.sliver * W && Math.min(H, p.b) - Math.max(0, p.t) >= FRONT_YIELD.sliverH * H;
        let found: { slide: number; k: number } | null = null;
        for (const kk of FRONT_YIELD.scales) {
          const k = cap.k * kk;
          const step = 8 / layerTransform(l.depth, samples[0].cam).scale;
          for (let slide = 0; slide <= pc.w * k + step; slide += step) {
            let ok = true;
            let shows = true;
            for (const smp of samples) {
              const p = at(smp, slide, k);
              if (!accent(p)) {
                shows = false;
                break;
              }
              if (!clear(p, smp.boxes)) {
                ok = false;
                break;
              }
            }
            if (!shows) break;
            if (ok) {
              found = { slide, k };
              break;
            }
          }
          if (found) break;
        }
        if (!found) list.push({ id: pc.id, dx: 0, dy: 0, scale: cap.k, ox: cap.ox, oy: cap.oy, hidden: true });
        else if (found.k < 1 || found.slide > 0) list.push({ id: pc.id, dx: cap.dir * found.slide, dy: 0, scale: found.k, ox: cap.ox, oy: cap.oy });
      }
      if (list.length) fits.set(l.id, list);
    }
    out.push({ t0, t1, fits });
  }
  return out;
}

type Box2 = { l: number; r: number; t: number; b: number; prop?: boolean };

function sceneLayerFrames(scene: Scene, camera: { x: number; y: number; zoom: number }, t: number, fits?: FitSegment[]): SceneFrame["layers"] {
  const seg = fits?.find((f) => t >= f.t0 && t < f.t1) ?? (fits?.length ? fits[fits.length - 1] : undefined);
  // The old flat set's shape settles in.
  const shapeIn = ease("outCubic", Math.min(1, Math.max(0, t / SCENE_IN.shape)));
  return scene.layers.map((l) => {
    if (l.screen) return { id: l.id, dx: 0, dy: 0, scale: 1 };
    const tf = layerTransform(l.depth, camera);
    if (l.id === "set.shape" && shapeIn < 1) return { id: l.id, ...tf, dy: tf.dy + (1 - shapeIn) * SCENE_IN.shapeRise, opacity: shapeIn };
    const pieces = seg?.fits.get(l.id);
    return { id: l.id, ...tf, ...(pieces ? { pieces } : {}) };
  });
}

/** Fore-row actors stand on the foreground plane: larger, feet below the frame, no shadow. */
/** Fore-row (over-the-shoulder) figures: anchored to the frame, head top this far down, this much bigger than the main row. */
export const FORE_FRAME = { top: 0.63, k: 1.65, kMax: 1.8, kMin: 1.5, shoulders: 0.36, edge: 18, gap: 36 } as const;

/** Widest stretch of frame x the caption covers over the scene (every chunk), or null. */
function captionSpan(scene: Scene): { l: number; r: number } | null {
  const c = scene.caption;
  if (!c?.text?.trim()) return null;
  const tm = captionTiming(c.text, scene.duration);
  let l = Infinity;
  let r = -Infinity;
  let i = 0;
  for (const chunk of tm.chunks) {
    const t = (tm.starts[i] ?? 0) + tm.perWord * (chunk.length - 0.5);
    i += chunk.length;
    const f = captionChunkAt(c.text, scene.duration, Math.min(scene.duration, t), c.position === "bottom" ? "bottom" : "top");
    for (const w of f?.words ?? []) {
      l = Math.min(l, w.x);
      r = Math.max(r, w.x + w.w);
    }
  }
  return l < r ? { l, r } : null;
}

/**
 * The fore row reads as over-the-shoulder figures: drawn in frame space (not moved by the camera), head
 * and shoulders in a bottom corner outside the caption's width, head top about 63% down, about 1.65x
 * the main row's size in the wide shot. Absent while the camera is on a close-up of someone else.
 */
function placeFore(scene: Scene, rigs: Record<string, Rig>, fr: Framing, actors: ActorFrame[], shot: Shot | undefined): SceneFrame["fore"] | undefined {
  const fore = actors.filter((a) => a.row === "fore").sort((p, q) => p.x - q.x || p.id.localeCompare(q.id));
  if (!fore.length) return undefined;
  const W = STAGE.width;
  const H = STAGE.height;
  const cap = captionSpan(scene);
  const used: { left: number; right: number } = { left: FORE_FRAME.edge, right: W - FORE_FRAME.edge };
  for (const a of fore) {
    const rig = rigs[a.rig];
    a.shadow = undefined;
    if (!rig) continue;
    const tallU = -rig.bounds.y;
    const main = tallU * a.scale * fr.zoom;
    const fit = ((1 - 0.01) * H - FORE_FRAME.top * H) / (FORE_FRAME.shoulders * main);
    const k = Math.min(FORE_FRAME.k, FORE_FRAME.kMax, fit);
    const s = a.scale * fr.zoom * k;
    const half = (rig.bounds.w / 2) * s * 0.8;
    const left = a.x < fr.x;
    // In the corner, clear of the caption's words where there is room (always fully in frame).
    let cx: number;
    if (left) {
      const max = (cap && scene.caption?.position === "bottom" ? cap.l - FORE_FRAME.gap : W * 0.3) - half;
      cx = Math.max(used.left + half, Math.min(W * 0.15, max));
      used.left = cx + half;
    } else {
      const min = (cap && scene.caption?.position === "bottom" ? cap.r + FORE_FRAME.gap : W * 0.7) + half;
      cx = Math.min(used.right - half, Math.max(W * 0.85, min));
      used.right = cx - half;
    }
    a.x = cx;
    a.scale = s;
    a.y = FORE_FRAME.top * H + tallU * s;
    // A close-up of someone else leaves no room for a shoulder in front.
    if (shot?.kind === "close" && shot.actor !== a.id) a.opacity = 0;
  }
  return { dx: 0, dy: 0, scale: 1 };
}

/** Face channels for every character: mood, the motion's face, blinks, talking, glances (see acting.ts). */
function applyFaces(actors: ActorFrame[], timelines: Map<string, TL>, t: number) {
  for (const a of actors) {
    if (a.kind === "prop") continue;
    const tl = timelines.get(a.id);
    if (!tl || tl.kind !== "rig") continue;
    const clips = [...tl.clips, ...tl.synth.map((sy) => ({ ...sy.clip, verb: "do" as const, params: { motion: sy.motion } }))];
    const face = faceAt(a, clips, t, (c) => {
      if (c.verb === "do") return typeof c.params?.motion === "string" ? c.params.motion : null;
      if (c.verb === "emote") return clipMotion("biped", c)?.id ?? null;
      return null;
    });
    a.pose.channels = { ...a.pose.channels, ...face, blink: 0 };
  }
}

/**
 * Evaluate a scene at time t (seconds). Pure: the same scene, rigs and t always give
 * a deep-equal frame. Actors whose rig is neither a rig nor a scene prop are skipped.
 * The camera is auto-framed from the action (see frameScene), entrances start just
 * outside the framed view, and the caption sits in a fixed band of the frame.
 */
export function evaluateScene(scene: Scene, rigs: Record<string, Rig>, t: number, opts?: { shot?: "auto" | "wide" }): SceneFrame {
  const fr = frameScene(scene, rigs);
  const camera = cameraAt(scene, opts?.shot === "wide" && fr.shots ? { ...fr, shots: undefined } : fr, t);
  const layers = sceneLayerFrames(scene, camera, t, frontFits(scene, rigs, fr, opts?.shot === "wide" || !fr.shots));
  const timelines = compileScene(scene, fr.offstage);
  const actors = actorsAt(scene, rigs, timelines, t);
  applyGaze(actors, timelines, t);
  applyFaces(actors, timelines, t);
  applySceneInOut(scene, fr, timelines, actors, t);
  const marks = accentMarks({ scene, rigs, actors: actors.filter((a) => a.row !== "fore"), camera, band: captionLayout(scene)?.band ?? null, t, motionOf: clipMotion });
  const shot = opts?.shot === "wide" ? undefined : fr.shots?.find((q) => t >= q.t0 && t < q.t1);
  const fore = placeFore(scene, rigs, fr, actors, shot);
  return { t, camera, layers, actors, ...(fore ? { fore } : {}), caption: captionFrame(scene, t), ...(marks.length ? { marks } : {}) };
}

/* ------------------------------------------------------------------ */
/* Prop size guard                                                     */
/* ------------------------------------------------------------------ */

/** Largest side of a prop, in character units: held in one hand (or by one person), or standing on the floor. */
export const PROP_LIMITS = { hand: 60, floor: 150 } as const;

/**
 * Scene props with their scale clamped so a hand-held prop is never bigger than a torso and a
 * floor prop never dwarfs the cast. Props lifted by several characters are exempt; a
 * load carried low by several (an oven) keeps the floor limit. Returns new Prop objects only where something changed.
 */
export function guardPropSizes(scene: Scene): Record<string, Prop> {
  const props = scene.props ?? {};
  const hand = new Set<string>();
  const group = new Set<string>();
  const load = new Set<string>();
  for (const a of scene.actors) if (a.prop && !isProp(scene, a)) hand.add(a.prop);
  const tls = compileScene(scene);
  for (const tl of tls.values()) {
    if (tl.kind === "rig") {
      for (const h of tl.holds) if (h.value && !h.value.actor) hand.add(h.value.key);
    } else {
      // Holders join one event at a time; only the last event at each instant counts.
      const byT = new Map<number, number>();
      const atT = new Map<number, string | undefined>();
      for (const h of tl.holders) {
        byT.set(h.t, h.value.ids.length);
        atT.set(h.t, h.value.hold?.at);
      }
      for (const [t, n] of byT) {
        if (n === 1) hand.add(tl.actor.rig);
        if (n > 1) (atT.get(t) === "waist" ? load : group).add(tl.actor.rig);
      }
    }
  }
  const out: Record<string, Prop> = {};
  for (const [key, prop] of Object.entries(props)) {
    const scale = prop.scale ?? 1;
    const side = Math.max(prop.bounds.w, prop.bounds.h) * scale;
    // A load carried by several may be as big as a floor prop (an oven), never taller than the cast.
    const limit = hand.has(key) ? PROP_LIMITS.hand : group.has(key) && !load.has(key) ? Infinity : PROP_LIMITS.floor;
    out[key] = side > limit ? { ...prop, scale: (scale * limit) / side } : prop;
  }
  return out;
}

/** Frame-space boxes (1920 x 1080) of every visible actor in an evaluated frame, for staging checks. */
export function frameBoxes(scene: Scene, rigs: Record<string, Rig>, frame: SceneFrame): { id: string; l: number; r: number; t: number; b: number }[] {
  const { x: cx, y: cy, zoom: z } = frame.camera;
  const X = (v: number) => STAGE.width / 2 + z * (v - cx);
  const Y = (v: number) => STAGE.height / 2 + z * (v - cy);
  const out: { id: string; l: number; r: number; t: number; b: number }[] = [];
  for (const a of frame.actors) {
    if (a.hidden || (a.opacity ?? 1) < 0.05) continue;
    let box: Box | null = null;
    let bottom = a.y;
    if (a.kind === "prop") {
      const prop = scene.props?.[a.rig];
      if (!prop) continue;
      box = propBox(prop, a);
      bottom = a.y + (a.pose.root.dy + (prop.bounds.y + prop.bounds.h) * a.pose.root.sy) * a.scale;
    } else if (rigs[a.rig]) box = charBox(rigs[a.rig], a, scene.props);
    if (box && a.row === "fore" && frame.fore) {
      // Fore-row figures are drawn in frame space through the fore transform.
      const f = frame.fore;
      const k = f.scale ?? 1;
      const FX = (v: number) => STAGE.width / 2 + k * (v + f.dx - STAGE.width / 2);
      const FY = (v: number) => STAGE.height / 2 + k * (v + f.dy - STAGE.height / 2);
      out.push({ id: a.id, l: FX(box.l), r: FX(box.r), t: FY(box.t), b: FY(bottom) });
      continue;
    }
    if (box) out.push({ id: a.id, l: X(box.l), r: X(box.r), t: Y(box.t), b: Y(bottom) });
  }
  return out;
}
