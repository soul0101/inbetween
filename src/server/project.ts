/**
 * Applies note changes to a whole project, with inverses for undo. Pure (no server imports): the
 * interface uses it to apply every op a note sends (cast, scene and project targets) and to fill
 * Change.inverse; the notes department uses it to validate a project-scope answer.
 *
 * Project ops (target { kind: "project", id: "project" }), paths by id:
 *   add     /cast/-                  value: CastItem (optionally with `after`: the cast id it follows, null = first)
 *   remove  /cast/<castId>           value (optional): { into: "<castId>" } merges it into that item
 *   add     /scenes/-                value: SceneDoc (optionally with `after`: the scene id it follows, null = first; absent = last)
 *   remove  /scenes/<sceneId>
 *   replace /scenes/<sceneId>/line   value: string
 *   replace /scenes/<sceneId>/place  value: a place's cast id
 *   replace /script                  value: string
 * What follows from them is done here, so client and server agree: a new cast item is mentioned
 * wherever a line names it; a removed one loses its mentions (or they move to the item it merges
 * into) and a staged scene that used it is cleared; a changed line re-derives its mentions. Any
 * scene whose line or mentions change goes back to status "empty" and loses its description.
 */
import type { CastItem, PatchOp, SceneDoc } from "@/studio/contract";
import { applyOps, PatchError } from "./patch";
import { deriveMentions, locateMentions, mentionHints, namePhrases } from "./mentions";

export interface ProjectState {
  script: string;
  cast: CastItem[];
  scenes: SceneDoc[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const clone = <T>(v: T): T => structuredClone(v);
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Inverse ops (in undo order) that turn `after` back into `before`, one per changed top-level field. */
export function fieldInverse(target: PatchOp["target"], before: object, after: object): PatchOp[] {
  const b = before as Obj;
  const a = after as Obj;
  const out: PatchOp[] = [];
  for (const k of new Set([...Object.keys(b), ...Object.keys(a)])) {
    const hadB = k in b && b[k] !== undefined;
    const hadA = k in a && a[k] !== undefined;
    if (hadB && hadA && JSON.stringify(b[k]) === JSON.stringify(a[k])) continue;
    const path = `/${k.replace(/~/g, "~0").replace(/\//g, "~1")}`;
    if (hadB && hadA) out.push({ target, op: "replace", path, value: clone(b[k]) });
    else if (hadB) out.push({ target, op: "add", path, value: clone(b[k]) });
    else if (hadA) out.push({ target, op: "remove", path });
  }
  return out;
}

/** A scene whose line or mentions changed needs animating again. */
function unstage(scene: SceneDoc): SceneDoc {
  const out: SceneDoc = { ...scene, status: "empty" };
  delete out.description;
  delete out.error;
  return out;
}

function insertAfter<T extends { id: string }>(list: T[], item: T, after: unknown): T[] {
  if (after === undefined) return [...list, item];
  if (after === null) return [item, ...list];
  const i = list.findIndex((x) => x.id === after);
  if (i < 0) throw new PatchError(`"${String(after)}" to insert after does not exist.`);
  return [...list.slice(0, i + 1), item, ...list.slice(i + 1)];
}

function withoutAfter<T>(value: unknown): { item: T; after: unknown } {
  if (!isObj(value)) throw new PatchError("The added value must be an object.");
  const { after, ...rest } = value;
  return { item: clone(rest) as T, after };
}

const PROJECT = { kind: "project" as const, id: "project" };

/** Applies ops in order to a copy of the project. Throws PatchError on the first op that cannot apply. */
export function applyProjectOps(state: ProjectState, ops: PatchOp[]): { state: ProjectState; inverse: PatchOp[] } {
  let { script, cast, scenes } = { script: state.script, cast: [...state.cast], scenes: [...state.scenes] };
  const inverse: PatchOp[] = [];
  const undoFirst = (...ops: PatchOp[]) => inverse.unshift(...ops);
  const sceneTarget = (id: string) => ({ kind: "scene" as const, id });
  /** Replaces scenes with new versions and records their field inverses. */
  const updateScenes = (next: SceneDoc[]) => {
    const undo: PatchOp[] = [];
    for (const [i, s] of next.entries()) if (s !== scenes[i]) undo.push(...fieldInverse(sceneTarget(s.id), scenes[i], s));
    scenes = next;
    return undo;
  };

  for (const op of ops) {
    const one = { op: op.op, path: op.path, value: op.value };
    if (op.target.kind === "cast" || op.target.kind === "scene") {
      if (/^\/id(\/|$)/.test(op.path)) throw new PatchError("An id cannot be changed.");
      const list = (op.target.kind === "cast" ? cast : scenes) as { id: string }[];
      const i = list.findIndex((x) => x.id === op.target.id);
      if (i < 0) throw new PatchError(`${op.target.kind} "${op.target.id}" does not exist.`);
      const out = applyOps(list[i], [one]);
      const next = [...list];
      next[i] = out.doc;
      if (op.target.kind === "cast") cast = next as CastItem[];
      else scenes = next as SceneDoc[];
      undoFirst(...out.inverse.map((o) => ({ target: op.target, ...o })));
      continue;
    }
    if (op.target.kind !== "project") throw new PatchError(`Unknown target "${String((op.target as { kind: unknown }).kind)}".`);
    const [head, id, field, ...more] = op.path.split("/").slice(1);
    if (head === "script" && id === undefined) {
      if (op.op !== "replace" || typeof op.value !== "string") throw new PatchError('"/script" is replaced with a string.');
      undoFirst({ target: PROJECT, op: "replace", path: "/script", value: script });
      script = op.value;
      continue;
    }
    if (more.length) throw new PatchError(`Path "${op.path}" is not a project path.`);
    if (head === "cast" && id === "-" && field === undefined && op.op === "add") {
      const { item, after } = withoutAfter<CastItem>(op.value);
      if (typeof item.id !== "string" || !KEBAB.test(item.id)) throw new PatchError("A new cast item needs a kebab-case id.");
      if (cast.some((c) => c.id === item.id)) throw new PatchError(`Cast id "${item.id}" is already taken.`);
      cast = insertAfter(cast, item, after);
      // Wherever a line already names the new item, it is mentioned there.
      const undo =
        item.kind === "place"
          ? []
          : updateScenes(
              scenes.map((s) => {
                const known = new Set([item.id]);
                const found = locateMentions(s.line, namePhrases(item).map((phrase) => ({ castId: item.id, phrase })), known).filter((f) => s.mentions.every((m) => f.end <= m.start || f.start >= m.end));
                return found.length ? unstage({ ...s, mentions: [...s.mentions, found[0]].sort((a, b) => a.start - b.start) }) : s;
              }),
            );
      undoFirst(...undo, { target: PROJECT, op: "remove", path: `/cast/${item.id}` });
      continue;
    }
    if (head === "cast" && id && field === undefined && op.op === "remove") {
      const i = cast.findIndex((c) => c.id === id);
      if (i < 0) throw new PatchError(`Cast item "${id}" does not exist.`);
      const gone = cast[i];
      const into = isObj(op.value) && typeof op.value.into === "string" ? op.value.into : undefined;
      if (into !== undefined && (into === id || !cast.some((c) => c.id === into))) throw new PatchError(`Cast item "${into}" to merge into does not exist.`);
      cast = cast.filter((c) => c.id !== id);
      const undo = updateScenes(
        scenes.map((s) => {
          let next = s;
          if (s.place === id) {
            if (!into) throw new PatchError(`Scene "${s.id}" is set in "${id}": set it somewhere else first.`);
            next = { ...next, place: into };
          }
          if (s.mentions.some((m) => m.castId === id)) next = unstage({ ...next, mentions: into ? s.mentions.map((m) => (m.castId === id ? { ...m, castId: into } : m)) : s.mentions.filter((m) => m.castId !== id) });
          if (s.actors.some((a) => a.rig === id || a.prop === id)) next = unstage({ ...next, actors: [], clips: [], camera: [] });
          return next;
        }),
      );
      undoFirst({ target: PROJECT, op: "add", path: "/cast/-", value: { ...clone(gone), after: i === 0 ? null : cast[i - 1].id } }, ...undo);
      continue;
    }
    if (head === "scenes" && id === "-" && field === undefined && op.op === "add") {
      const { item, after } = withoutAfter<SceneDoc>(op.value);
      if (typeof item.id !== "string" || !item.id) throw new PatchError("A new scene needs an id.");
      if (scenes.some((s) => s.id === item.id)) throw new PatchError(`Scene id "${item.id}" is already taken.`);
      if (typeof item.line !== "string") throw new PatchError("A new scene needs a line.");
      const base: Omit<SceneDoc, "id" | "line" | "set"> = { mentions: [], actors: [], clips: [], camera: [], status: "empty", duration: 5 };
      scenes = insertAfter(scenes, Object.assign(base, item) as SceneDoc, after);
      undoFirst({ target: PROJECT, op: "remove", path: `/scenes/${item.id}` });
      continue;
    }
    const at = scenes.findIndex((s) => s.id === id);
    if (head === "scenes" && id && at < 0) throw new PatchError(`Scene "${id}" does not exist.`);
    if (head === "scenes" && field === undefined && op.op === "remove") {
      const gone = scenes[at];
      scenes = scenes.filter((s) => s.id !== id);
      undoFirst({ target: PROJECT, op: "add", path: "/scenes/-", value: { ...clone(gone), after: at === 0 ? null : scenes[at - 1].id } });
      continue;
    }
    if (head === "scenes" && field === "line" && op.op === "replace") {
      if (typeof op.value !== "string" || !op.value.trim()) throw new PatchError("A line is replaced with a non-empty string.");
      const s = scenes[at];
      const line = op.value.trim();
      const mentions = deriveMentions(line, cast, mentionHints(s.line, s.mentions));
      const undo = updateScenes(scenes.map((x) => (x === s ? unstage({ ...s, line, mentions }) : x)));
      undoFirst(...undo);
      continue;
    }
    if (head === "scenes" && field === "place" && (op.op === "replace" || op.op === "add")) {
      if (!cast.some((c) => c.id === op.value && c.kind === "place")) throw new PatchError(`"${String(op.value)}" is not a place in the cast.`);
      const s = scenes[at];
      undoFirst(...updateScenes(scenes.map((x) => (x === s ? { ...s, place: op.value as string } : x))));
      continue;
    }
    throw new PatchError(`"${op.op} ${op.path}" is not a project op.`);
  }
  return { state: { script, cast, scenes }, inverse };
}

/** The script kept in step with the scenes: their lines, one per line (or one after another when `like`, the script before, runs on). */
export const scriptOf = (scenes: Pick<SceneDoc, "line">[], like?: string) => scenes.map((s) => s.line.trim()).join(like !== undefined && like.trim() && !like.includes("\n") ? " " : "\n");
