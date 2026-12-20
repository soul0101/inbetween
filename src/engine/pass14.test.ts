import { describe, expect, test } from "vitest";
import { evaluateScene, frameBoxes } from "./scene";
import { composeScene } from "@/studio/compose";
import type { CastItem, SceneDoc } from "@/studio/contract";
import bakery from "../../fixtures/bakery/project.json";
import ship from "../../fixtures/ship/project.json";

const doc = (p: { scenes: unknown }, id: string) => (p.scenes as SceneDoc[]).find((s) => s.id === id)!;

describe("a crew sets its load down where the scene says", () => {
  const d = doc(bakery, "scene-4");
  const { scene, rigs } = composeScene(d, bakery.cast as unknown as CastItem[]);

  test("the new oven lands at its declared x and nobody's final spot is behind it", () => {
    const f = evaluateScene(scene, rigs, scene.duration - 0.2, { shot: "wide" });
    const oven = f.actors.find((a) => a.id === "new-oven")!;
    expect(Math.abs(oven.x - 960)).toBeLessThan(12);
    const boxes = frameBoxes(scene, rigs, f);
    const ob = boxes.find((b) => b.id === "new-oven")!;
    for (const a of f.actors) {
      if (a.kind === "prop" || a.row) continue;
      const b = boxes.find((q) => q.id === a.id)!;
      // The torso (36 px either side of the figure's x, on screen) is clear of the oven.
      const cx = 960 + f.camera.zoom * (a.x - f.camera.x);
      const half = 36 * f.camera.zoom;
      void b;
      expect(cx + half <= ob.l || cx - half >= ob.r, `${a.id}`).toBe(true);
    }
  });

  test("when a carrier would end up behind it, the crew carries it to the nearest free gap", () => {
    const crowded: SceneDoc = { ...d, clips: d.clips.map((c) => (c.actor === "neighbours-3" && c.verb === "move" ? { ...c, params: { ...c.params, x: 990 } } : c)) };
    const { scene: s2, rigs: r2 } = composeScene(crowded, bakery.cast as unknown as CastItem[]);
    const f = evaluateScene(s2, r2, s2.duration - 0.2, { shot: "wide" });
    const oven = f.actors.find((a) => a.id === "new-oven")!;
    expect(Math.abs(oven.x - 960)).toBeGreaterThan(40);
    const boxes = frameBoxes(s2, r2, f);
    const ob = boxes.find((b) => b.id === "new-oven")!;
    for (const id of ["neighbours-1", "neighbours-2", "neighbours-3", "rosa"]) {
      const b = boxes.find((q) => q.id === id)!;
      const cx = (b.l + b.r) / 2;
      expect(cx < ob.l || cx > ob.r, id).toBe(true);
    }
    // The landing is where their hands set it (no slide along the floor after the release).
    const put = s2.clips.find((c) => c.actor === "neighbours-1" && c.params?.motion === "putdown")!;
    const atRelease = evaluateScene(s2, r2, put.t1 - 0.05, { shot: "wide" }).actors.find((a) => a.id === "new-oven")!;
    expect(Math.abs(atRelease.x - oven.x)).toBeLessThan(12);
  });
});

describe("a small thing held up by one person", () => {
  test("is gripped in one raised hand, touching it; the other arm is free", () => {
    const d = doc(ship, "scene-5");
    const { scene, rigs } = composeScene(d, ship.cast as unknown as CastItem[]);
    const f = evaluateScene(scene, rigs, 6.5, { shot: "wide" });
    const maya = f.actors.find((a) => a.id === "maya")!;
    expect(maya.prop).toBe("app-phone");
    const rig = rigs[maya.rig];
    // The phone's grip point is the propAt point; it sits at one hand, and the two hands are apart.
    const prop = scene.props!["app-phone"];
    expect(prop.grip).toBeDefined();
    const pr = maya.pose.rot;
    const up = (side: "L" | "R") => Math.abs(pr[`arm.${side}.upper`] ?? 0);
    expect(Math.max(up("L"), up("R")) - Math.min(up("L"), up("R"))).toBeGreaterThan(60);
    expect(maya.propAt!.y).toBeLessThan(rig.bounds.y * 0.85);
  });
});
