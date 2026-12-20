/**
 * Replay keys: only the fields that give a request its meaning, normalised, so a request
 * the interface builds (with statuses, specs and positions that differ) finds the recording.
 */
import type { CastItem, Scope } from "@/studio/contract";

export const normText = (s: string) => s.replace(/\s+/g, " ").trim();
const normNote = (s: string) => normText(s).toLowerCase().replace(/[.!?]+$/, "");

type CastRef = Pick<CastItem, "id" | "name" | "kind" | "features"> & { count?: number };

export const castKey = (c: CastRef) => ({
  id: c.id,
  name: normText(c.name),
  kind: c.kind,
  features: c.features.map(normText),
  count: c.kind === "character" ? (c.count ?? 1) : undefined,
});

export const scriptKey = (script: string) => normText(script);

export const scopeKey = (scope: Scope) =>
  scope.kind === "character" ? { kind: "character", castId: scope.castId } : scope.kind === "scene" ? { kind: "scene", sceneId: scope.sceneId } : { kind: "project" };

export const breakdownKey = (script: string) => ({ script: scriptKey(script) });
export const drawKey = (item: CastRef, script: string) => ({ item: castKey(item), script: scriptKey(script) });
/** The scene and the cast its line names: a change elsewhere in the cast does not invalidate it. */
export const animateKey = (scene: { id: string; line: string; mentions: { castId: string }[] }, cast: CastRef[], script: string) => {
  const named = new Set(scene.mentions.map((m) => m.castId));
  return {
    scene: { id: scene.id, line: normText(scene.line) },
    cast: cast.filter((c) => named.has(c.id)).map(castKey),
    script: scriptKey(script),
  };
};
/**
 * A focus, the earlier turns and the script (project notes) join the key only when present, so notes
 * recorded without them keep their keys.
 */
export const noteKey = (scope: Scope, text: string, more: { script?: string; history?: { role: string; text: string }[] } = {}) => ({
  scope: scopeKey(scope),
  text: normNote(text),
  ...(scope.kind !== "project" && scope.focus ? { focus: { plane: scope.focus.plane, piece: scope.focus.piece ?? null } } : {}),
  ...(scope.kind === "project" && more.script ? { script: scriptKey(more.script) } : {}),
  ...(more.history?.length ? { history: more.history.map((h) => ({ role: h.role, text: normNote(h.text) })) } : {}),
});
