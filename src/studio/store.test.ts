import { beforeEach, describe, expect, it } from "vitest";
import { createFakeBackend } from "./backend/fake";
import { BackendError } from "./backend/http";
import { DEMO_SCRIPT, type Backend } from "./contract";
import { DEMO_CAST, DEMO_NOTES } from "./fixtures";
import { beforeProject, drawingStarted, parseDescription, setBackend, useStudio } from "./store";

const st = () => useStudio.getState();
const FAIL = DEMO_CAST[DEMO_CAST.length - 1].id;
const SCENE_NOTE = DEMO_NOTES.find((n) => n.scope.kind === "scene" && n.changes.length)!;
const CHAR_NOTE = DEMO_NOTES.find((n) => n.scope.kind === "character" && n.changes.length)!;
async function idle(timeout = 3000) {
  const end = Date.now() + timeout;
  while (Object.keys(st().running).length) {
    if (Date.now() > end) throw new Error(`still running: ${Object.keys(st().running)}`);
    await new Promise((r) => setTimeout(r, 2));
  }
}

beforeEach(() => {
  setBackend(createFakeBackend({ speed: 0, failOnce: [FAIL] }));
  st().reset();
});

describe("store with the fake backend", () => {
  it("breaks down the script into proposed cast and empty scenes", async () => {
    st().setScript(DEMO_SCRIPT);
    const p = st().breakdown();
    expect(st().running.breakdown).toBe(true);
    await p;
    const { project } = st();
    expect(st().running.breakdown).toBeUndefined();
    expect(project.cast.map((c) => c.id)).toEqual(DEMO_CAST.map((c) => c.id));
    expect(project.cast.every((c) => c.status === "proposed" && c.color)).toBe(true);
    expect(project.scenes).toHaveLength(5);
    expect(project.receipts.some((r) => r.department === "breakdown")).toBe(true);
    expect(drawingStarted(project.cast)).toBe(false);
  });

  it("draws the cast, fails one in place, and retries it", async () => {
    st().setScript(DEMO_SCRIPT);
    await st().breakdown();
    st().drawAll();
    expect(Object.keys(st().running).filter((k) => k.startsWith("draw:")).length).toBeLessThanOrEqual(4);
    expect(drawingStarted(st().project.cast)).toBe(true);
    await idle();
    const failed = st().project.cast.find((c) => c.id === FAIL)!;
    expect(failed.status).toBe("failed");
    expect(failed.error).toBeTruthy();
    expect(st().project.cast.filter((c) => c.id !== FAIL).every((c) => c.status === "ready" && c.spec)).toBe(true);
    st().retryDraw(FAIL);
    await idle();
    expect(st().project.cast.find((c) => c.id === FAIL)!.status).toBe("ready");
  });

  it("animates every empty scene", async () => {
    st().loadDemo("drawn");
    st().animateAll();
    expect(Object.keys(st().running).filter((k) => k.startsWith("animate:")).length).toBeLessThanOrEqual(5);
    await idle();
    expect(st().project.scenes.every((s) => s.status === "ready" && s.clips.length > 0)).toBe(true);
  });

  it("applies a note, compares before/after, and undoes each change on its own", async () => {
    st().loadDemo("ready");
    const sceneId = (SCENE_NOTE.scope as { sceneId: string }).sceneId;
    const scene = () => st().project.scenes.find((s) => s.id === sceneId)!;
    const before = JSON.stringify(scene().clips);
    await st().sendNote(SCENE_NOTE.scope, SCENE_NOTE.text);
    const note = st().project.notes.at(-1)!;
    expect(note.status).toBe("applied");
    expect(note.changes.map((c) => c.summary)).toEqual(SCENE_NOTE.changes.map((c) => c.summary));
    expect(JSON.stringify(scene().clips)).not.toBe(before);
    expect(JSON.stringify(beforeProject(st().project).scenes.find((s) => s.id === sceneId)!.clips)).toBe(before);
    st().undoLast();
    expect(JSON.stringify(scene().clips)).toBe(before);
    expect(st().project.notes.at(-1)!.undone).toEqual([note.changes.at(-1)!.id]);
    st().toggleChange(note.id, note.changes.at(-1)!.id); // redo
    expect(JSON.stringify(scene().clips)).not.toBe(before);
    expect(st().project.notes.at(-1)!.undone).toEqual([]);
  });

  it.skipIf(!CHAR_NOTE)("applies a note to one character", async () => {
    st().loadDemo("ready");
    const id = (CHAR_NOTE.scope as { castId: string }).castId;
    const spec = () => JSON.stringify(st().project.cast.find((c) => c.id === id)!.spec);
    const before = spec();
    await st().sendNote(CHAR_NOTE.scope, CHAR_NOTE.text);
    expect(st().project.notes.at(-1)!.status).toBe("applied");
    expect(spec()).not.toBe(before);
  });

  it("refuses a note it cannot apply, changing nothing", async () => {
    st().loadDemo("ready");
    const before = JSON.stringify(st().project.scenes);
    await st().sendNote({ kind: "scene", sceneId: st().project.scenes[1].id }, "Turn it into a musical");
    const note = st().project.notes.at(-1)!;
    expect(note.status).toBe("refused");
    expect(note.message).toBeTruthy();
    expect(JSON.stringify(st().project.scenes)).toBe(before);
  });

  it("surfaces a missing route as a retryable error instead of throwing", async () => {
    const broken: Backend = {
      breakdown: async () => {
        throw new BackendError("The studio is not reachable", true);
      },
      draw: async () => {
        throw new BackendError("The studio is not reachable", true);
      },
      animate: async () => {
        throw new BackendError("The studio is not reachable", true);
      },
      note: async () => {
        throw new BackendError("The studio is not reachable", true);
      },
    };
    setBackend(broken);
    st().setScript(DEMO_SCRIPT);
    await st().breakdown();
    expect(st().breakdownError).toEqual({ message: "The studio is not reachable", retryable: true });
    st().loadDemo("proposed");
    setBackend(broken);
    st().drawAll();
    await idle();
    expect(st().project.cast.filter((c) => c.kind !== "import").every((c) => c.status === "failed")).toBe(true);
  });

  it("relights a scene and a place as undoable changes, with no model call", () => {
    st().loadDemo("ready");
    const scene = st().project.scenes[0];
    const place = st().project.cast.find((c) => c.kind === "place")!;
    const notes = st().project.notes.length;
    st().setTime({ kind: "scene", id: scene.id }, "night");
    expect(st().project.scenes[0].time).toBe("night");
    expect(Object.keys(st().running)).toHaveLength(0);
    const note = st().project.notes.at(-1)!;
    expect(st().project.notes).toHaveLength(notes + 1);
    expect(note.status).toBe("applied");
    st().toggleChange(note.id, note.changes[0].id);
    expect(st().project.scenes[0].time).toBe(scene.time);
    st().setTime({ kind: "cast", id: place.id }, "dusk");
    const after = st().project.cast.find((c) => c.id === place.id)!;
    expect(after.kind === "place" && after.spec?.time).toBe("dusk");
    st().undoLast();
    const back = st().project.cast.find((c) => c.id === place.id)!;
    expect(back.kind === "place" && back.spec?.time).toBe(place.kind === "place" ? place.spec?.time : undefined);
  });

  it("opens prepared states with the note's scope selected", () => {
    st().loadDemo("noted");
    const last = st().project.notes.at(-1)!;
    expect(st().project.notes).toHaveLength(DEMO_NOTES.length);
    if (last.scope.kind === "scene") expect(st().selection).toEqual({ sceneId: last.scope.sceneId, castId: last.scope.castId });
  });

  it("parses a description into a cast item", () => {
    expect(parseDescription("a barista with a green apron and round glasses")).toEqual({
      name: "Barista",
      features: ["green apron", "round glasses"],
      kind: "character",
    });
    expect(parseDescription("a coffee cup").kind).toBe("prop");
  });
});
