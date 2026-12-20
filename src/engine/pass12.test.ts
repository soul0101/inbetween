import { describe, expect, test } from "vitest";
import { evaluateScene, frameBoxes, frameScene, FRONT_YIELD, layerTransform } from "./scene";
import { MOTION_CATALOG } from "./catalog";
import { getMotion } from "./motions";
import { STAGE, type SceneFrame } from "./types";
import { composeScene } from "@/studio/compose";
import type { CastItem, SceneDoc } from "@/studio/contract";
import bakery from "../../fixtures/bakery/project.json";
import demo from "../../fixtures/demo/project.json";
import ship from "../../fixtures/ship/project.json";

const films = { bakery, demo, ship } as const;
const each = (fn: (name: string, d: SceneDoc, cast: CastItem[]) => void) => {
  for (const [name, p] of Object.entries(films)) for (const d of p.scenes as unknown as SceneDoc[]) fn(name, d, p.cast as unknown as CastItem[]);
};

/** Screen box of a front piece in this frame, after its fit; null when hidden. */
function pieceBox(scene: ReturnType<typeof composeScene>["scene"], f: SceneFrame, layerId: string, id: string) {
  const l = scene.layers.find((q) => q.id === layerId)!;
  const pc = l.pieces!.find((q) => q.id === id)!;
  const lf = f.layers.find((q) => q.id === layerId)!;
  const fit = lf.pieces?.find((q) => q.id === id);
  if (fit?.hidden) return null;
  const k = fit?.scale ?? 1;
  const ox = fit?.ox ?? 0;
  const oy = fit?.oy ?? 0;
  const dx = fit?.dx ?? 0;
  const x0 = ox + (pc.x - ox) * k + dx;
  const x1 = ox + (pc.x + pc.w - ox) * k + dx;
  const y0 = oy + (pc.y - oy) * k;
  const y1 = oy + (pc.y + pc.h - oy) * k;
  const s = lf.scale ?? 1;
  const X = (v: number) => STAGE.width / 2 + s * (v + lf.dx - STAGE.width / 2);
  const Y = (v: number) => STAGE.height / 2 + s * (v + lf.dy - STAGE.height / 2);
  return { l: X(x0), r: X(x1), t: Y(y0), b: Y(y1) };
}

describe("front-plane pieces yield to the cast", () => {
  test("no front piece covers a head or chest, a quarter of a figure, or a carried prop's middle, in any shot", () => {
    const bad: string[] = [];
    each((name, d, cast) => {
      const { scene, rigs } = composeScene(d, cast);
      const fronts = scene.layers.filter((l) => l.plane === "front" && !l.screen && l.pieces?.length);
      if (!fronts.length) return;
      for (const shot of [undefined, "wide"] as const) {
        for (let t = 0.25; t < scene.duration; t += 0.25) {
          const f = evaluateScene(scene, rigs, t, shot ? { shot } : undefined);
          const boxes = frameBoxes(scene, rigs, f);
          for (const a of f.actors) {
            if (a.row === "fore" || a.hidden || (a.opacity ?? 1) < 0.3) continue;
            if (a.kind === "prop" && !(a.over?.length || a.behind)) continue;
            const b = boxes.find((q) => q.id === a.id);
            if (!b) continue;
            for (const l of fronts)
              for (const pc of l.pieces!) {
                const p = pieceBox(scene, f, l.id, pc.id);
                if (!p) continue;
                if (a.kind === "prop") {
                  const cx = (b.l + b.r) / 2;
                  const cy = (b.t + b.b) / 2;
                  if (cx > p.l && cx < p.r && cy > p.t && cy < p.b) bad.push(`${name} ${d.id} ${shot ?? "auto"} t=${t} ${pc.id}/${a.id} centre`);
                  continue;
                }
                const ox = Math.min(p.r, b.r) - Math.max(p.l, b.l);
                const oy = Math.min(p.b, b.b) - Math.max(p.t, b.t);
                if (ox <= 0 || oy <= 0) continue;
                const chest = Math.min(p.b, b.t + 0.55 * (b.b - b.t)) - Math.max(p.t, b.t);
                if (ox > 6 && chest > 6) bad.push(`${name} ${d.id} ${shot ?? "auto"} t=${t} ${pc.id}/${a.id} head/chest`);
                if (ox * oy > 0.27 * (b.r - b.l) * (b.b - b.t)) bad.push(`${name} ${d.id} ${shot ?? "auto"} t=${t} ${pc.id}/${a.id} area`);
              }
          }
        }
      }
    });
    expect(bad.slice(0, 12), `${bad.length} frames`).toEqual([]);
  });

  test("in the wide shot a front piece takes at most 22% of the width and 55% of the height", () => {
    each((name, d, cast) => {
      const { scene, rigs } = composeScene(d, cast);
      const fr = frameScene(scene, rigs);
      const f = evaluateScene(scene, rigs, scene.duration / 2, { shot: "wide" });
      for (const l of scene.layers.filter((q) => q.plane === "front" && q.pieces?.length))
        for (const pc of l.pieces!) {
          const p = pieceBox(scene, f, l.id, pc.id);
          if (!p) continue;
          const w = Math.min(STAGE.width, p.r) - Math.max(0, p.l);
          const h = Math.min(STAGE.height, p.b) - Math.max(0, p.t);
          expect(w, `${name} ${d.id} ${pc.id} zoom ${fr.zoom}`).toBeLessThanOrEqual(FRONT_YIELD.capW * STAGE.width + 2);
          expect(h, `${name} ${d.id} ${pc.id}`).toBeLessThanOrEqual(FRONT_YIELD.capH * STAGE.height + 2);
        }
    });
  });

  test("a piece's fit holds still within a shot (no popping while the camera eases)", () => {
    const d = (bakery.scenes as unknown as SceneDoc[]).find((s) => s.id === "scene-4")!;
    const { scene, rigs } = composeScene(d, bakery.cast as unknown as CastItem[]);
    const fits = new Set<string>();
    for (let t = 0; t < scene.duration; t += 0.1) {
      const f = evaluateScene(scene, rigs, t, { shot: "wide" });
      fits.add(JSON.stringify(f.layers.map((l) => l.pieces ?? null)));
    }
    expect(fits.size).toBe(1);
    // The layer itself still moves with the camera (parallax), as before.
    expect(layerTransform(1.35, { x: 900, y: 540, zoom: 1.1 }).scale).toBeGreaterThan(1);
  });
});

test("the foreground piece shows in the wide shot of nearly every scene", () => {
  const rows: string[] = [];
  let withFront = 0;
  let shown = 0;
  each((name, d, cast) => {
    const { scene, rigs } = composeScene(d, cast);
    const fronts = scene.layers.filter((l) => l.plane === "front" && !l.screen && l.pieces?.length);
    if (!fronts.length) return;
    withFront++;
    const f = evaluateScene(scene, rigs, scene.duration / 2, { shot: "wide" });
    const vis = fronts.flatMap((l) => l.pieces!.map((pc) => pieceBox(scene, f, l.id, pc.id))).filter((p) => p && p.r > 0 && p.l < STAGE.width);
    if (vis.length) shown++;
    rows.push(`${name} ${d.id} ${vis.length ? "shows" : "hidden"}`);
  });
  expect(shown, rows.join("\n")).toBeGreaterThanOrEqual(withFront - 1);
});

describe("captions stay at the bottom", () => {
  test("every scene of the three films keeps its caption where the document puts it", () => {
    each((name, d, cast) => {
      if (!d.caption?.text) return;
      const { scene } = composeScene(d, cast);
      expect(scene.caption?.position, `${name} ${d.id}`).toBe(d.caption.position ?? "bottom");
    });
  });
});

describe("bakery scene 4 framing", () => {
  test("the tallest figure is about 60 to 66% of the frame and everyone at rest is in frame", () => {
    const d = (bakery.scenes as unknown as SceneDoc[]).find((s) => s.id === "scene-4")!;
    const { scene, rigs } = composeScene(d, bakery.cast as unknown as CastItem[]);
    let tallest = 0;
    for (let t = 2; t < scene.duration; t += 0.5) {
      const f = evaluateScene(scene, rigs, t, { shot: "wide" });
      for (const b of frameBoxes(scene, rigs, f)) {
        const a = f.actors.find((q) => q.id === b.id)!;
        if (a.kind === "prop" || a.row === "fore") continue;
        tallest = Math.max(tallest, (b.b - b.t) / STAGE.height);
        expect(b.l, `${b.id} t=${t}`).toBeGreaterThanOrEqual(-2);
        expect(b.r, `${b.id} t=${t}`).toBeLessThanOrEqual(STAGE.width + 2);
        expect(b.t, `${b.id} t=${t}`).toBeGreaterThan(STAGE.height * 0.04);
      }
    }
    expect(tallest).toBeGreaterThanOrEqual(0.59);
    expect(tallest).toBeLessThanOrEqual(0.7);
  });
});

describe('prop motion "break"', () => {
  const d = (bakery.scenes as unknown as SceneDoc[]).find((s) => s.id === "scene-3")!;
  const doc: SceneDoc = {
    ...d,
    clips: [...d.clips.filter((c) => !(c.actor === "old-oven" && c.verb === "do")), { id: "brk", actor: "old-oven", verb: "do", t0: 1, t1: 2.6, params: { motion: "break" } }],
  };
  const { scene, rigs } = composeScene(doc, bakery.cast as unknown as CastItem[]);
  const oven = (t: number) => evaluateScene(scene, rigs, t, { shot: "wide" }).actors.find((a) => a.id === "old-oven")!;

  test("is in the catalog as a prop motion of about 1.6 s", () => {
    const info = MOTION_CATALOG.find((m) => m.id === "break")!;
    expect(info.for).toBe("prop");
    expect(info.loop).toBe(false);
    expect(info.duration).toBeGreaterThan(1.4);
    expect(info.duration).toBeLessThan(1.8);
    expect(getMotion("prop", "break").template).toBe("prop");
  });

  test("rattles, slumps to 5-7 degrees with a bounce, and stays slumped after the clip", () => {
    const rot = (t: number) => oven(t).rotation ?? 0;
    expect(rot(0.9)).toBe(0);
    // Rattle: both signs in the first few frames.
    const early = [1.05, 1.1, 1.15, 1.2, 1.25, 1.3].map(rot);
    expect(Math.max(...early)).toBeGreaterThan(1);
    expect(Math.min(...early)).toBeLessThan(-1);
    // Overshoot then settle.
    const mid = [1.5, 1.55, 1.6, 1.65, 1.7].map(rot);
    expect(Math.max(...mid)).toBeGreaterThan(7);
    for (const t of [2.7, 4, 7.9]) {
      expect(rot(t)).toBeGreaterThanOrEqual(5);
      expect(rot(t)).toBeLessThanOrEqual(7);
    }
  });

  test("puffs smoke during the clip only, and is a pure function of time", () => {
    const ch = (t: number) => oven(t).pose.channels;
    const live = (t: number) => ["puff1", "puff2", "puff3"].filter((k) => (ch(t)[k] ?? 0) > 0 && (ch(t)[k] ?? 0) < 1).length;
    expect(live(1.2)).toBe(0);
    expect(Math.max(live(1.9), live(2.1), live(2.3))).toBeGreaterThanOrEqual(2);
    expect(live(3)).toBe(0);
    expect(JSON.stringify(oven(2.05))).toBe(JSON.stringify(oven(2.05)));
  });
});
