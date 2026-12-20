/**
 * RFC 6902 add / remove / replace inside one document (a cast item or a scene),
 * with inverses so a change can be undone on its own.
 */

export type Op = { op: "add" | "remove" | "replace"; path: string; value?: unknown };

export class PatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PatchError";
  }
}

export function parsePointer(path: string): string[] {
  if (path === "") return [];
  if (!path.startsWith("/")) throw new PatchError(`Path "${path}" must start with "/".`);
  return path
    .slice(1)
    .split("/")
    .map((t) => t.replace(/~1/g, "/").replace(/~0/g, "~"));
}

const escapeToken = (t: string) => t.replace(/~/g, "~0").replace(/\//g, "~1");
export const toPointer = (tokens: string[]) => (tokens.length ? "/" + tokens.map(escapeToken).join("/") : "");

const clone = <T>(v: T): T => (v === undefined ? v : (structuredClone(v) as T));
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function arrayIndex(arr: unknown[], token: string, forAdd: boolean): number {
  if (forAdd && token === "-") return arr.length;
  if (!/^(0|[1-9]\d*)$/.test(token)) throw new PatchError(`"${token}" is not an array index.`);
  const i = Number(token);
  if (i > arr.length || (!forAdd && i === arr.length)) throw new PatchError(`Index ${i} is out of range.`);
  return i;
}

function parentOf(doc: unknown, tokens: string[], path: string): unknown {
  let cur = doc;
  for (const t of tokens.slice(0, -1)) {
    if (Array.isArray(cur)) cur = cur[arrayIndex(cur, t, false)];
    else if (isObj(cur) && t in cur) cur = cur[t];
    else throw new PatchError(`Path "${path}" does not exist.`);
  }
  if (!Array.isArray(cur) && !isObj(cur)) throw new PatchError(`Path "${path}" does not exist.`);
  return cur;
}

export function getAt(doc: unknown, path: string): unknown {
  let cur = doc;
  for (const t of parsePointer(path)) {
    if (Array.isArray(cur)) cur = cur[arrayIndex(cur, t, false)];
    else if (isObj(cur) && t in cur) cur = cur[t];
    else throw new PatchError(`Path "${path}" does not exist.`);
  }
  return cur;
}

export interface Applied<T> {
  doc: T;
  /** Inverse ops in the order they must be applied to undo. */
  inverse: Op[];
  /** Each op with "-" resolved to the index it landed on. */
  resolved: Op[];
}

/** Applies ops to a copy of `doc`. Throws PatchError on the first op that cannot apply. */
export function applyOps<T>(doc: T, ops: Op[]): Applied<T> {
  let root: unknown = clone(doc);
  const inverse: Op[] = [];
  const resolved: Op[] = [];
  for (const o of ops) {
    if ((o.op === "add" || o.op === "replace") && o.value === undefined) throw new PatchError(`"${o.op}" at "${o.path}" needs a value.`);
    const tokens = parsePointer(o.path);
    if (tokens.length === 0) {
      if (o.op === "remove") throw new PatchError("Cannot remove the whole document.");
      inverse.unshift({ op: "replace", path: "", value: clone(root) });
      root = clone(o.value);
      resolved.push({ ...o });
      continue;
    }
    const parent = parentOf(root, tokens, o.path);
    const last = tokens[tokens.length - 1];
    if (Array.isArray(parent)) {
      const i = arrayIndex(parent, last, o.op === "add");
      const at = toPointer([...tokens.slice(0, -1), String(i)]);
      if (o.op === "add") {
        parent.splice(i, 0, clone(o.value));
        inverse.unshift({ op: "remove", path: at });
      } else if (o.op === "remove") {
        inverse.unshift({ op: "add", path: at, value: clone(parent[i]) });
        parent.splice(i, 1);
      } else {
        inverse.unshift({ op: "replace", path: at, value: clone(parent[i]) });
        parent[i] = clone(o.value);
      }
      resolved.push({ ...o, path: at });
    } else {
      const obj = parent as Record<string, unknown>;
      const had = Object.prototype.hasOwnProperty.call(obj, last);
      if (o.op === "add") {
        inverse.unshift(had ? { op: "replace", path: o.path, value: clone(obj[last]) } : { op: "remove", path: o.path });
        obj[last] = clone(o.value);
      } else {
        if (!had) throw new PatchError(`Path "${o.path}" does not exist.`);
        if (o.op === "remove") {
          inverse.unshift({ op: "add", path: o.path, value: clone(obj[last]) });
          delete obj[last];
        } else {
          inverse.unshift({ op: "replace", path: o.path, value: clone(obj[last]) });
          obj[last] = clone(o.value);
        }
      }
      resolved.push({ ...o });
    }
  }
  return { doc: root as T, inverse, resolved };
}
