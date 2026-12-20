import { describe, expect, it } from "vitest";
import { evaluateScene } from "@/engine/scene";
import { composeScene } from "../compose";
import { DEMO_SCRIPT } from "../contract";
import { DEMO_CAST, DEMO_IMPORTS, DEMO_NOTES, DEMO_SCENES, RECORDED, demoProject, recordedChanges, type DemoStage } from "./index";

const FORBIDDEN = /<(?!\/?(g|path|rect|circle|ellipse|polygon|polyline|line)[\s/>])[a-zA-Z]|url\(|\bon\w+=|href|style=/;

describe("demo fixtures from the recording", () => {
  it("reads the recorded project for the demo script", () => {
    expect(RECORDED.script.trim()).toBe(DEMO_SCRIPT.trim());
    expect(DEMO_CAST.length).toBeGreaterThan(1);
    expect(DEMO_SCENES.length).toBe(DEMO_SCRIPT.split("\n").length);
    for (const s of DEMO_SCENES) for (const m of s.mentions) expect(m.end).toBeLessThanOrEqual(s.line.length);
  });

  it("imports draw only with allowed SVG", () => {
    for (const c of DEMO_IMPORTS) expect(c.spec?.svg ?? "").not.toMatch(FORBIDDEN);
  });

  it("composes and evaluates every scene, before and after the notes", () => {
    for (const p of [demoProject("ready"), demoProject("noted")]) {
      for (const doc of p.scenes) {
        const { scene, rigs } = composeScene(doc, p.cast);
        for (const t of [0, doc.duration / 2, doc.duration]) {
          const frame = evaluateScene(scene, rigs, t);
          expect(frame.actors).toHaveLength(doc.actors.length);
          for (const a of frame.actors) expect(Number.isFinite(a.x)).toBe(true);
        }
      }
    }
  });

  it("the ready stage is the recording with its notes undone", () => {
    const ready = demoProject("ready");
    const noted = demoProject("noted");
    expect(ready.notes).toEqual([]);
    expect(noted.notes.length).toBe(DEMO_NOTES.length);
    const pick = (p: typeof ready) => JSON.stringify([p.scenes, p.cast.filter((c) => c.kind !== "import")]);
    if (DEMO_NOTES.some((n) => n.changes.length)) expect(pick(ready)).not.toBe(pick(noted));
  });

  it("matches a recorded note by its words and scope", () => {
    for (const n of DEMO_NOTES) expect(recordedChanges(n.text, n.scope).map((c) => c.summary)).toEqual(n.changes.map((c) => c.summary));
    expect(recordedChanges("Turn it into a musical", { kind: "scene", sceneId: DEMO_SCENES[0].id })).toEqual([]);
  });

  it("builds a deterministic project for every stage", () => {
    const stages: DemoStage[] = ["empty", "script", "proposed", "drawing", "drawn", "ready", "noted"];
    for (const stage of stages) expect(demoProject(stage)).toEqual(demoProject(stage));
    expect(demoProject("empty").script).toBe("");
    const proposed = demoProject("proposed");
    expect(proposed.cast.every((c) => c.status === "proposed" && !c.spec)).toBe(true);
    expect(proposed.scenes.every((s) => s.status === "empty" && s.clips.length === 0)).toBe(true);
    const drawing = demoProject("drawing").cast.map((c) => c.status);
    for (const st of ["ready", "drawing", "failed"]) expect(drawing).toContain(st);
    expect(demoProject("drawn").scenes.every((s) => s.status === "empty")).toBe(true);
    expect(demoProject("ready").scenes.every((s) => s.status === "ready")).toBe(true);
  });
});
