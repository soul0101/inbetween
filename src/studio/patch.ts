/**
 * JSON Patch (RFC 6902 add/remove/replace) applied inside one cast item or one scene of a project.
 * Immutable: the input project is never modified; changed containers are copied along the path.
 */
import type { Change, PatchOp, Project } from "./contract";

export class PatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PatchError";
  }
}

type Json = unknown;
type Container = Record<string, Json> | Json[];

function parsePointer(path: string): string[] {
  if (path === "") return [];
  if (!path.startsWith("/")) throw new PatchError(`Bad path "${path}"`);
  return path
    .slice(1)
    .split("/")
    .map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
}

function escapeToken(token: string): string {
  return token.replace(/~/g, "~0").replace(/\//g, "~1");
}

function isContainer(v: Json): v is Container {
  return typeof v === "object" && v !== null;
}

function arrayIndex(token: string, length: number, allowEnd: boolean, path: string): number {
  if (allowEnd && token === "-") return length;
  if (!/^(0|[1-9][0-9]*)$/.test(token)) throw new PatchError(`Bad array index "${token}" in ${path}`);
  const i = Number(token);
  if (i > length || (!allowEnd && i === length)) throw new PatchError(`Index ${i} out of range in ${path}`);
  return i;
}

function clone<T>(v: T): T {
  return v === undefined ? v : (structuredClone(v) as T);
}

/** Applies one op to a document (copy-on-write). Returns the new document and the op's inverse path/value. */
function applyOne(doc: Json, op: PatchOp): { doc: Json; inverse: Omit<PatchOp, "target"> } {
  const tokens = parsePointer(op.path);
  if (tokens.length === 0) throw new PatchError("Cannot patch the whole target");
  const box: { inverse?: Omit<PatchOp, "target"> } = {};

  const step = (node: Json, depth: number, prefix: string[]): Json => {
    if (!isContainer(node)) throw new PatchError(`Path not found: ${op.path}`);
    const token = tokens[depth];
    const last = depth === tokens.length - 1;
    if (Array.isArray(node)) {
      const copy = node.slice();
      if (!last) {
        const i = arrayIndex(token, node.length, false, op.path);
        copy[i] = step(node[i], depth + 1, [...prefix, String(i)]);
        return copy;
      }
      const here = (i: number) => "/" + [...prefix, String(i)].map(escapeToken).join("/");
      if (op.op === "add") {
        const i = arrayIndex(token, node.length, true, op.path);
        copy.splice(i, 0, clone(op.value));
        box.inverse = { op: "remove", path: here(i) };
      } else if (op.op === "remove") {
        const i = arrayIndex(token, node.length, false, op.path);
        box.inverse = { op: "add", path: here(i), value: clone(node[i]) };
        copy.splice(i, 1);
      } else {
        const i = arrayIndex(token, node.length, false, op.path);
        box.inverse = { op: "replace", path: here(i), value: clone(node[i]) };
        copy[i] = clone(op.value);
      }
      return copy;
    }
    const obj = node as Record<string, Json>;
    const has = Object.prototype.hasOwnProperty.call(obj, token);
    if (!last) {
      if (!has) throw new PatchError(`Path not found: ${op.path}`);
      return { ...obj, [token]: step(obj[token], depth + 1, [...prefix, token]) };
    }
    const here = "/" + [...prefix, token].map(escapeToken).join("/");
    const copy = { ...obj };
    if (op.op === "remove") {
      if (!has) throw new PatchError(`Path not found: ${op.path}`);
      box.inverse = { op: "add", path: here, value: clone(obj[token]) };
      delete copy[token];
    } else if (op.op === "replace" && !has) {
      // Lenient: a replace of a missing key behaves like add, and undoes with remove.
      box.inverse = { op: "remove", path: here };
      copy[token] = clone(op.value);
    } else {
      box.inverse = has ? { op: "replace", path: here, value: clone(obj[token]) } : { op: "remove", path: here };
      copy[token] = clone(op.value);
    }
    return copy;
  };

  if ((op.op === "add" || op.op === "replace") && op.value === undefined) throw new PatchError(`Missing value for ${op.op} ${op.path}`);
  const next = step(doc, 0, []);
  if (!box.inverse) throw new PatchError(`Could not apply ${op.path}`);
  return { doc: next, inverse: box.inverse };
}

/** Applies ops inside their targets. Returns the new project and the inverse ops in undo order. Throws PatchError; input untouched. */
export function applyOps(project: Project, ops: PatchOp[]): { project: Project; inverse: PatchOp[] } {
  let cast = project.cast;
  let scenes = project.scenes;
  const inverse: PatchOp[] = [];
  for (const op of ops) {
    if (op.target.kind === "cast") {
      const i = cast.findIndex((c) => c.id === op.target.id);
      if (i < 0) throw new PatchError(`No cast member "${op.target.id}"`);
      const r = applyOne(cast[i], op);
      if (!isContainer(r.doc) || Array.isArray(r.doc)) throw new PatchError("Bad target");
      cast = cast.slice();
      cast[i] = r.doc as unknown as Project["cast"][number];
      inverse.push({ target: { ...op.target }, ...r.inverse });
    } else if (op.target.kind === "scene") {
      const i = scenes.findIndex((s) => s.id === op.target.id);
      if (i < 0) throw new PatchError(`No scene "${op.target.id}"`);
      const r = applyOne(scenes[i], op);
      scenes = scenes.slice();
      scenes[i] = r.doc as unknown as Project["scenes"][number];
      inverse.push({ target: { ...op.target }, ...r.inverse });
    } else {
      throw new PatchError("Unknown target kind");
    }
  }
  inverse.reverse();
  return { project: { ...project, cast, scenes }, inverse };
}

export function applyChange(project: Project, change: Change): { project: Project; change: Change } {
  const r = applyOps(project, change.ops);
  return { project: r.project, change: { ...change, inverse: r.inverse } };
}

export function undoChange(project: Project, change: Change): Project {
  if (!change.inverse) throw new PatchError("This change was never applied");
  return applyOps(project, change.inverse).project;
}

export function redoChange(project: Project, change: Change): { project: Project; change: Change } {
  return applyChange(project, change);
}
