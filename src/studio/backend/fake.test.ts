import { describe, expect, it } from "vitest";
import type { CastItem, Change, DrawEvent, NoteEvent, NoteRequest, Project } from "../contract";
import { DEMO_SCRIPT } from "../contract";
import { applyProjectOps } from "@/server/project";
import { applyChange, undoChange } from "../patch";
import { DEMO_CAST, DEMO_NOTES, DEMO_RECEIPTS, DEMO_SCENES, demoProject } from "../fixtures";
import { createFakeBackend } from "./fake";
import { BackendError } from "./http";
import { backendKind, getBackend } from "./index";
import { createHttpBackend } from "./http";
import { afterEach, vi } from "vitest";

function collect<E>() {
  const events: E[] = [];
  return { events, on: (e: E) => void events.push(e) };
}

async function note(req: Omit<NoteRequest, "cast">, project: Project = demoProject("ready")): Promise<NoteEvent[]> {
  const { events, on } = collect<NoteEvent>();
  await createFakeBackend({ speed: 0 }).note({ ...req, cast: project.cast }, on);
  return events;
}

const changesOf = (events: NoteEvent[]): Change[] => events.flatMap((e) => (e.type === "change" ? [e.change] : []));

describe("fake backend", () => {
  it("breaks the demo script down", async () => {
    const { events, on } = collect<import("../contract").BreakdownEvent>();
    await createFakeBackend({ speed: 0 }).breakdown({ script: DEMO_SCRIPT }, on);
    const types = events.map((e) => e.type);
    expect(types[0]).toBe("title");
    expect(types.filter((t) => t === "cast")).toHaveLength(DEMO_CAST.length);
    expect(types.filter((t) => t === "scene")).toHaveLength(5);
    expect(types.slice(-2)).toEqual(["receipt", "done"]);
    const scenes = events.flatMap((e) => (e.type === "scene" ? [e.scene] : []));
    expect(scenes.map((s) => s.id)).toEqual(DEMO_SCENES.map((s) => s.id));
    expect(scenes.every((s) => s.status === "empty" && s.clips.length === 0)).toBe(true);
  });

  it("draws every cast member, and invents drawings for unknown ones", async () => {
    const fake = createFakeBackend({ speed: 0 });
    const p = demoProject("proposed");
    const items: CastItem[] = [
      ...p.cast,
      { id: "dog", kind: "character", name: "Dog", features: [], color: "sand", status: "proposed" },
      { id: "lamp", kind: "prop", name: "Lamp", features: [], color: "sand", status: "proposed" },
    ];
    for (const item of items) {
      const { events, on } = collect<DrawEvent>();
      await fake.draw({ item, script: DEMO_SCRIPT, others: [] }, on);
      expect(events[0]).toMatchObject({ type: "spec", id: item.id, kind: item.kind });
      expect(events.at(-1)).toEqual({ type: "done" });
      const receipts = events.flatMap((e) => (e.type === "receipt" ? [e.receipt] : []));
      expect(receipts[0]).toMatchObject({ department: "drawing", provider: "replay", target: item.id, attempts: 1 });
      const recorded = DEMO_RECEIPTS.find((r) => r.department === "drawing" && r.target === item.id);
      // Work the recording did carries its measured model, tokens and cost; invented work does not.
      if (recorded) expect(receipts[0]).toMatchObject({ model: recorded.model, inputTokens: recorded.inputTokens, outputTokens: recorded.outputTokens });
      else expect(receipts[0]).toMatchObject({ model: "replay/fixture", inputTokens: 0 });
      if (item.kind === "character") expect(receipts.map((r) => r.department)).toEqual(["drawing", "skeleton"]);
    }
  });

  it("fails the first draw of a failOnce id, then succeeds", async () => {
    const fake = createFakeBackend({ speed: 0, failOnce: [DEMO_CAST[0].id] });
    const item = demoProject("proposed").cast[0];
    const first = collect<DrawEvent>();
    const err = await fake.draw({ item, script: DEMO_SCRIPT, others: [] }, first.on).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BackendError);
    expect((err as BackendError).retryable).toBe(true);
    expect(first.events).toEqual([{ type: "error", message: "The drawing did not pass the check", retryable: true }]);
    const second = collect<DrawEvent>();
    await fake.draw({ item, script: DEMO_SCRIPT, others: [] }, second.on);
    expect(second.events[0].type).toBe("spec");
    expect(second.events.at(-1)).toEqual({ type: "done" });
  });

  it("animates every scene", async () => {
    const fake = createFakeBackend({ speed: 0 });
    const p = demoProject("drawn");
    for (const [index, scene] of p.scenes.entries()) {
      const { events, on } = collect<import("../contract").AnimateEvent>();
      await fake.animate({ scene, cast: p.cast, script: p.script, index, total: p.scenes.length }, on);
      expect(events.map((e) => e.type)).toEqual(["scene", "receipt", "done"]);
      const out = events[0].type === "scene" ? events[0].scene : null;
      expect(out?.id).toBe(scene.id);
      expect(out?.status).toBe("ready");
      expect(out?.clips.length).toBeGreaterThan(0);
    }
    const [a, b] = p.cast.filter((c) => c.kind === "character");
    const custom = { ...p.scenes[0], id: "s9", line: "Two of them meet.", mentions: [{ castId: a.id, start: 0, end: 3 }, { castId: b.id, start: 4, end: 6 }] };
    const { events, on } = collect<import("../contract").AnimateEvent>();
    await fake.animate({ scene: custom, cast: p.cast, script: p.script, index: 5, total: 6 }, on);
    const out = events[0].type === "scene" ? events[0].scene : null;
    expect(out?.actors.map((x) => x.rig)).toEqual([a.id, b.id]);
  });

  it("honours abort", async () => {
    const ctrl = new AbortController();
    const p = createFakeBackend({ speed: 1 }).note({ scope: { kind: "character", castId: "founder" }, text: "x", cast: [] }, () => {}, ctrl.signal);
    ctrl.abort();
    await expect(p).rejects.toMatchObject({ name: "AbortError" });
  });

  it("answers each recorded note with its recorded changes, which apply and undo on their own", async () => {
    const ready = demoProject("ready");
    for (const n of DEMO_NOTES) {
      const scene = n.scope.kind === "scene" ? ready.scenes.find((s) => s.id === (n.scope as { sceneId: string }).sceneId) : undefined;
      const events = await note({ scope: n.scope, text: n.text, scene }, ready);
      const changes = changesOf(events);
      expect(changes.map((c) => c.summary)).toEqual(n.changes.map((c) => c.summary));
      expect(events.map((e) => e.type)).toEqual([...changes.map(() => "change"), "reply", ...(changes.length ? [] : ["refused"]), "receipt", "done"]);
      let p = ready;
      const applied = changes.map((c) => {
        const r = applyChange(p, c);
        p = r.project;
        return r.change;
      });
      if (changes.length) expect(p).not.toEqual(ready);
      for (const c of [...applied].reverse()) p = undoChange(p, c);
      expect(p).toEqual(ready);
    }
  });

  it("refuses notes it does not know", async () => {
    const events = await note({ scope: { kind: "character", castId: DEMO_CAST[0].id }, text: "Make him juggle flaming torches" });
    expect(events.map((e) => e.type)).toEqual(["reply", "refused", "receipt", "done"]);
  });

  it("answers a question with a reply and no change", async () => {
    const events = await note({ scope: { kind: "character", castId: DEMO_CAST[0].id }, text: "Who is this? " });
    expect(events.map((e) => e.type)).toEqual(["reply", "receipt", "done"]);
    expect(events[0]).toMatchObject({ type: "reply", text: expect.stringContaining(DEMO_CAST[0].name) });
    const project = await note({ scope: { kind: "project" }, text: "Who is in this film?", script: DEMO_SCRIPT, scenes: [] });
    expect(project.map((e) => e.type)).toEqual(["reply", "receipt", "done"]);
  });

  it("adds a cast item from a project note, and the change applies", async () => {
    const ready = demoProject("ready");
    const events = await note({ scope: { kind: "project" }, text: "Add a dog that follows her", script: ready.script, scenes: [] }, ready);
    expect(events.map((e) => e.type)).toEqual(["change", "reply", "receipt", "done"]);
    const [change] = changesOf(events);
    expect(change.ops[0]).toMatchObject({ target: { kind: "project", id: "project" }, op: "add", path: "/cast/-" });
    const out = applyProjectOps({ script: ready.script, cast: ready.cast, scenes: ready.scenes }, change.ops);
    const added = out.state.cast.at(-1)!;
    expect(out.state.cast).toHaveLength(ready.cast.length + 1);
    expect(added).toMatchObject({ id: "dog", kind: "character", name: "Dog", status: "proposed" });
    expect(events.find((e) => e.type === "receipt")).toMatchObject({ receipt: { department: "notes", model: "replay/fixture" } });
  });

  it("writes a script into an empty project", async () => {
    const events = await note({ scope: { kind: "project" }, text: "Write the script", script: "", scenes: [] }, demoProject("empty"));
    const [change] = changesOf(events);
    expect(change.ops).toEqual([{ target: { kind: "project", id: "project" }, op: "replace", path: "/script", value: DEMO_SCRIPT }]);
    expect(applyProjectOps({ script: "", cast: [], scenes: [] }, change.ops).state.script).toBe(DEMO_SCRIPT);
  });

  it("refuses a project note it cannot do", async () => {
    const events = await note({ scope: { kind: "project" }, text: "Make it louder", script: "x", scenes: [] });
    expect(events.map((e) => e.type)).toEqual(["reply", "refused", "receipt", "done"]);
  });
});

describe("backend selection", () => {
  it("defaults to http on the server and builds both kinds", () => {
    expect(backendKind()).toBe(process.env.NEXT_PUBLIC_STUDIO_BACKEND === "fake" ? "fake" : "http");
    expect(typeof getBackend("fake").draw).toBe("function");
    expect(typeof getBackend("http").note).toBe("function");
  });
});

describe("http backend", () => {
  afterEach(() => vi.unstubAllGlobals());

  function respond(status: number, chunks: string[]) {
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (const ch of chunks) c.enqueue(new TextEncoder().encode(ch));
        c.close();
      },
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status })));
  }
  const req = { scope: { kind: "character", castId: "founder" }, text: "x", cast: [] } as NoteRequest;

  it("parses split NDJSON lines until done", async () => {
    respond(200, ['{"type":"refu', 'sed","message":"no"}\n\n{"type":"done"}']);
    const { events, on } = collect<NoteEvent>();
    await createHttpBackend().note(req, on);
    expect(events).toEqual([{ type: "refused", message: "no" }, { type: "done" }]);
  });

  it("rejects on error events, early close and bad status", async () => {
    respond(200, ['{"type":"error","message":"Bad drawing","retryable":false}\n']);
    const seen = collect<NoteEvent>();
    await expect(createHttpBackend().note(req, seen.on)).rejects.toMatchObject({ message: "Bad drawing", retryable: false });
    expect(seen.events).toHaveLength(1);
    respond(200, ['{"type":"refused","message":"no"}\n']);
    await expect(createHttpBackend().note(req, () => {})).rejects.toMatchObject({ message: "The connection closed early", retryable: true });
    respond(404, []);
    await expect(createHttpBackend().note(req, () => {})).rejects.toMatchObject({ retryable: true });
    respond(400, []);
    await expect(createHttpBackend().note(req, () => {})).rejects.toMatchObject({ retryable: false });
  });

  it("maps network failures and passes aborts through", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    await expect(createHttpBackend().note(req, () => {})).rejects.toBeInstanceOf(BackendError);
    const abort = new DOMException("aborted", "AbortError");
    vi.stubGlobal("fetch", vi.fn(async () => { throw abort; }));
    await expect(createHttpBackend().note(req, () => {})).rejects.toBe(abort);
  });
});
