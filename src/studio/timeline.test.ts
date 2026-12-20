import { describe, expect, it } from "vitest";
import { MOTION_CATALOG } from "@/engine/catalog";
import type { Clip } from "@/engine/types";
import { demoProject } from "./fixtures";
import { actorNames, buildTracks, changedClipIds, clipLabel, formatTime, rulerTicks } from "./timeline";

const clip = (verb: Clip["verb"], params?: Record<string, unknown>): Clip => ({ id: "c", actor: "a", verb, t0: 0, t1: 1, params });

describe("timeline labels", () => {
  it("uses MOTION_CATALOG labels for motions", () => {
    for (const m of MOTION_CATALOG) expect(clipLabel(clip("do", { motion: m.id }))).toBe(m.label);
  });
  it("uses plain verbs for the rest", () => {
    expect(clipLabel(clip("enter", { from: "left" }))).toBe("walks in");
    expect(clipLabel(clip("exit"))).toBe("walks out");
    expect(clipLabel(clip("hold", { prop: "story" }))).toBe("carries");
    expect(clipLabel(clip("wait"))).toBe("waits");
    expect(clipLabel(clip("set", { x: 1 }))).toBeNull();
  });
  it("names a group's actors one by one", () => {
    const names = actorNames(
      { actors: [{ id: "a1", rig: "hands" }, { id: "a2", rig: "hands" }, { id: "f", rig: "founder" }] },
      [
        { id: "hands", kind: "character", name: "Quick hands", features: [], color: "sage", status: "ready" },
        { id: "founder", kind: "character", name: "Founder", features: [], color: "peach", status: "ready" },
      ],
    );
    expect(names).toEqual({ a1: "Quick hand 1", a2: "Quick hand 2", f: "Founder" });
  });

  it("marks the blocks the last note changed", () => {
    const p = demoProject("noted");
    const note = [...p.notes].reverse().find((n) => n.scope.kind === "scene")!;
    const scene = p.scenes.find((s) => s.id === (note.scope as { sceneId: string }).sceneId)!;
    const changed = changedClipIds(note, scene);
    expect(changed.size).toBeGreaterThan(0);
    const blocks = buildTracks(scene, p.cast, changed).flatMap((t) => t.blocks);
    expect(blocks.some((b) => b.changed)).toBe(true);
    expect(blocks.filter((b) => b.changed).every((b) => changed.has(b.clipId))).toBe(true);
  });

  it("carries fill the gaps between an actor's other actions", () => {
    const scene = {
      id: "x", line: "", mentions: [], status: "ready" as const, duration: 6, camera: [],
      set: { wall: "#fff", floor: "#eee", shape: "none" as const, shapeColor: "#ddd", shapeX: 0 },
      actors: [{ id: "a", rig: "a" }],
      clips: [
        { id: "h", actor: "a", verb: "hold" as const, t0: 0, t1: 0.1, params: { prop: "p" } },
        { id: "w", actor: "a", verb: "enter" as const, t0: 1, t1: 3, params: { from: "left" } },
      ],
    };
    const [track] = buildTracks(scene, []);
    expect(track.blocks.map((b) => [b.label, b.t0, b.t1])).toEqual([["carries", 0, 1], ["walks in", 1, 3], ["carries", 3, 6]]);
  });

  it("formats time and thins ruler ticks", () => {
    expect(formatTime(0)).toBe("0:00");
    expect(formatTime(74.4)).toBe("1:14");
    expect(rulerTicks(8, 1000)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(rulerTicks(60, 300).length).toBeLessThan(10);
  });
});

describe("prop actor rows", () => {
  it("reads pops in, on the floor, carried", () => {
    const scene = {
      id: "x", line: "", mentions: [], status: "ready" as const, duration: 8, camera: [],
      set: { wall: "#fff", floor: "#eee", shape: "none" as const, shapeColor: "#ddd", shapeX: 0 },
      actors: [{ id: "f", rig: "f" }, { id: "cup", rig: "cup" }],
      clips: [
        { id: "e", actor: "cup", verb: "enter" as const, t0: 0, t1: 1, params: { style: "pop", x: 900 } },
        { id: "h", actor: "f", verb: "hold" as const, t0: 3, t1: 4, params: { prop: "cup" } },
        { id: "x", actor: "f", verb: "exit" as const, t0: 6, t1: 8, params: { to: "left" } },
      ],
    };
    const cast = [
      { id: "f", kind: "character" as const, name: "Founder", features: [], color: "peach" as const, status: "ready" as const },
      { id: "cup", kind: "prop" as const, name: "Cup", features: [], color: "rose" as const, status: "ready" as const },
    ];
    const cup = buildTracks(scene, cast).find((t) => t.actorId === "cup")!;
    expect(cup.name).toBe("Cup");
    expect(cup.color).toBe("rose");
    expect(cup.blocks.map((b) => [b.label, b.t0, b.t1])).toEqual([["pops in", 0, 1], ["on the floor", 1, 3], ["carried", 3, 8]]);
  });
});

describe("faces and resting props", () => {
  it("reads an emote as the feeling, skips the face settling back, and marks it as face", () => {
    expect(clipLabel(clip("emote", { emotion: "worried" }))).toBe("worried");
    expect(clipLabel(clip("emote", { emotion: "surprise" }))).toBe("surprised");
    expect(clipLabel(clip("emote", { emotion: "neutral" }))).toBeNull();
    const p = demoProject("ready");
    const blocks = p.scenes.flatMap((s) => buildTracks(s, p.cast).flatMap((t) => t.blocks));
    const emotes = p.scenes.flatMap((s) => s.clips.filter((c) => c.verb === "emote" && c.params?.emotion !== "neutral").map((c) => c.id + s.id));
    if (emotes.length) expect(blocks.some((b) => b.face)).toBe(true);
    expect(blocks.filter((b) => b.face).every((b) => b.label !== "neutral")).toBe(true);
  });

  it("names the surface a raised prop rests on, or says set down", () => {
    const base = {
      id: "x", line: "", mentions: [], status: "ready" as const, duration: 4, camera: [], clips: [],
      set: { wall: "#fff", floor: "#eee", shape: "none" as const, shapeColor: "#ddd", shapeX: 0 },
      place: "room",
    };
    const room = {
      id: "room", kind: "place" as const, name: "Room", features: [], color: null, status: "ready" as const,
      spec: { kind: "interior" as const, time: "day" as const, ground: { color: "#777777", pattern: "boards" as const }, view: "city" as const,
        pieces: [{ id: "d", kind: "desk" as const, label: "Drawing desk", plane: "floor" as const, x: 400 }] },
    };
    const cup = { id: "cup", kind: "prop" as const, name: "Cup", features: [], color: "rose" as const, status: "ready" as const };
    const label = (x: number, y?: number) => buildTracks({ ...base, actors: [{ id: "cup", rig: "cup", x, y }] }, [room, cup])[0].blocks[0]?.label;
    expect(label(380, 680)).toBe("on the drawing desk");
    expect(label(1200, 680)).toBe("set down");
    expect(label(380)).toBe("on the floor");
  });
});
