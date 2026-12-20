/**
 * The planes of a composed scene as the layers list shows them, front to back, with names a
 * person would use (the far plane under its own name, e.g. "City"; actors by their cast names).
 */
import { planeOf, scenePlanes } from "@/engine/planes";
import type { Scene } from "@/engine/types";
import type { Focus } from "@/studio/contract";

export interface LayerPiece {
  id: string;
  label: string;
  /** An actor (cast or foreground row), not a set piece. */
  actor?: boolean;
}
export interface LayerRow {
  id: string;
  label: string;
  pieces: LayerPiece[];
}

const NAMES: Record<string, string> = { front: "Foreground" };
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function layerRows(scene: Scene, names: Record<string, string> = {}): LayerRow[] {
  const actors = new Set(scene.actors.map((a) => a.id));
  return scenePlanes(scene).map((p) => {
    const own = scene.layers.find((l) => planeOf(l) === p.id && l.label)?.label;
    const label = p.id === "far" || p.id === "mid" ? (own ?? p.label) : (NAMES[p.id] ?? p.label);
    return {
      id: p.id,
      label,
      pieces: p.pieces.map((pc) => (actors.has(pc.id) ? { id: pc.id, label: names[pc.id] ?? cap(pc.label), actor: true } : { id: pc.id, label: cap(pc.label) })),
    };
  });
}

/** What the note is about, when a plane or a set piece is picked (actors narrow the scope instead). */
export function focusOf(rows: LayerRow[], plane: string | undefined, piece: string | undefined): Focus | undefined {
  if (!plane) return undefined;
  const row = rows.find((r) => r.id === plane);
  if (!row) return undefined;
  const pc = piece ? row.pieces.find((x) => x.id === piece) : undefined;
  if (pc?.actor) return undefined;
  return pc ? { plane, piece: pc.id, label: `${row.label} · ${pc.label}` } : { plane, label: row.label };
}

export const TIMES = [
  { value: "morning", label: "Morning" },
  { value: "day", label: "Day" },
  { value: "golden", label: "Golden" },
  { value: "dusk", label: "Dusk" },
  { value: "night", label: "Night" },
] as const;
