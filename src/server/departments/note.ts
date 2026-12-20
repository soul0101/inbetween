import { randomUUID } from "node:crypto";
import type { CastItem, Change, NoteRequest, PatchOp, Receipt, SceneDoc, Scope } from "@/studio/contract";
import { applyOps, getAt, PatchError } from "../patch";
import { noteSystem, noteUser, projectSystem, projectUser } from "../prompts/note";
import { describeScene, sceneDescriptionProblems } from "../describe";
import { getProvider } from "../providers";
import { checkProjectNote, projectContext } from "./project-note";
import { issueLines, patchOpSchema } from "../schemas";
import { checkCharacterSpec, checkPropSpec, checkScene, diffPaths, repairCharacterSpec, repairPropSpec, repairScene } from "../validate";
import { checkPlaceSpec, costumeTops, dressPlace } from "../places";
import { noteKey } from "./keys";
import { roomNeeded } from "../pacing";
import { DepartmentError, runWork, type Deps } from "./run";

/** Every finished turn has a reply: what the agent did, or its answer when nothing changes. */
export type NoteValue = { kind: "changes"; changes: Change[]; reply: string } | { kind: "refused"; message: string; reply: string } | { kind: "answer"; reply: string };
export type NoteResult = NoteValue & { receipt: Receipt };
/** A cast item or a scene: the scopes whose documents a note patches directly. */
export type ItemScope = Exclude<Scope, { kind: "project" }>;
export type History = NonNullable<NoteRequest["history"]>;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

const CAST_PATHS = /^\/(spec(\/.*)?|features(\/.*)?|name)$/;
const SCENE_PATHS = /^\/(duration|actors|clips|caption|set|camera|time|place)(\/.*)?$/;

export interface NoteContext {
  scope: ItemScope;
  cast: CastItem[];
  scene?: SceneDoc;
  /** The note's words (an "add" note is never already true). */
  text?: string;
  /** The scene's new on-screen description, from the note's own answer. */
  sceneDescription?: string;
  /** Replay: recordings predate descriptions, so a staged scene keeps the description it has. */
  keepDescription?: boolean;
}

/** The note asks for something more: "add a shelf", "another plant", "put a lamp by the door". */
export function asksToAdd(text: string | undefined): boolean {
  return /^\s*(please\s+)?(add|put|place|hang|stick|bring in|another|one more)\b|\b(add|adds|adding|another|one more)\b/i.test(String(text ?? ""));
}
const ADD_RETRY = "the note asks to ADD something: add one more where there is room, even if one like it is already there; refuse only when there is no room, and say so";

/** Planes of a place: a note focused on one of them, or on a piece, patches the place. */
const PLACE_PLANES = new Set(["sky", "far", "mid", "wall", "floor", "front"]);

/** What a focused note may touch: which documents, and which paths in each. */
export interface FocusRule {
  /** The document the note is first about. */
  primary: "place" | "scene" | "cast";
  /** Paths allowed per document kind ("place" = the scene's place item); a kind left out may not be patched. */
  paths: { place?: RegExp; scene?: RegExp; cast?: RegExp };
  /** One line for the prompt. */
  hint: string;
}

/** The focus rule for this note, or undefined when the note has no focus (or one the studio does not route). */
export function focusRule(scope: ItemScope, place: CastItem | undefined): FocusRule | undefined {
  const f = scope.focus;
  if (!f) return undefined;
  const plane = f.plane.toLowerCase();
  const isPlace = place?.kind === "place";
  if (plane === "light")
    return {
      primary: scope.kind === "scene" ? "scene" : "place",
      paths: { scene: /^\/time$/, place: /^\/spec\/time$/ },
      hint: `The note is about the light: set ${scope.kind === "scene" ? 'this scene\'s "/time"' : 'the place\'s "/spec/time"'} (morning, day, golden, dusk, night) and change nothing else.`,
    };
  if (plane === "captions")
    return { primary: "scene", paths: { scene: /^\/caption\/position$/ }, hint: `The note is about the caption: you may only move it ("/caption/position", "top" or "bottom"). Its words are the script's and do not change.` };
  if (isPlace && (PLACE_PLANES.has(plane) || (f.piece && plane !== "cast"))) {
    const extra = plane === "wall" ? "|wall(\/.*)?" : plane === "floor" ? "|ground(\/.*)?" : plane === "sky" || plane === "far" ? "|view|time" : "";
    const piece = f.piece ? (place.spec as { pieces?: { id: string }[] } | undefined)?.pieces?.find((p) => p.id === f.piece) : undefined;
    return {
      primary: "place",
      paths: { place: new RegExp(`^\/spec\/(pieces(\/.*)?${extra})$`) },
      hint: piece
        ? `The note is about the piece "${f.piece}" (${f.label}) on the ${plane} plane of the place "${place.id}": patch that piece in "/spec/pieces" (its scale, x, y, colour, accent or label), or remove it; "bigger" raises its scale.`
        : `The note is about the ${plane} plane (${f.label}) of the place "${place.id}": patch "/spec/pieces"${extra ? ` or ${plane === "wall" ? '"/spec/wall"' : plane === "floor" ? '"/spec/ground"' : '"/spec/view"'}` : ""}; a piece you add goes on the ${plane} plane.`,
    };
  }
  return undefined;
}

/** The scene's place item, or the place a character-scope note is about. */
function placeOf(ctx: NoteContext): CastItem | undefined {
  const id = ctx.scope.kind === "character" ? ctx.scope.castId : ctx.scene?.place;
  const c = id ? ctx.cast.find((x) => x.id === id) : undefined;
  return c?.kind === "place" ? c : undefined;
}

/** The documents a note in this scope may patch. */
export function noteTargets(ctx: NoteContext): { kind: "cast" | "scene"; id: string }[] {
  if (ctx.scope.kind === "character") return [{ kind: "cast", id: ctx.scope.castId }];
  const out: { kind: "cast" | "scene"; id: string }[] = [{ kind: "scene", id: ctx.scope.sceneId }];
  const rule = focusRule(ctx.scope, placeOf(ctx));
  const place = placeOf(ctx);
  if (rule) {
    if (rule.paths.place && place) {
      const p = { kind: "cast" as const, id: place.id };
      return rule.primary === "place" ? [p, ...(rule.paths.scene ? out : [])] : [...(rule.paths.scene ? out : []), p];
    }
    return rule.paths.scene ? out : [];
  }
  const rigs = new Set(ctx.scene?.actors.map((a) => a.rig) ?? []);
  if (ctx.scope.castId) rigs.add(ctx.scope.castId);
  // Focus on one actor on the cast plane: that actor's rig is the cast item in question.
  const onCast = ctx.scope.focus?.plane === "cast" && ctx.scope.focus.piece ? ctx.scene?.actors.find((a) => a.id === ctx.scope.focus?.piece) : undefined;
  if (onCast) rigs.add(onCast.rig);
  // The scene's place is patchable too (a change there shows in every scene set there).
  if (ctx.scene?.place) rigs.add(ctx.scene.place);
  for (const c of ctx.cast) if (rigs.has(c.id)) out.push({ kind: "cast", id: c.id });
  return out;
}

const keyOf = (t: { kind: string; id: string }) => `${t.kind}:${t.id}`;

/** "She wears a red scarf" -> "She already wears a red scarf." */
export function alreadyTrue(summary: string): string {
  const s = shortSummary(summary);
  if (!s) return "That is already so.";
  const w = s.split(" ");
  const at = /^the$/i.test(w[0]) ? 2 : 1;
  const verb = w[at] ?? "";
  if (/^(is|are|has|have)$/i.test(verb) || (/[a-z]s$/.test(verb) && !/ss$/.test(verb))) return `${[...w.slice(0, at), "already", ...w.slice(at)].join(" ")}.`;
  return `Already so: ${s.charAt(0).toLowerCase()}${s.slice(1)}.`;
}

/** One short sentence: the first sentence, cut at a word boundary to 90 characters. */
export function shortSummary(text: string): string {
  const one = text.trim().replace(/\s+/g, " ").split(/(?<=[.!?;])\s/)[0].replace(/[.;]$/, "");
  if (one.length <= 70) return one;
  // Keep the main clause: cut before ", and", ", so", " while" and the like.
  const clause = one.replace(/(,| while| so that| which| and (her|his|their|its|the)\b).*$/, "");
  if (clause.length >= 12 && clause.length <= 90) return clause;
  return one.slice(0, 90).replace(/[\s,;:–—-]+\S*$/, "");
}

/**
 * Applies the changes in order to copies, repairs what is safe (values are re-read into the ops),
 * then re-applies and checks strictly. Returns the final changes and any problems.
 */
export function settleChanges(raw: { summary: string; ops: PatchOp[] }[], ctx: NoteContext): { changes: Change[]; errors: string[]; docs: Map<string, unknown>; noop?: boolean } {
  const errors: string[] = [];
  const place = placeOf(ctx);
  const rule = focusRule(ctx.scope, place);
  const allowed = new Set(noteTargets(ctx).map(keyOf));
  const primary = noteTargets(ctx)[0];
  const originals = new Map<string, unknown>();
  for (const c of ctx.cast) originals.set(keyOf({ kind: "cast", id: c.id }), c);
  if (ctx.scene) originals.set(keyOf({ kind: "scene", id: ctx.scene.id }), ctx.scene);

  const applyAll = (changes: { ops: PatchOp[] }[]) => {
    const docs = new Map<string, unknown>();
    const resolved: PatchOp[][] = [];
    const problems: string[] = [];
    changes.forEach((ch, ci) => {
      const res: PatchOp[] = [];
      ch.ops.forEach((op, oi) => {
        const key = keyOf(op.target);
        try {
          const cur = docs.has(key) ? docs.get(key) : originals.get(key);
          const out = applyOps(cur, [{ op: op.op, path: op.path, value: op.value }]);
          docs.set(key, out.doc);
          res.push({ ...op, path: out.resolved[0].path });
        } catch (err) {
          problems.push(`changes.${ci}.ops.${oi} (${op.op} ${op.path}): ${err instanceof PatchError ? err.message : "cannot apply"}`);
          res.push(op);
        }
      });
      resolved.push(res);
    });
    return { docs, resolved, problems };
  };

  /* shape and scope */
  const shaped = raw.map((ch, ci) => {
    const ops: PatchOp[] = [];
    arr(ch.ops).forEach((o, oi) => {
      // An op without a target patches the note's own document.
      const withTarget = obj(o).target === undefined ? { ...obj(o), target: primary } : o;
      const p = patchOpSchema.safeParse(withTarget);
      if (!p.success) return errors.push(...issueLines(p.error, `changes.${ci}.ops.${oi}.`));
      const key = keyOf(p.data.target);
      if (!allowed.has(key) || !originals.has(key)) return errors.push(`changes.${ci}.ops.${oi}: target ${key} is outside this note's scope (allowed: ${[...allowed].join(", ")})`);
      const focusPath = rule && (p.data.target.kind === "scene" ? rule.paths.scene : p.data.target.id === place?.id ? rule.paths.place : rule.paths.cast);
      const okPath = rule ? (focusPath ?? /^$/) : p.data.target.kind === "cast" ? CAST_PATHS : SCENE_PATHS;
      if (!okPath.test(p.data.path)) return errors.push(`changes.${ci}.ops.${oi}: path ${p.data.path} may not be changed${rule ? ` with this focus (${rule.hint})` : ""}`);
      if (p.data.op !== "remove" && p.data.value === undefined) return errors.push(`changes.${ci}.ops.${oi}: ${p.data.op} needs a value`);
      ops.push(p.data.op === "remove" ? { target: p.data.target, op: "remove", path: p.data.path } : p.data);
    });
    const summary = shortSummary(String(ch.summary ?? ""));
    if (!summary) errors.push(`changes.${ci}: needs a summary`);
    if (ops.length === 0) errors.push(`changes.${ci}: has no valid ops`);
    return { summary: summary.replace(/\.$/, ""), ops };
  });
  if (shaped.length === 0) errors.push("changes: give at least one change, or refuse in one line");
  if (errors.length) return { changes: [], errors, docs: new Map() };

  /* apply, repair, re-read values */
  let first = applyAll(shaped);
  if (first.problems.length) return { changes: [], errors: first.problems, docs: new Map() };
  // Scenes are paced tight (see pacing.ts): a note that moves an action later lengthens its scene
  // to keep the final stillness, unless the note sets the duration itself.
  let grew = false;
  for (const [key, doc] of first.docs) {
    if (!key.startsWith("scene:")) continue;
    const need = roomNeeded(doc as SceneDoc);
    const touching = shaped.filter((ch) => ch.ops.some((op) => keyOf(op.target) === key));
    if (need === undefined || !touching.length || touching.some((ch) => ch.ops.some((op) => keyOf(op.target) === key && op.path === "/duration"))) continue;
    const ch = touching[touching.length - 1];
    ch.ops.push({ target: ch.ops.find((op) => keyOf(op.target) === key)!.target, op: "replace", path: "/duration", value: need });
    grew = true;
  }
  if (grew) first = applyAll(shaped);
  const repaired = new Map<string, unknown>();
  const noteWalls = new Set<string>();
  const castAfter = () =>
    ctx.cast.map((c) => {
      const k = keyOf({ kind: "cast", id: c.id });
      return (repaired.get(k) ?? first.docs.get(k) ?? c) as CastItem;
    });
  for (const [key, doc] of first.docs) {
    if (!key.startsWith("cast:")) continue;
    const item = doc as CastItem;
    if (!item.spec) {
      errors.push(`${key}: has not been drawn yet, so its drawing cannot be changed`);
      continue;
    }
    if (item.kind === "place") {
      // A wall colour the note asks for wins over the costume contrast rule.
      const wallOf = (v: unknown) => String(obj(obj(obj(v).spec).wall).color ?? "").toLowerCase();
      const noteWall = wallOf(item) !== wallOf(originals.get(key));
      if (noteWall) noteWalls.add(key);
      const r = dressPlace(item.spec, { tops: costumeTops(ctx.cast), keepWallHue: noteWall, needsSurface: ctx.cast.some((c) => c.kind === "prop" || c.kind === "import") });
      errors.push(...r.errors.map((e) => `${key} spec.${e}`));
      // A piece the note adds must survive the dressing; otherwise say why so the retry can make room.
      const before = new Set(((originals.get(key) as CastItem).spec as { pieces?: { id: string }[] } | undefined)?.pieces?.map((p) => p.id) ?? []);
      const kept = new Set(r.spec.pieces.map((p) => p.id));
      for (const p of arr(obj(item.spec).pieces).map(obj)) {
        const id = String(p.id ?? p.kind ?? "");
        if (id && !before.has(id) && !kept.has(id)) errors.push(`${key} spec.pieces: the new ${String(p.kind ?? "piece")} "${id}" has no free place on the ${String(p.plane ?? "")} plane: move it, make it smaller, or remove or move another piece there`);
      }
      repaired.set(key, { ...item, spec: r.spec, features: arr(item.features).map(String) });
      continue;
    }
    const r = item.kind === "character" ? repairCharacterSpec(item.spec) : repairPropSpec(item.spec);
    errors.push(...r.errors.map((e) => `${key} spec.${e}`));
    repaired.set(key, { ...item, spec: r.value, features: arr(item.features).map(String) });
  }
  for (const [key, doc] of first.docs) {
    if (!key.startsWith("scene:")) continue;
    const r = repairScene(doc, { base: doc as SceneDoc, cast: castAfter(), keepIds: true });
    errors.push(...r.errors.map((e) => `${key} ${e}`));
    repaired.set(key, { ...r.value, status: (doc as SceneDoc).status });
  }
  if (errors.length) return { changes: [], errors, docs: new Map() };
  // A place is re-dressed as a whole (its pieces move and re-sort), so any op on its pieces
  // becomes one replace of the whole list with the dressed pieces.
  const isPlaceKey = (k: string) => k.startsWith("cast:") && (repaired.get(k) as CastItem | undefined)?.kind === "place";
  const settled = shaped.map((ch, ci) => {
    const ops: PatchOp[] = [];
    const piecesDone = new Set<string>();
    ch.ops.forEach((op, oi) => {
      const key = keyOf(op.target);
      if (isPlaceKey(key) && /^\/spec\/pieces(\/|$)/.test(op.path)) {
        if (piecesDone.has(key)) return;
        piecesDone.add(key);
        ops.push({ target: op.target, op: "replace", path: "/spec/pieces", value: getAt(repaired.get(key), "/spec/pieces") });
        return;
      }
      if (op.op === "remove") return ops.push(op);
      try {
        ops.push({ ...op, value: getAt(repaired.get(key), first.resolved[ci][oi].path) });
      } catch {
        ops.push(op);
      }
    });
    return { summary: ch.summary, ops };
  });

  /* re-apply and check strictly */
  const second = applyAll(settled);
  if (second.problems.length) return { changes: [], errors: second.problems, docs: new Map() };
  const finalCast = ctx.cast.map((c) => (second.docs.get(keyOf({ kind: "cast", id: c.id })) ?? c) as CastItem);
  const noop = [...second.docs].every(([key, doc]) => diffPaths(originals.get(key), doc).length === 0);
  if (noop) return { changes: [], errors: [], docs: second.docs, noop: true };
  for (const [key, doc] of second.docs) {
    const before = originals.get(key);
    if (diffPaths(before, doc).length === 0) continue; // this document is already as the note asks
    if (key.startsWith("cast:")) {
      const item = doc as CastItem;
      const problems = item.kind === "character" ? checkCharacterSpec(item.spec) : item.kind === "place" ? checkPlaceSpec(item.spec, noteWalls.has(key) ? [] : costumeTops(finalCast)) : checkPropSpec(item.spec);
      errors.push(...problems.map((e) => `${key} ${e}`));
    } else errors.push(...checkScene(doc as SceneDoc, finalCast).map((e) => `${key} ${e}`));
  }
  // A scene whose staging changed gets its one-sentence description rewritten, in the last change that touches it.
  for (const [key, doc] of second.docs) {
    if (!key.startsWith("scene:")) continue;
    const before = originals.get(key) as SceneDoc;
    const after = doc as SceneDoc;
    if (!(["actors", "clips"] as const).some((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))) continue;
    if (ctx.keepDescription && before.description) continue;
    const given = ctx.sceneDescription?.trim().replace(/\s+/g, " ") ?? "";
    const description = given && !sceneDescriptionProblems(given).length ? given : describeScene(after, finalCast);
    if (description === before.description) continue;
    const last = [...settled].reverse().find((ch) => ch.ops.some((o) => keyOf(o.target) === key));
    last?.ops.push({ target: { kind: "scene", id: after.id }, op: before.description === undefined ? "add" : "replace", path: "/description", value: description });
  }
  const changes: Change[] = settled.map((ch) => ({ id: `change-${randomUUID().slice(0, 8)}`, summary: ch.summary, ops: ch.ops }));
  return { changes, errors, docs: second.docs };
}

/** A question to answer rather than a change to make: "why is she on the left?", "what can I change here?". */
export function isQuestion(text: string | undefined): boolean {
  const t = String(text ?? "").trim().toLowerCase();
  if (/^(please\b|(can|could|would|will) you\b)/.test(t)) return false;
  return /\?\s*$/.test(t) || /^(why|what|who|whom|whose|which|where|when|how|is|are|was|were|does|do|did)\b/.test(t);
}
/** A wh-question that asks for nothing: it gets an answer and no changes. */
const pureQuestion = (text: string | undefined) => isQuestion(text) && /^(why|what|who|whom|whose|which|where|when|how|is|are|does|do|did)\b/i.test(String(text ?? "").trim()) && !/\b(make|add|change|move|give|remove|put|set)\b.*\b(instead|please)\b/i.test(String(text ?? ""));

/** The agent's reply: one or two plain sentences, at most 300 characters. */
export function replyOf(v: unknown): string {
  const t = (typeof v === "string" ? v : "").trim().replace(/\s+/g, " ");
  if (!t) return "";
  const two = t.split(/(?<=[.!?])\s+/).slice(0, 2).join(" ");
  return two.length <= 300 ? two : `${two.slice(0, 299).replace(/\s+\S*$/, "")}.`;
}
/** What the agent says when the model gave no reply (recorded answers have none): built from the summaries. */
export function replyForChanges(changes: Pick<Change, "summary">[]): string {
  const said = changes.map((c) => c.summary.replace(/\.$/, "")).filter(Boolean);
  if (!said.length) return "Done.";
  const first = `${said[0].charAt(0).toLowerCase()}${said[0].slice(1)}`;
  return said.length === 1 ? `Done: ${first}.` : `Done: ${first}, and ${said.slice(1).map((x) => `${x.charAt(0).toLowerCase()}${x.slice(1)}`).join(", and ")}.`;
}

export const ANSWER_ONLY = "the note is a question: answer it in \"reply\" and change nothing (no \"changes\")";
export const CHANGE_WANTED = "the note asks for a change: make it with \"changes\" and sum it up in \"reply\", or refuse in one line with \"refused\" if it cannot be done";

/** Shared by every scope: a reply alone answers a question; a refusal stands; changes are checked by `settle`. */
export function checkTurn(text: string | undefined, settle: (raw: { summary: string; ops: PatchOp[] }[], answer: Obj) => { value: NoteValue; errors: string[]; soft?: string[] }) {
  return (json: unknown): { value: NoteValue; errors: string[]; soft: string[] } => {
    const o = obj(json);
    const rawChanges = arr(o.changes);
    const refused = typeof o.refused === "string" ? o.refused.trim() : "";
    const reply = replyOf(o.reply);
    if (rawChanges.length === 0 && refused) {
      const line = refused.split("\n")[0].slice(0, 160);
      const value: NoteValue = { kind: "refused", message: line, reply: reply || line };
      // "add a shelf" is never already done: only a lack of room refuses it.
      if (asksToAdd(text) && /\balready\b/i.test(line) && !/\b(no|not enough) (room|space)\b/i.test(line)) return { value, errors: [ADD_RETRY], soft: [] };
      return { value, errors: [], soft: [] };
    }
    if (rawChanges.length === 0 && reply) {
      // A reply alone answers a question; for a request it is worth one retry, then it stands.
      return { value: { kind: "answer", reply }, errors: [], soft: isQuestion(text) ? [] : [CHANGE_WANTED] };
    }
    const settled = settle(rawChanges.map((c) => ({ summary: String(obj(c).summary ?? ""), ops: arr(obj(c).ops) as PatchOp[] })), o);
    const soft = [...(settled.soft ?? []), ...(pureQuestion(text) && settled.value.kind === "changes" && settled.value.changes.length ? [ANSWER_ONLY] : [])];
    if (settled.value.kind === "changes" && !reply) return { ...settled, value: { ...settled.value, reply: replyForChanges(settled.value.changes) }, soft };
    if (settled.value.kind === "changes") return { ...settled, value: { ...settled.value, reply }, soft };
    return { ...settled, soft };
  };
}

export function checkNote(ctx: NoteContext) {
  return checkTurn(ctx.text, (raw, answer) => {
    const settled = settleChanges(raw, { ...ctx, sceneDescription: typeof answer.description === "string" ? answer.description : undefined });
    // A note that is already true is not an error: say so.
    if (settled.noop && asksToAdd(ctx.text)) return { value: { kind: "changes", changes: [], reply: "" }, errors: [ADD_RETRY] };
    if (settled.noop) {
      const message = alreadyTrue(raw.map((c) => c.summary)[0] ?? "");
      return { value: { kind: "refused", message, reply: message }, errors: [] };
    }
    return { value: { kind: "changes", changes: settled.changes, reply: "" }, errors: settled.errors };
  });
}

export interface NoteMore {
  script?: string;
  scenes?: NoteRequest["scenes"];
  history?: History;
}

export async function note(scope: Scope, text: string, cast: CastItem[], scene: SceneDoc | undefined, deps: Deps = {}, more: NoteMore = {}): Promise<NoteResult> {
  const history = (more.history ?? []).slice(-6);
  if (scope.kind === "project") {
    if (!more.scenes?.length) throw new DepartmentError("A project note needs the scenes.", false);
    const pctx = projectContext({ cast, script: more.script ?? "", scenes: more.scenes, text });
    const { value, receipt } = await runWork(
      {
        department: "notes",
        target: "project",
        system: projectSystem(),
        user: projectUser(text, pctx.state, history),
        check: checkProjectNote(pctx),
        temperature: 0.2,
        replayKey: noteKey(scope, text, { script: more.script, history }),
      },
      deps,
    );
    return { ...value, receipt };
  }
  const provider = deps.provider ?? getProvider();
  const ctx: NoteContext = { scope, cast, scene, text, keepDescription: provider.name === "replay" };
  const targets = noteTargets(ctx);
  if (targets.length === 0) throw new DepartmentError("That part of the scene has nothing a note can change.", false);
  const docs = targets.map((t) => ({
    ...t,
    doc: t.kind === "scene" ? scene : cast.find((c) => c.id === t.id),
  }));
  if (docs.some((d) => d.doc === undefined)) throw new DepartmentError("The note is about something that is not in the project.", false);
  const inScope = new Set(targets.map((t) => t.id));
  const rule = focusRule(scope, placeOf(ctx));
  const { value, receipt } = await runWork(
    {
      department: "notes",
      target: scope.kind === "character" ? scope.castId : scope.sceneId,
      system: noteSystem(scope, scope.kind === "character" ? cast.find((c) => c.id === scope.castId)?.kind : rule?.primary === "place" ? "place" : undefined),
      user: noteUser(scope, text, docs, cast.filter((c) => !inScope.has(c.id)), rule?.hint, history),
      check: checkNote(ctx),
      temperature: 0.2,
      replayKey: noteKey(scope, text, { history }),
    },
    { ...deps, provider },
  );
  return { ...value, receipt };
}
