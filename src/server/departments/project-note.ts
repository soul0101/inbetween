/**
 * Notes on the whole film (scope "project"): the agent adds, removes, renames and merges cast items,
 * edits their features, description and count, and adds, removes, splits and re-places scenes.
 * Model ops are normalised here (ids, colours, features, new scenes built like the breakdown's),
 * applied with ../project to check them, and the script is kept in step with the scene lines.
 */
import { randomUUID } from "node:crypto";
import type { CastColor, CastItem, Change, NoteRequest, PatchOp, SceneDoc, TimeOfDay } from "@/studio/contract";
import { fallbackCastDescription } from "../describe";
import { judgeFeature } from "../features";
import { deriveMentions } from "../mentions";
import { inferTime } from "../places";
import { applyProjectOps, scriptOf, type ProjectState } from "../project";
import { PatchError } from "../patch";
import { CAST_COLORS, TIMES_OF_DAY } from "../schemas";
import { kebabCase, repairSet, uniqueId } from "../validate";
import { descriptionOf, MAX_PLACES, settleFeatures } from "./breakdown";
import { alreadyTrue, checkTurn, shortSummary, type NoteValue } from "./note";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export const MAX_CHARACTERS = 8;
export const MAX_PROPS = 10;
export const MAX_SCENES = 12;
const MAX_LINE = 200;
const PROJECT = { kind: "project" as const, id: "project" };

export interface ProjectContext {
  state: ProjectState;
  text: string;
}

/** The project as the request gives it: scenes carry only their line, place, time and description (and mentions when sent). */
export function projectContext(req: { cast: CastItem[]; script: string; scenes: NonNullable<NoteRequest["scenes"]>; text: string }): ProjectContext {
  const scenes: SceneDoc[] = req.scenes.map((s) => {
    const given = (s as { mentions?: SceneDoc["mentions"] }).mentions;
    return {
      id: s.id,
      line: s.line,
      ...(s.description ? { description: s.description } : {}),
      mentions: given ?? deriveMentions(s.line, req.cast),
      status: "ready",
      set: repairSet(undefined).value,
      ...(s.place ? { place: s.place } : {}),
      ...(s.time ? { time: s.time } : {}),
      duration: 5,
      actors: [],
      clips: [],
      camera: [],
    };
  });
  return { state: { script: req.script || scriptOf(scenes), cast: req.cast, scenes }, text: req.text };
}

/** "Remove the customers even if the street is empty": the director allows a scene with nobody in it. */
const allowsEmpty = (text: string) => /\b(empty|nobody|no one|anyway|even if)\b/i.test(text);

const CAST_FIELD = /^\/(name|features(\/(\d+|-))?|description|count)$/;

/** One model op made concrete (ids, colours, a whole new item or scene), or a problem for the retry. */
function normaliseOp(raw: unknown, state: ProjectState, where: string): { op?: PatchOp; error?: string; soft?: string[] } {
  const o = obj(raw);
  const path = str(o.path);
  const kind = str(obj(o.target).kind) || (/^\/(cast\/-|cast\/[^/]+$|scenes|script)/.test(path) ? "project" : "");
  const id = str(obj(o.target).id);
  const op = str(o.op);
  if (!["add", "remove", "replace"].includes(op)) return { error: `${where}: op must be add, remove or replace` };
  if (!path.startsWith("/")) return { error: `${where}: path must be a JSON pointer starting with /` };
  if (kind === "scene") return { error: `${where}: in a note on the whole film, change scenes through project paths ("/scenes/<id>/line", "/scenes/<id>/place"); their staging is changed in a scene's own notes` };
  if (kind === "cast") {
    const item = state.cast.find((c) => c.id === id);
    if (!item) return { error: `${where}: cast item "${id}" does not exist (cast: ${state.cast.map((c) => c.id).join(", ")})` };
    if (!CAST_FIELD.test(path)) return { error: `${where}: on a cast item you may change "/name", "/features", "/description" or "/count", not ${path}` };
    if (op === "remove" && path !== "/description" && !/^\/features\/\d+$/.test(path)) return { error: `${where}: ${path} cannot be removed` };
    const target = { kind: "cast" as const, id };
    if (op === "remove") return { op: { target, op: "remove", path } };
    if (path === "/name") {
      const name = str(o.value).slice(0, 40);
      return name ? { op: { target, op: "replace", path, value: name } } : { error: `${where}: a name cannot be empty` };
    }
    if (path === "/description") {
      const d = descriptionOf(o.value);
      return d ? { op: { target, op: item.description === undefined ? "add" : "replace", path, value: d } } : { error: `${where}: a description is one or two sentences` };
    }
    if (path === "/count") {
      const n = Math.round(Number(o.value));
      if (item.kind !== "character") return { error: `${where}: only a character has a count` };
      if (!Number.isFinite(n) || n < 1 || n > 5) return { error: `${where}: count is 1 to 5` };
      return { op: { target, op: item.count === undefined ? "add" : "replace", path, value: n } };
    }
    // Features: kept only when drawable (as in the breakdown).
    const list = path === "/features" ? arr(o.value).map((f) => str(f).toLowerCase().replace(/[.;]$/, "")).filter(Boolean) : [str(o.value).toLowerCase()];
    const soft: string[] = [];
    const kept = item.kind === "place" ? list : list.filter((f) => {
      const v = judgeFeature(f);
      if (!v.ok) soft.push(`${where}: feature "${f}" is ${v.why}; features are visible attributes (clothing, hair, accessory, something held, build)`);
      return v.ok;
    });
    if (!kept.length) return { error: soft[0] ?? `${where}: give the features as a list of short strings` };
    return { op: path === "/features" ? { target, op: "replace", path, value: kept.slice(0, 4) } : { target, op: op as "add" | "replace", path, value: kept[0] }, soft };
  }
  if (kind !== "project") return { error: `${where}: target kind must be "project" or "cast"` };
  const [head, ref, field] = path.split("/").slice(1);
  if (head === "script") return {}; // the studio writes the script from the lines
  if (head === "cast" && ref === "-" && op === "add") {
    const v = obj(o.value);
    const name = str(v.name).slice(0, 40);
    if (!name) return { error: `${where}: a new cast item needs a name` };
    const k = str(v.kind) === "prop" ? "prop" : str(v.kind) === "place" ? "place" : "character";
    const taken = new Set(state.cast.map((c) => c.id));
    const newId = uniqueId(kebabCase(str(v.id) || name) || "item", taken);
    const features = arr(v.features).map((f) => str(f).toLowerCase().replace(/[.;]$/, "")).filter(Boolean).slice(0, 4);
    const used = new Set(state.cast.map((c) => c.color));
    const color: CastColor = CAST_COLORS.find((c) => !used.has(c)) ?? CAST_COLORS[state.cast.length % CAST_COLORS.length];
    const base = { id: newId, name, features, color, status: "proposed" as const };
    const fresh: CastItem =
      k === "place"
        ? { ...base, color: null, kind: "place" }
        : k === "prop"
          ? { ...base, kind: "prop" }
          : { ...base, kind: "character", ...(Number(v.count) > 1 ? { count: Math.min(5, Math.round(Number(v.count))) } : {}) };
    // The breakdown's own feature filter and casting sheet, with the rest of the cast in view.
    const soft: string[] = [];
    const settled = settleFeatures([...state.cast, fresh], soft).find((c) => c.id === newId)!;
    const lines = state.scenes.map((s) => s.line);
    const description = descriptionOf(v.description) || fallbackCastDescription(settled, lines);
    // Undrawable features are filtered out, as in the breakdown; in a conversation they are not worth a second call.
    if (!settled.features.length) return { error: `${where}: give the new ${k} 2 or 3 short visual features (${soft.filter((x) => x.includes(newId)).join("; ")})` };
    return { op: { target: PROJECT, op: "add", path: "/cast/-", value: { ...settled, description } } };
  }
  if (head === "cast" && ref && ref !== "-" && field === undefined && op === "remove") {
    if (!state.cast.some((c) => c.id === ref)) return { error: `${where}: cast item "${ref}" does not exist` };
    const into = str(obj(o.value).into);
    if (into) {
      const a = state.cast.find((c) => c.id === into);
      const b = state.cast.find((c) => c.id === ref)!;
      if (!a) return { error: `${where}: "${into}" to merge into does not exist` };
      if ((a.kind === "place") !== (b.kind === "place")) return { error: `${where}: a place merges only into a place` };
      return { op: { target: PROJECT, op: "remove", path, value: { into } } };
    }
    return { op: { target: PROJECT, op: "remove", path } };
  }
  if (head === "scenes" && ref === "-" && op === "add") {
    const v = obj(o.value);
    const line = str(v.line).replace(/\s+/g, " ");
    if (!line) return { error: `${where}: a new scene needs a line` };
    if (line.length > MAX_LINE) return { error: `${where}: a line is one sentence (at most ${MAX_LINE} characters)` };
    const after = v.after === null ? null : str(v.after) || undefined;
    if (after && !state.scenes.some((s) => s.id === after)) return { error: `${where}: "after" must be a scene id (${state.scenes.map((s) => s.id).join(", ")}) or null` };
    const near = after ? state.scenes.find((s) => s.id === after) : after === null ? state.scenes[0] : state.scenes[state.scenes.length - 1];
    const placeId = str(v.place);
    const places = new Set(state.cast.filter((c) => c.kind === "place").map((c) => c.id));
    if (placeId && !places.has(placeId)) return { error: `${where}: place "${placeId}" is not a place in the cast (${[...places].join(", ")})` };
    const place = placeId || near?.place;
    const said = inferTime(line);
    const time = said && (TIMES_OF_DAY as readonly string[]).includes(str(v.time)) ? (str(v.time) as TimeOfDay) : said;
    const hints = arr(v.mentions).map((m) => ({ castId: str(obj(m).castId), phrase: str(obj(m).phrase) })).filter((h) => h.castId && h.phrase && state.cast.some((c) => c.id === h.castId));
    const n = Math.max(0, ...state.scenes.map((s) => Number(/^scene-(\d+)$/.exec(s.id)?.[1] ?? 0))) + 1;
    const scene: SceneDoc = {
      id: uniqueId(`scene-${n}`, new Set(state.scenes.map((s) => s.id))),
      line,
      mentions: deriveMentions(line, state.cast, hints),
      status: "empty",
      set: repairSet(undefined).value,
      duration: 5,
      actors: [],
      clips: [],
      camera: [],
      ...(place ? { place } : {}),
      ...(time ? { time } : {}),
    };
    return { op: { target: PROJECT, op: "add", path: "/scenes/-", value: { ...scene, ...(after !== undefined ? { after } : {}) } } };
  }
  if (head === "scenes" && ref && ref !== "-") {
    if (!state.scenes.some((s) => s.id === ref)) return { error: `${where}: scene "${ref}" does not exist (${state.scenes.map((s) => s.id).join(", ")})` };
    if (field === undefined && op === "remove") return { op: { target: PROJECT, op: "remove", path } };
    if (field === "line" && op !== "remove") {
      const line = str(o.value).replace(/\s+/g, " ");
      if (!line || line.length > MAX_LINE) return { error: `${where}: a line is one non-empty sentence (at most ${MAX_LINE} characters)` };
      return { op: { target: PROJECT, op: "replace", path, value: line } };
    }
    if (field === "place" && op !== "remove") {
      const p = str(o.value);
      if (!state.cast.some((c) => c.id === p && c.kind === "place")) return { error: `${where}: "${p}" is not a place in the cast` };
      return { op: { target: PROJECT, op: state.scenes.find((s) => s.id === ref)?.place === undefined ? "add" : "replace", path, value: p } };
    }
  }
  return { error: `${where}: "${op} ${path}" is not a project op (see the list of ops)` };
}

const counts = (cast: CastItem[]) => ({
  characters: cast.filter((c) => c.kind === "character").length,
  props: cast.filter((c) => c.kind === "prop" || c.kind === "import").length,
  places: cast.filter((c) => c.kind === "place").length,
});

/** Settles a project-scope answer: normalise each op, apply in order, keep the script in step, check the whole film. */
export function settleProject(raw: { summary: string; ops: PatchOp[] }[], ctx: ProjectContext): { changes: Change[]; errors: string[]; soft: string[]; noop?: boolean; state: ProjectState } {
  const errors: string[] = [];
  const soft: string[] = [];
  let state = ctx.state;
  const changes: Change[] = [];
  if (raw.length === 0) errors.push("changes: give at least one change, answer with a reply alone, or refuse in one line");
  raw.forEach((ch, ci) => {
    const summary = shortSummary(String(ch.summary ?? "")).replace(/\.$/, "");
    if (!summary) errors.push(`changes.${ci}: needs a summary`);
    const ops: PatchOp[] = [];
    let working = state;
    arr(ch.ops).forEach((o, oi) => {
      const where = `changes.${ci}.ops.${oi}`;
      const n = normaliseOp(o, working, where);
      soft.push(...(n.soft ?? []));
      if (n.error) return errors.push(n.error);
      if (!n.op) return;
      try {
        working = applyProjectOps(working, [n.op]).state;
        ops.push(n.op);
      } catch (err) {
        errors.push(`${where} (${n.op.op} ${n.op.path}): ${err instanceof PatchError ? err.message : "cannot apply"}`);
      }
    });
    if (scriptOf(working.scenes) !== scriptOf(state.scenes)) {
      const script = scriptOf(working.scenes, ctx.state.script);
      ops.push({ target: PROJECT, op: "replace", path: "/script", value: script });
      working = { ...working, script };
    }
    if (ops.length === 0 && !errors.length) errors.push(`changes.${ci}: has no valid ops`);
    changes.push({ id: `change-${randomUUID().slice(0, 8)}`, summary, ops });
    state = working;
  });
  if (errors.length) return { changes: [], errors, soft, state };
  if (JSON.stringify(state) === JSON.stringify(ctx.state)) return { changes: [], errors: [], soft, noop: true, state };

  /* the whole film, after */
  const before = counts(ctx.state.cast);
  const after = counts(state.cast);
  if (after.characters === 0) errors.push("cast: the film needs at least one character");
  if (after.characters > MAX_CHARACTERS && after.characters > before.characters) errors.push(`cast: at most ${MAX_CHARACTERS} characters (merge or remove one, or refuse)`);
  if (after.props > MAX_PROPS && after.props > before.props) errors.push(`cast: at most ${MAX_PROPS} props`);
  if (after.places > MAX_PLACES && after.places > before.places) errors.push(`cast: at most ${MAX_PLACES} places`);
  if (after.places === 0) errors.push("cast: the film needs at least one place");
  if (state.scenes.length === 0) errors.push("scenes: the film needs at least one scene");
  if (state.scenes.length > MAX_SCENES && state.scenes.length > ctx.state.scenes.length) errors.push(`scenes: at most ${MAX_SCENES} scenes`);
  const oldIds = new Set(ctx.state.cast.map((c) => c.id));
  for (const c of state.cast.filter((x) => !oldIds.has(x.id))) {
    if (c.kind === "place" && !state.scenes.some((s) => s.place === c.id)) errors.push(`cast ${c.id}: the new place has no scene set there; move a scene there ("/scenes/<id>/place") or add one`);
    if (c.kind !== "place" && !state.scenes.some((s) => s.mentions.some((m) => m.castId === c.id))) errors.push(`cast ${c.id}: no line names "${c.name}", so it would not be in the film; edit a line or add a scene that names it`);
  }
  const oldScene = new Map(ctx.state.scenes.map((s) => [s.id, s]));
  for (const s of state.scenes) {
    const was = oldScene.get(s.id);
    if (!s.place) errors.push(`scene ${s.id}: needs a place`);
    // Somebody or something on stage: a mention of a character, prop or import (a place does not count).
    const onStage = (sc: SceneDoc, cast: CastItem[]) => sc.mentions.some((m) => cast.some((c) => c.id === m.castId && c.kind !== "place"));
    if (!onStage(s, state.cast) && (!was || onStage(was, ctx.state.cast)) && !allowsEmpty(ctx.text)) errors.push(`scene ${s.id}: nobody would be in it ("${s.line}"); name someone in the line, remove the scene, or refuse`);
  }
  return { changes, errors, soft, state };
}

export function checkProjectNote(ctx: ProjectContext) {
  return checkTurn(ctx.text, (raw) => {
    const r = settleProject(raw, ctx);
    if (r.noop) {
      const message = alreadyTrue(raw.map((c) => c.summary)[0] ?? "");
      return { value: { kind: "refused", message, reply: message } satisfies NoteValue, errors: [] };
    }
    return { value: { kind: "changes", changes: r.changes, reply: "" } satisfies NoteValue, errors: r.errors, soft: r.soft };
  });
}
