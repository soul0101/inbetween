import { describe, expect, it } from "vitest";
import { composeScene } from "@/studio/compose";
import { demoProject } from "@/studio/fixtures";
import { actorNames } from "@/studio/timeline";
import { focusOf, layerRows } from "./layers";

describe("layers list", () => {
  const p = demoProject("ready");
  const doc = p.scenes[0];
  const { scene } = composeScene(doc, p.cast);
  const rows = layerRows(scene, actorNames(doc, p.cast));

  it("lists the planes front to back, ending with the sky, with cast names for actors", () => {
    expect(rows[0].id).toBe("captions");
    expect(rows.at(-1)?.id).toBe("sky");
    const cast = rows.find((r) => r.id === "cast")!;
    const names = actorNames(doc, p.cast);
    expect(cast.pieces.every((pc) => pc.actor && pc.label === names[pc.id])).toBe(true);
    expect(rows.find((r) => r.id === "front")?.label ?? "Foreground").toBe("Foreground");
  });

  it("names a picked plane or set piece for the note, and leaves actors to the cast scope", () => {
    const withPieces = rows.find((r) => r.id !== "cast" && r.pieces.some((pc) => !pc.actor));
    if (withPieces) {
      const pc = withPieces.pieces.find((x) => !x.actor)!;
      expect(focusOf(rows, withPieces.id, pc.id)).toEqual({ plane: withPieces.id, piece: pc.id, label: `${withPieces.label} · ${pc.label}` });
    }
    expect(focusOf(rows, "sky", undefined)).toEqual({ plane: "sky", label: rows.find((r) => r.id === "sky")!.label });
    const actor = rows.find((r) => r.id === "cast")?.pieces[0];
    if (actor) expect(focusOf(rows, "cast", actor.id)).toBeUndefined();
    expect(focusOf(rows, undefined, undefined)).toBeUndefined();
  });
});
