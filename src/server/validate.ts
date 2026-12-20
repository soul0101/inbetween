/**
 * Deterministic repair and validation of what the departments return.
 * `repairX` fixes what is safe to fix (clamps, colours, SVG, times, unknown ids) and lists what is not;
 * `checkX` is strict: a document passes only when repair would change nothing and nothing is wrong.
 */
import { emotionOf } from "./faces";
import { actingCast } from "./kinds";
import { MOTION_CATALOG, buildRig, evaluateScene, hasMotion, naturalWalkDuration, referenceRig, svgBox } from "@/engine";
import type { CameraKey, Clip, Rig, SceneActor } from "@/engine/types";
import type { CharacterSpec, DrawnPart, PropSpec, SetSpec } from "@/engine/spec";
import { composeScene } from "@/studio/compose";
import type { CastItem, SceneDoc } from "@/studio/contract";
import { lightness, normaliseHex, paleAtLeast } from "./color";
import {
  ATTACH_POINTS,
  BOTTOM_STYLES,
  HAIR_STYLES,
  SET_SHAPES,
  TIMES_OF_DAY,
  TOP_STYLES,
  VERBS,
  characterSpecSchema,
  issueLines,
  propSpecSchema,
  sceneDocSchema,
  setSpecSchema,
} from "./schemas";
import { drawsSomething, safeSvg } from "./svg";
import { MAX_EXTRAS, extraProblems } from "./extras";

export interface Repaired<T> {
  value: T;
  errors: string[];
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, d = ""): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : d);
const toNum = (v: unknown): number | undefined => {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
};
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, d: number, lo: number, hi: number) => clamp(toNum(v) ?? d, lo, hi);
const round = (v: number, p = 100) => Math.round(v * p) / p;

export function kebabCase(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .replace(/[\s_]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "item"
  );
}

export function uniqueId(base: string, taken: Set<string>): string {
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
  taken.add(id);
  return id;
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], synonyms: Record<string, T> = {}): T | string {
  const s = kebabCase(str(v));
  if ((allowed as readonly string[]).includes(s)) return s as T;
  return synonyms[s] ?? str(v);
}

function hexOr(v: unknown, path: string, errors: string[]): string {
  const h = normaliseHex(v);
  if (!h) errors.push(`${path}: "${str(v)}" is not a colour; use #RRGGBB`);
  return h ?? "#888888";
}

/* ------------------------------ Drawings --------------------------- */

const HAIR_SYN: Record<string, (typeof HAIR_STYLES)[number]> = {
  buzz: "short", crew: "short", pixie: "short", straight: "long", wavy: "long", braid: "ponytail", braids: "ponytail",
  "pony-tail": "ponytail", hat: "cap", "baseball-cap": "cap", "bobbed": "bob", sidepart: "side-part", "top-knot": "bun", none: "bald", shaved: "bald",
};
const TOP_SYN: Record<string, (typeof TOP_STYLES)[number]> = {
  "t-shirt": "tee", tshirt: "tee", blouse: "shirt", polo: "shirt", jumper: "sweater", cardigan: "sweater", blazer: "jacket", overcoat: "coat", gown: "dress",
};
const BOTTOM_SYN: Record<string, (typeof BOTTOM_STYLES)[number]> = { pants: "trousers", jeans: "trousers", slacks: "trousers", chinos: "trousers", leggings: "trousers" };

export function repairExtras(raw: unknown, errors: string[], prefix = "extras"): DrawnPart[] {
  const list = arr(raw);
  if (list.length > MAX_EXTRAS) errors.push(`${prefix}: at most ${MAX_EXTRAS} extras (got ${list.length}); keep the ones the features need`);
  const taken = new Set<string>();
  return list.slice(0, MAX_EXTRAS).map((e, i) => {
    const o = obj(e);
    const label = str(o.label) || str(o.id) || `extra ${i + 1}`;
    const svg = safeSvg(str(o.svg));
    const p = `${prefix}.${i}`;
    const attach = oneOf(o.attach, ATTACH_POINTS, { hand: "handR", "hand-r": "handR", "hand-l": "handL", handr: "handR", handl: "handL", torso: "chest", waist: "hips" });
    if (!(ATTACH_POINTS as readonly string[]).includes(attach)) errors.push(`${p}.attach: "${attach}" must be one of ${ATTACH_POINTS.join(", ")}`);
    const part: DrawnPart = {
      id: uniqueId(kebabCase(str(o.id) || label), taken),
      label: label.slice(0, 40),
      attach: attach as DrawnPart["attach"],
      layer: o.layer === "back" ? "back" : "front",
      svg,
    };
    errors.push(...extraProblems(part).map((e) => `${p}: ${e}`));
    return part;
  });
}

export function repairCharacterSpec(raw: unknown): Repaired<CharacterSpec> {
  const errors: string[] = [];
  const o = obj(raw);
  const b = obj(o.build);
  const hair = obj(o.hair);
  const face = obj(o.face);
  const top = obj(o.top);
  const bottom = obj(o.bottom);
  const m = (v: unknown) => round(num(v, 1, 0.85, 1.2));
  const hairStyle = oneOf(hair.style, HAIR_STYLES, HAIR_SYN);
  const topStyle = oneOf(top.style, TOP_STYLES, TOP_SYN);
  const bottomStyle = oneOf(bottom.style, BOTTOM_STYLES, BOTTOM_SYN);
  const glasses = oneOf(typeof face.glasses === "boolean" ? String(face.glasses) : (face.glasses ?? "none"), ["none", "round", "square"] as const, { no: "none", false: "none", true: "round" });
  const beard = oneOf(typeof face.beard === "boolean" ? String(face.beard) : (face.beard ?? "none"), ["none", "stubble", "full"] as const, { no: "none", false: "none", short: "stubble", true: "full" });
  const spec: CharacterSpec = {
    build: { height: m(b.height), width: m(b.width), head: m(b.head), limb: m(b.limb) },
    skin: hexOr(o.skin, "skin", errors),
    hair: { style: hairStyle as CharacterSpec["hair"]["style"], color: hexOr(hair.color, "hair.color", errors) },
    face: { brows: face.brows !== false, glasses: glasses as CharacterSpec["face"]["glasses"], beard: beard as CharacterSpec["face"]["beard"], ...(face.moustache === true ? { moustache: true } : {}) },
    ...(normaliseHex(o.eye) ? { eye: normaliseHex(o.eye)! } : {}),
    top: {
      style: topStyle as CharacterSpec["top"]["style"],
      color: hexOr(top.color, "top.color", errors),
      sleeve: top.sleeve === "short" ? "short" : "long",
      ...(top.trim !== undefined && top.trim !== null && normaliseHex(top.trim) ? { trim: normaliseHex(top.trim)! } : {}),
    },
    bottom: { style: bottomStyle as CharacterSpec["bottom"]["style"], color: hexOr(bottom.color, "bottom.color", errors) },
    shoes: hexOr(o.shoes, "shoes", errors),
    extras: repairExtras(o.extras, errors),
  };
  const parsed = characterSpecSchema.safeParse(spec);
  if (!parsed.success) errors.push(...issueLines(parsed.error));
  return { value: spec, errors: dedupe(errors) };
}

export function repairPropSpec(raw: unknown): Repaired<PropSpec> {
  const errors: string[] = [];
  const o = obj(raw);
  const svg = safeSvg(str(o.svg));
  let width = round(num(o.width, 120, 8, 240));
  let height = round(num(o.height, 120, 8, 240));
  if (!drawsSomething(svg)) errors.push("svg: draws nothing after the SVG rules were applied");
  else {
    const b = svgBox(svg);
    const tol = 6;
    if (b.minX < -tol || b.minY < -tol || b.maxX > 240 + tol || b.maxY > 240 + tol)
      errors.push(`svg: must stay inside the box 0..width by 0..height, at most 240 (drawing spans x ${Math.round(b.minX)}..${Math.round(b.maxX)}, y ${Math.round(b.minY)}..${Math.round(b.maxY)})`);
    else {
      // Grow the box to the drawing when it spills over (safe: no ink moves).
      width = round(clamp(Math.max(width, b.maxX), 8, 240));
      height = round(clamp(Math.max(height, b.maxY), 8, 240));
    }
  }
  const spec: PropSpec = { svg, width, height };
  const g = obj(o.grip);
  if (toNum(g.x) !== undefined && toNum(g.y) !== undefined) spec.grip = { x: round(clamp(toNum(g.x)!, 0, width)), y: round(clamp(toNum(g.y)!, 0, height)) };
  if (toNum(o.scale) !== undefined) spec.scale = round(clamp(toNum(o.scale)!, PROP_SCALE.min, PROP_SCALE.max));
  const parsed = propSpecSchema.safeParse(spec);
  if (!parsed.success) errors.push(...issueLines(parsed.error));
  return { value: spec, errors: dedupe(errors) };
}

/** On-stage size multiplier of a prop (real size is set by code: see propsize.ts). */
export const PROP_SCALE = { min: 0.1, max: 3 };

/** Minimum HSL lightness so the set stays paler than the cast. */
export const PALE = { wall: 0.86, floor: 0.78, shape: 0.8 };

export function repairSet(raw: unknown): Repaired<SetSpec> {
  const errors: string[] = [];
  const o = obj(raw);
  const pale = (v: unknown, d: string, min: number) => paleAtLeast(normaliseHex(v) ?? d, min);
  const shape = oneOf(o.shape, SET_SHAPES, { circle: "disc", sun: "disc", door: "arch", rectangle: "panel", square: "panel" });
  const set: SetSpec = {
    wall: pale(o.wall, "#F4EFE6", PALE.wall),
    floor: pale(o.floor, "#E6DCCB", PALE.floor),
    shape: ((SET_SHAPES as readonly string[]).includes(shape) ? shape : "none") as SetSpec["shape"],
    shapeColor: pale(o.shapeColor, "#EADFCF", PALE.shape),
    shapeX: Math.round(num(o.shapeX, 1300, 0, 1920)),
  };
  const parsed = setSpecSchema.safeParse(set);
  if (!parsed.success) errors.push(...issueLines(parsed.error));
  return { value: set, errors };
}

export const isPale = (s: SetSpec) => lightness(s.wall) >= PALE.wall - 1e-3 && lightness(s.floor) >= PALE.floor - 1e-3 && lightness(s.shapeColor) >= PALE.shape - 1e-3;

/* -------------------------------- Scenes --------------------------- */

export const SCENE_MIN = 3;
export const SCENE_MAX = 8;
/** Captions show word by word at reading pace: a scene lasts long enough to read its line. */
export const READ_WPS = 2.8;
export const READ_LEAD = 1.0;
export function readSeconds(line: string): number {
  const words = line.trim().split(/\s+/).filter(Boolean).length;
  return Math.min(SCENE_MAX, Math.round((words / READ_WPS + READ_LEAD) * 100) / 100);
}
export const STAGE_X = { min: 160, max: 1760 };
/** Relative size (the engine applies the stage scale); characters stand at least this far apart. */
export const ACTOR_SCALE = { min: 0.6, max: 1.3 };
export const MIN_GAP = 200;
export const KEY_HOLD = 0.5;
export const STAGGER = 0.05;
const LOCOMOTION = new Set(["enter", "move", "exit"]);
const PROP_VERBS = new Set(["enter", "exit", "move", "set", "wait", "do"]);
const PROP_ENTER = new Set(["pop", "drop", "slide", "fade"]);
const HOLD_AT = new Set(["hand", "chest", "overhead"]);
/** A line up to this many characters is its own caption, word for word. */
export const CAPTION_MAX = 90;
const FUNCTION_WORDS = new Set("a an the to of and or but so is are was were be it its she he they her his their them this that with for in on at by from as before after while when who what".split(" "));

/** Why a shortened caption reads as telegraphic (dropped articles and verbs), or null when it reads as a sentence. */
export function telegraphic(text: string): string | null {
  const words = text.toLowerCase().match(/[a-z']+/g) ?? [];
  if (/[;:]/.test(text)) return "uses a semicolon or colon instead of a sentence";
  if (words.length < 4) return "too short to read as a sentence";
  const fn = words.filter((w) => FUNCTION_WORDS.has(w)).length;
  if (fn / words.length < 0.22) return "drops the small words (articles, pronouns); write a plain sentence";
  return null;
}

/** Cuts a long line at a clause boundary (or a word) to fit CAPTION_MAX. */
function cutLine(line: string): string {
  const clause = line.slice(0, CAPTION_MAX).match(/^(.{30,}?)[,;:—–-]\s/);
  if (clause) return `${clause[1].trim()}…`;
  return `${line.slice(0, CAPTION_MAX - 1).replace(/\s+\S*$/, "")}…`;
}

/**
 * The caption of a scene: the line word for word when it fits; a longer line may be shortened by the
 * model if the result is a plain sentence, else code cuts it. `problem` says why a proposal was refused.
 */
export function captionFor(line: string, proposed: string): { text: string; problem?: string } {
  const l = line.replace(/\s+/g, " ").trim();
  if (l.length <= CAPTION_MAX) return { text: l };
  const p = proposed.replace(/\s+/g, " ").trim();
  if (!p) return { text: cutLine(l), problem: `the line is longer than ${CAPTION_MAX} characters: give a caption, a plain shorter sentence` };
  if (p.length > CAPTION_MAX) return { text: cutLine(l), problem: `caption "${p}" is longer than ${CAPTION_MAX} characters` };
  const why = telegraphic(p);
  return why ? { text: cutLine(l), problem: `caption "${p}" ${why}` } : { text: p };
}

export function characterMotions(): string[] {
  return MOTION_CATALOG.filter((m) => m.for === "character" && hasMotion("biped", m.id)).map((m) => m.id);
}
export function propMotions(): string[] {
  return MOTION_CATALOG.filter((m) => m.for === "prop").map((m) => m.id);
}
const isLoop = (id: unknown) => MOTION_CATALOG.find((m) => m.id === id)?.loop ?? false;

/** Rigs for the playability check: drawn characters through the kit, undrawn ones on the reference rig. */
function rigsFor(cast: CastItem[]): Record<string, Rig> {
  const rigs: Record<string, Rig> = {};
  for (const c of cast) {
    if (c.kind !== "character") continue;
    try {
      rigs[c.id] = c.spec ? buildRig(c.id, c.name, c.spec) : { ...probeRig(), id: c.id, name: c.name };
    } catch {
      rigs[c.id] = { ...referenceRig, id: c.id, name: c.name };
    }
  }
  return rigs;
}

const PROBE_SPEC: CharacterSpec = {
  build: { height: 1, width: 1, head: 1, limb: 1 },
  skin: "#C89B7B",
  hair: { style: "short", color: "#3B2A20" },
  face: { brows: true, glasses: "none", beard: "none" },
  top: { style: "tee", color: "#7A8C6E", sleeve: "short" },
  bottom: { style: "trousers", color: "#4A4F5C" },
  shoes: "#2E2A26",
  extras: [],
};
let probe: Rig | undefined;
/** A default house rig, for timing walks before anyone is drawn. */
function probeRig(): Rig {
  if (!probe) {
    try {
      probe = buildRig("probe", "probe", PROBE_SPEC);
    } catch {
      probe = referenceRig;
    }
  }
  return probe;
}

/** Seconds a natural walk over `distance` stage units takes for this character. */
export function walkSeconds(distance: number, rig: Rig = probeRig(), scale = 1): number {
  try {
    return naturalWalkDuration(rig, distance, scale);
  } catch {
    return Math.abs(distance) / 260;
  }
}

export interface SceneContext {
  /** The scene as it was: id, line, mentions and set are kept. */
  base: SceneDoc;
  cast: CastItem[];
  /** Keep clip ids and order (notes); otherwise ids are reassigned c1..cn in time order. */
  keepIds?: boolean;
}

function side(v: unknown): "left" | "right" | undefined {
  const s = str(v).toLowerCase();
  if (s === "left" || s === "l" || s === "-1") return "left";
  if (s === "right" || s === "r" || s === "1") return "right";
  return undefined;
}

function facingOf(v: unknown): 1 | -1 | undefined {
  if (v === 1 || v === -1) return v;
  const s = side(v);
  return s ? (s === "left" ? -1 : 1) : undefined;
}

/**
 * Repairs a model's scene (or a patched scene) into a SceneDoc the engine can play.
 * Accepts `{duration, caption?, actors, clips, camera?}`.
 */
export function repairScene(raw: unknown, ctxIn: SceneContext): Repaired<SceneDoc> {
  // Places are where a scene is set, never actors in it.
  const ctx = { ...ctxIn, cast: actingCast(ctxIn.cast) };
  const errors: string[] = [];
  const o = obj(raw);
  const castById = new Map(ctx.cast.map((c) => [c.id, c]));
  const propIds = new Set(ctx.cast.filter((c) => c.kind === "prop" || c.kind === "import").map((c) => c.id));
  let duration = round(Math.max(num(o.duration, 5, SCENE_MIN, SCENE_MAX), readSeconds(ctx.base.line)));

  /* actors */
  const taken = new Set<string>();
  const actors: SceneActor[] = [];
  const perRig = new Map<string, number>();
  for (const a of arr(o.actors)) {
    const r = obj(a);
    const rig = str(r.rig) || str(r.castId);
    const item = castById.get(rig);
    if (!item) continue; // unknown cast id: dropped with its clips
    const limit = item.kind === "character" ? (item.count ?? 1) : 1;
    if ((perRig.get(rig) ?? 0) >= limit) continue;
    perRig.set(rig, (perRig.get(rig) ?? 0) + 1);
    const id = str(r.id) ? (ctx.keepIds ? str(r.id) : kebabCase(str(r.id))) : rig;
    if (taken.has(id) && ctx.keepIds) {
      errors.push(`actors: id "${id}" is used twice`);
      continue;
    }
    const actor: SceneActor = { id: uniqueId(id, taken), rig };
    if (toNum(r.x) !== undefined) actor.x = Math.round(clamp(toNum(r.x)!, STAGE_X.min, STAGE_X.max));
    // y is left to the engine's ground line for anyone standing on the floor; a prop on a surface keeps its y.
    if (item.kind !== "character" && toNum(r.y) !== undefined) actor.y = Math.round(clamp(toNum(r.y)!, 300, 1000));
    const f = facingOf(r.facing);
    if (f) actor.facing = f;
    if (toNum(r.scale) !== undefined && toNum(r.scale) !== 1) actor.scale = round(clamp(toNum(r.scale)!, ACTOR_SCALE.min, ACTOR_SCALE.max));
    if (item.kind === "character" && typeof r.prop === "string" && propIds.has(r.prop)) {
      actor.prop = r.prop;
      if (r.hand === "L" || r.hand === "R") actor.hand = r.hand;
    }
    // Back row of a crowd (optional engine field): drawn smaller, higher and behind.
    if (item.kind === "character" && (r.row === "back" || r.row === "fore")) actor.row = r.row;
    actors.push(actor);
  }
  const actorById = new Map(actors.map((a) => [a.id, a]));
  const kindOf = (actorId: string) => castById.get(actorById.get(actorId)?.rig ?? "")?.kind;

  const propActorIds = new Set(actors.filter((a) => kindOf(a.id) !== "character").map((a) => a.id));
  const holdable = (v: unknown) => typeof v === "string" && (propIds.has(v) || propActorIds.has(v));

  /* clips */
  const charMotions = new Set(characterMotions());
  const pMotions = new Set(propMotions());
  let clips: Clip[] = [];
  const clipIds = new Set<string>();
  arr(o.clips).forEach((c, i) => {
    const r = obj(c);
    const actor = str(r.actor);
    if (!actorById.has(actor)) return; // unknown actor: dropped
    let verb = str(r.verb).toLowerCase();
    let rawParams = r.params;
    // A motion used as a verb ("present", "nod") means "do" that motion.
    if (!(VERBS as readonly string[]).includes(verb) && MOTION_CATALOG.some((m) => m.id === verb)) {
      rawParams = { ...obj(r.params), motion: verb };
      verb = "do";
    }
    const where = `clips.${i} (${actor} ${verb || "?"})`;
    if (!(VERBS as readonly string[]).includes(verb)) {
      errors.push(`${where}: verb must be one of ${VERBS.join(", ")}`);
      return;
    }
    const isProp = kindOf(actor) !== "character";
    if (isProp && !PROP_VERBS.has(verb)) {
      errors.push(`${where}: a prop can only ${[...PROP_VERBS].join(", ")}`);
      return;
    }
    let t0 = toNum(r.t0) ?? 0;
    let t1 = toNum(r.t1) ?? t0;
    if (t1 < t0) [t0, t1] = [t1, t0];
    t0 = round(clamp(t0, 0, duration));
    t1 = round(clamp(t1, 0, duration));
    if (verb !== "set" && t1 - t0 < 0.2) t1 = round(Math.min(duration, t0 + 0.3));
    if (verb !== "set" && t1 - t0 < 0.2) {
      errors.push(`${where}: starts too close to the end of the scene`);
      return;
    }
    const p = obj(rawParams);
    const params: Record<string, unknown> = {};
    switch (verb) {
      case "enter": {
        const x = Math.round(num(p.x, actorById.get(actor)?.x ?? 960, STAGE_X.min, STAGE_X.max));
        if (isProp) {
          const style = PROP_ENTER.has(str(p.style)) ? str(p.style) : "pop";
          params.style = style;
          if (style === "slide") params.from = side(p.from) ?? (x < 960 ? "left" : "right");
        } else params.from = side(p.from) ?? (x < 960 ? "left" : "right");
        params.x = x;
        break;
      }
      case "exit":
        if (isProp) params.style = PROP_ENTER.has(str(p.style)) ? str(p.style) : "pop";
        if (side(p.to)) params.to = side(p.to);
        break;
      case "move":
        if (toNum(p.x) === undefined) {
          errors.push(`${where}: params.x is required`);
          return;
        }
        params.x = Math.round(clamp(toNum(p.x)!, STAGE_X.min, STAGE_X.max));
        break;
      case "face":
        params.dir = side(p.dir) ?? "left";
        if (!side(p.dir)) errors.push(`${where}: params.dir must be "left" or "right"`);
        break;
      case "do": {
        const motion = kebabCase(str(p.motion));
        const allowed = isProp ? pMotions : charMotions;
        if (!allowed.has(motion)) {
          errors.push(`${where}: motion "${str(p.motion)}" is not in the catalog for ${isProp ? "props" : "characters"} (${[...allowed].join(", ") || "none"})`);
          return;
        }
        params.motion = motion;
        if (toNum(p.speed) !== undefined) params.speed = round(clamp(toNum(p.speed)!, 0.5, 2));
        if (toNum(p.amplitude) !== undefined) params.amplitude = round(clamp(toNum(p.amplitude)!, 0.5, 1.5));
        if (p.hand === "L" || p.hand === "R") params.hand = p.hand;
        break;
      }
      case "hold": {
        const prop = p.prop === null || p.prop === undefined || p.prop === "" ? null : str(p.prop);
        if (prop !== null && !holdable(prop)) return; // unknown prop: dropped
        params.prop = prop;
        if (prop !== null && HOLD_AT.has(str(p.at))) params.at = str(p.at);
        if (prop !== null && ["L", "R", "both"].includes(str(p.hand))) params.hand = str(p.hand);
        break;
      }
      case "give": {
        const to = str(p.to);
        if (!actorById.has(to) || to === actor || kindOf(to) !== "character") return; // unknown receiver: dropped
        params.to = to;
        break;
      }
      case "emote":
        params.emotion = emotionOf(p.emotion) ?? "shocked";
        break;
      case "set": {
        if (toNum(p.x) !== undefined) params.x = Math.round(clamp(toNum(p.x)!, STAGE_X.min, STAGE_X.max));
        if (facingOf(p.facing)) params.facing = facingOf(p.facing);
        if (toNum(p.scale) !== undefined) params.scale = round(clamp(toNum(p.scale)!, ACTOR_SCALE.min, ACTOR_SCALE.max));
        if (!isProp && (p.prop === null || holdable(p.prop))) params.prop = p.prop;
        break;
      }
      default:
        break;
    }
    const wanted = str(r.id);
    const id = ctx.keepIds && wanted && !clipIds.has(wanted) ? wanted : "";
    if (id) clipIds.add(id);
    clips.push({ id, actor, verb: verb as Clip["verb"], t0, t1, ...(Object.keys(params).length ? { params } : {}) });
  });

  if (!ctx.keepIds) {
    clips = clips.map((c, i) => ({ c, i })).sort((a, b) => a.c.t0 - b.c.t0 || a.i - b.i).map(({ c }) => c);
    clips.forEach((c, i) => (c.id = `c${i + 1}`));
  } else {
    let n = clips.length;
    for (const c of clips) if (!c.id) c.id = uniqueId(`c${++n}`, clipIds);
  }

  /* an actor who enters starts off stage, not standing at x before the entrance */
  for (const a of actors) if (a.x !== undefined && clips.some((c) => c.actor === a.id && c.verb === "enter")) delete a.x;

  /* staggered entrances: no two arrivals start within STAGGER of each other */
  if (!ctx.keepIds) {
    const enters = clips.filter((c) => c.verb === "enter").sort((a, b) => a.t0 - b.t0);
    // Carriers bringing one prop in walk in together, holding it from their first step.
    const carriedIn = (e: (typeof clips)[number]) => {
      const h = clips.find((c) => c.actor === e.actor && c.verb === "hold" && typeof c.params?.prop === "string" && Math.abs(c.t0 - e.t0) < 0.05);
      return h ? String(h.params!.prop) : undefined;
    };
    for (let i = 1; i < enters.length; i++) {
      const prop = carriedIn(enters[i]);
      if (prop && prop === carriedIn(enters[i - 1]) && Math.abs(enters[i].t0 - enters[i - 1].t0) < 0.05) continue;
      if (enters[i].t0 - enters[i - 1].t0 < STAGGER) {
        const shift = round(enters[i - 1].t0 + 0.08 - enters[i].t0);
        enters[i].t0 = round(enters[i].t0 + shift);
        enters[i].t1 = round(enters[i].t1 + shift);
      }
    }
  }

  /* hold on the key pose: the last action ends at least KEY_HOLD before the end */
  const lastAction = Math.max(0, ...clips.filter((c) => c.verb !== "exit" && c.verb !== "wait" && !(c.verb === "do" && isLoop(c.params?.motion))).map((c) => c.t1));
  if (lastAction > duration - KEY_HOLD) {
    const need = round(lastAction + KEY_HOLD);
    if (need <= SCENE_MAX && !ctx.keepIds) duration = need;
    else errors.push(`timing: the last action ends at ${lastAction}s; leave at least ${KEY_HOLD}s of stillness before the end (${duration}s)`);
  }
  for (const c of clips) {
    if (c.t1 > duration + 1e-9) errors.push(`${c.id}: ends after the scene (${duration}s)`);
  }

  /* walks: one at a time per actor, and not faster than a brisk walk */
  const rigs = rigsFor(ctx.cast);
  const runX = new Map<string, number>();
  const byTime = [...clips].sort((a, b) => a.t0 - b.t0);
  for (const a of actors) {
    const first = byTime.find((c) => c.actor === a.id && c.verb === "enter");
    runX.set(a.id, a.x ?? (first ? (first.params?.from === "right" ? 2060 : -140) : 960));
  }
  const lastEnd = new Map<string, number>();
  for (const c of byTime) {
    if (c.verb === "set" && typeof c.params?.x === "number") runX.set(c.actor, c.params.x);
    if (!LOCOMOTION.has(c.verb)) continue;
    if ((lastEnd.get(c.actor) ?? -1) > c.t0 + 1e-6) errors.push(`${c.id}: ${c.actor} starts a walk before the previous one ends`);
    lastEnd.set(c.actor, c.t1);
    const propActor = kindOf(c.actor) !== "character";
    const from =
      c.verb === "enter" ? (propActor && c.params?.style !== "slide" ? (c.params?.x as number) : c.params?.from === "right" ? 2060 : -140) : runX.get(c.actor)!;
    const to =
      c.verb === "exit"
        ? propActor && c.params?.style !== "slide"
          ? -1000
          : (c.params?.to ?? (from < 960 ? "left" : "right")) === "left"
            ? -140
            : 2060
        : (c.params?.x as number);
    runX.set(c.actor, to);
    const actor = actorById.get(c.actor)!;
    if (kindOf(c.actor) !== "character") continue;
    const natural = walkSeconds(to - from, rigs[actor.rig] ?? probeRig(), actor.scale ?? 1);
    if (c.t1 - c.t0 < natural * 0.4 - 1e-6) {
      // Too fast: stretched to a brisk walk when the time is free, else an error.
      const t1 = round(c.t0 + natural * 0.5);
      const next = byTime.find((q) => q !== c && q.actor === c.actor && q.t0 >= c.t0 && LOCOMOTION.has(q.verb));
      if (t1 <= duration - KEY_HOLD && (!next || next.t0 >= t1)) {
        c.t1 = t1;
        lastEnd.set(c.actor, t1);
        continue;
      }
    }
    if (c.t1 - c.t0 < natural * 0.4 - 1e-6)
      errors.push(`${c.id}: ${c.actor} would cover ${Math.round(Math.abs(to - from))}px in ${round(c.t1 - c.t0)}s, too fast to walk; give it at least ${round(natural * 0.4, 10)}s`);
  }

  /* final spacing: characters on stage at the end stand apart */
  const onStage = actors
    .filter((a) => kindOf(a.id) === "character")
    .map((a) => ({ id: a.id, x: runX.get(a.id) ?? 960, row: a.row ?? "front" }))
    .filter((a) => a.x >= 0 && a.x <= 1920)
    .sort((a, b) => a.x - b.x);
  // Characters carrying the same thing together stand close on purpose.
  const carrying = new Map<string, string | null>();
  for (const c of byTime) {
    if (c.verb === "hold") carrying.set(c.actor, typeof c.params?.prop === "string" ? c.params.prop : null);
    if (c.verb === "give") carrying.set(c.actor, null);
  }
  const together = (a: string, b: string) => !!carrying.get(a) && carrying.get(a) === carrying.get(b);
  // Each row is spaced on its own: a back-row actor may stand in the gap between two in front.
  for (const row of ["front", "back"]) {
    const line = onStage.filter((a) => a.row === row);
    for (let i = 1; i < line.length; i++) {
      if (together(line[i].id, line[i - 1].id)) continue;
      if (line[i].x - line[i - 1].x < MIN_GAP)
        errors.push(`spacing: ${line[i - 1].id} (x ${line[i - 1].x}) and ${line[i].id} (x ${line[i].x}) end less than ${MIN_GAP}px apart`);
    }
  }

  /* everyone the line names is on stage */
  for (const m of ctx.base.mentions) {
    const item = castById.get(m.castId);
    if (item?.kind === "character" && !actors.some((a) => a.rig === m.castId)) errors.push(`actors: ${m.castId} is named in the line but has no actor`);
  }
  if (actors.length === 0) errors.push("actors: the scene needs at least one actor");

  /* camera: left empty unless given; the engine frames the shot */
  const camera: CameraKey[] = arr(o.camera).map((k) => {
    const r = obj(k);
    const key: CameraKey = {
      t: round(num(r.t, 0, 0, duration)),
      x: Math.round(num(r.x, 960, 0, 1920)),
      y: Math.round(num(r.y, 540, 0, 1080)),
      zoom: round(num(r.zoom, 1, 1, 1.4)),
    };
    if (typeof r.ease === "string") key.ease = r.ease as CameraKey["ease"];
    return key;
  });

  const doc: SceneDoc = {
    id: ctx.base.id,
    line: ctx.base.line,
    mentions: ctx.base.mentions,
    status: "ready",
    set: ctx.base.set,
    duration,
    actors,
    clips,
    camera,
  };
  /* where and when: the place comes from the breakdown (a note may move the scene to another place); time is per scene */
  const placeIds = new Set(ctxIn.cast.filter((c) => c.kind === "place").map((c) => c.id));
  const place = typeof o.place === "string" && placeIds.has(o.place) ? o.place : ctx.base.place;
  if (place) doc.place = place;
  // What happens on screen: written by code after staging (see ../describe); carried as it is.
  const description = typeof o.description === "string" ? o.description : ctx.base.description;
  if (description) doc.description = description;
  const time = TIMES_OF_DAY.find((t) => t === o.time) ?? (o.time === undefined ? ctx.base.time : undefined);
  if (time) doc.time = time;
  /* caption: the film is silent, so every scene carries its line, verbatim unless it is long */
  const cap = obj(o.caption);
  // Captions sit at the bottom (the engine keeps that band clear by framing); only a note may move one.
  doc.caption = { text: captionFor(ctx.base.line, typeof o.caption === "string" ? o.caption : str(cap.text)).text, position: ctx.keepIds && cap.position === "top" ? "top" : "bottom" };

  const parsed = sceneDocSchema.safeParse(doc);
  if (!parsed.success) errors.push(...issueLines(parsed.error));
  if (errors.length === 0) errors.push(...playable(doc, ctxIn.cast));
  return { value: doc, errors: dedupe(errors) };
}

const PLACEHOLDER_PROP: PropSpec = { svg: '<rect x="0" y="0" width="60" height="60" fill="#C9B79C"/>', width: 60, height: 60, grip: { x: 30, y: 30 } };

/** Composes the scene exactly as the interface will (undrawn cast on placeholders) and samples it. */
export function playable(doc: SceneDoc, cast: CastItem[]): string[] {
  const filled = cast.filter((c) => c.kind !== "place" || c.spec).map((c) => (c.spec ? c : c.kind === "character" ? { ...c, spec: PROBE_SPEC } : { ...c, spec: PLACEHOLDER_PROP })) as CastItem[];
  let composed: ReturnType<typeof composeScene>;
  try {
    composed = composeScene(doc, filled);
  } catch (err) {
    return [`engine: ${err instanceof Error ? err.message : "could not build the scene"}`];
  }
  const { scene, rigs } = composed;
  const missing = doc.actors.filter((a) => !scene.actors.some((b) => b.id === a.id));
  if (missing.length) return [`actors: ${missing.map((a) => a.id).join(", ")} cannot be staged`];
  const steps = Math.ceil(doc.duration / 0.25);
  try {
    for (let i = 0; i <= steps; i++) {
      const f = evaluateScene(scene, rigs, Math.min(doc.duration, i * 0.25));
      for (const a of f.actors) {
        if (![a.x, a.y, a.scale].every(Number.isFinite) || Object.values(a.pose?.rot ?? {}).some((r) => !Number.isFinite(r)))
          return [`${a.id}: the engine produced an invalid pose at ${round(f.t)}s`];
      }
    }
  } catch (err) {
    return [`engine: ${err instanceof Error ? err.message : "could not play the scene"}`];
  }
  return [];
}

/* --------------------------- Strict checks ------------------------- */

/** Paths where two JSON values differ (first few). */
export function diffPaths(a: unknown, b: unknown, at = "", out: string[] = []): string[] {
  if (out.length >= 5) return out;
  if (Object.is(a, b)) return out;
  if (typeof a === "number" && typeof b === "number" && Math.abs(a - b) < 1e-9) return out;
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      const av = (a as Obj)[k];
      const bv = (b as Obj)[k];
      if (av === undefined && bv === undefined) continue;
      diffPaths(av, bv, `${at}/${k}`, out);
    }
    return out;
  }
  out.push(at || "/");
  return out;
}

export function checkCharacterSpec(spec: unknown): string[] {
  const r = repairCharacterSpec(spec);
  return [...r.errors, ...diffPaths(spec, r.value).map((p) => `spec${p}: not in the house rules`)];
}

export function checkPropSpec(spec: unknown): string[] {
  const r = repairPropSpec(spec);
  return [...r.errors, ...diffPaths(spec, r.value).map((p) => `spec${p}: not in the house rules`)];
}

export function checkScene(doc: SceneDoc, cast: CastItem[]): string[] {
  const r = repairScene(doc, { base: doc, cast, keepIds: true });
  const errors = [...r.errors];
  for (const p of diffPaths({ ...doc, status: "ready" }, r.value)) errors.push(`scene${p}: out of range or not allowed`);
  if (!isPale(doc.set)) errors.push("set: colours must stay pale");
  return dedupe(errors);
}

function dedupe(list: string[]): string[] {
  return [...new Set(list)];
}
