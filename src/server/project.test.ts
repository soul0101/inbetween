import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CastItem, PatchOp, Project, SceneDoc } from "@/studio/contract";
import { fakeProvider } from "./__fixtures__/helpers";
import { animate } from "./departments/animate";
import { breakdown } from "./departments/breakdown";
import { noteKey } from "./departments/keys";
import { isQuestion, note } from "./departments/note";
import { projectContext, settleProject } from "./departments/project-note";
import { createReplayProvider } from "./providers";
import { applyProjectOps, type ProjectState } from "./project";

const bakery = () => JSON.parse(readFileSync(path.join(process.cwd(), "fixtures", "bakery", "project.json"), "utf8")) as Project;
const full = (): ProjectState => {
  const p = bakery();
  return { script: p.script, cast: p.cast, scenes: p.scenes };
};
const pick = (scenes: SceneDoc[]) => scenes.map(({ id, line, place, time, description, mentions }) => ({ id, line, place, time, description, mentions }));
const ctxFor = (text: string) => {
  const p = bakery();
  return projectContext({ cast: p.cast, script: p.script, scenes: pick(p.scenes), text });
};
const P = { kind: "project" as const, id: "project" };
const settle = (text: string, ops: unknown[], summary = "It changes") => settleProject([{ summary, ops: ops as PatchOp[] }], ctxFor(text));

/** Applies the settled ops to the whole recorded project and checks the inverse restores it exactly. */
function applyAndUndo(ops: PatchOp[]) {
  const before = full();
  const { state, inverse } = applyProjectOps(before, ops);
  expect(applyProjectOps(state, inverse).state).toEqual(before);
  return state;
}

describe("turns: replies, questions, history", () => {
  it("knows a question from a request", () => {
    expect(isQuestion("why is she on the left?")).toBe(true);
    expect(isQuestion("What can I change here")).toBe(true);
    expect(isQuestion("can you make her taller?")).toBe(false);
    expect(isQuestion("give her a red scarf")).toBe(false);
  });

  it("a question gets a reply and no change (project scope)", async () => {
    const p = bakery();
    const provider = fakeProvider([JSON.stringify({ reply: "Rosa and the customers are in scene 2: the line is the queue outside her bakery." })]);
    const r = await note({ kind: "project" }, "who is in scene 2 and why?", p.cast, undefined, { provider }, { script: p.script, scenes: pick(p.scenes) });
    expect(r.kind).toBe("answer");
    expect(r.reply).toMatch(/Rosa and the customers/);
    expect(provider.calls).toHaveLength(1);
  });

  it("a question gets a reply and no change (character scope)", async () => {
    const p = bakery();
    const provider = fakeProvider([JSON.stringify({ reply: "You can change her apron, hair or what she holds." })]);
    const r = await note({ kind: "character", castId: "rosa" }, "what can I change here?", p.cast, undefined, { provider });
    expect(r.kind).toBe("answer");
    expect(r.reply).toMatch(/apron/);
  });

  it("a change without a reply gets one written from its summaries", async () => {
    const p = bakery();
    const provider = fakeProvider([JSON.stringify({ changes: [{ summary: "She is called Rosalind", ops: [{ target: { kind: "cast", id: "rosa" }, op: "replace", path: "/name", value: "Rosalind" }] }] })]);
    const r = await note({ kind: "project" }, "call her Rosalind", p.cast, undefined, { provider }, { script: p.script, scenes: pick(p.scenes) });
    expect(r.kind).toBe("changes");
    expect(r.reply).toBe("Done: she is called Rosalind.");
  });

  it("a follow-up sends the earlier turns and joins them to the replay key", async () => {
    const p = bakery();
    const history = [
      { role: "user" as const, text: "Give her a red scarf" },
      { role: "agent" as const, text: "I gave her a red scarf." },
    ];
    const provider = fakeProvider([JSON.stringify({ reply: "I made the scarf blue instead.", changes: [{ summary: "Her scarf is blue", ops: [{ target: { kind: "cast", id: "rosa" }, op: "replace", path: "/features", value: ["white apron", "grey bun", "blue scarf"] }] }] })]);
    const r = await note({ kind: "project" }, "undo that idea, make it blue instead", p.cast, undefined, { provider }, { script: p.script, scenes: pick(p.scenes), history });
    const user = provider.calls[0].messages.find((m) => m.role === "user")!.content;
    expect(user).toContain("Director: Give her a red scarf");
    expect(user).toContain("You: I gave her a red scarf.");
    expect(r.kind === "changes" && r.changes[0].ops[0].value).toEqual(["white apron", "grey bun", "blue scarf"]);
    expect(provider.calls[0].replayKey).toEqual(noteKey({ kind: "project" }, "undo that idea, make it blue instead", { script: p.script, history }));
    expect(noteKey({ kind: "character", castId: "rosa" }, "x")).not.toHaveProperty("history");
    expect(noteKey({ kind: "character", castId: "rosa" }, "x", { history })).toHaveProperty("history");
  });

  it("an invalid op is rejected and retried with the reason", async () => {
    const p = bakery();
    const bad = JSON.stringify({ reply: "I removed the cat.", changes: [{ summary: "The cat is gone", ops: [{ target: P, op: "remove", path: "/cast/cat" }] }] });
    const good = JSON.stringify({ reply: "I removed the old oven.", changes: [{ summary: "The old oven is gone", ops: [{ target: P, op: "remove", path: "/cast/old-oven" }] }] });
    const provider = fakeProvider([bad, good]);
    const r = await note({ kind: "project" }, "remove the old oven", p.cast, undefined, { provider }, { script: p.script, scenes: pick(p.scenes) });
    expect(provider.calls).toHaveLength(2);
    expect(provider.calls[1].messages.at(-1)!.content).toMatch(/cast item "cat" does not exist/);
    expect(r.kind).toBe("changes");
    expect(r.receipt.attempts).toBe(2);
  });
});

describe("project ops", () => {
  it("adds a character, named in an edited line; it arrives proposed, undrawn, described, mentioned", () => {
    const r = settle("add Milo, her apprentice", [
      { target: P, op: "add", path: "/cast/-", value: { name: "Milo", kind: "character", features: ["striped scarf", "fast hands", "red cap"], description: "Milo is Rosa's young apprentice." } },
      { target: P, op: "replace", path: "/scenes/scene-1/line", value: "Rosa and Milo open her bakery before sunrise." },
    ]);
    expect(r.errors).toEqual([]);
    const added = r.changes[0].ops[0].value as CastItem;
    expect(added).toMatchObject({ id: "milo", kind: "character", status: "proposed", description: "Milo is Rosa's young apprentice." });
    expect(added.spec).toBeUndefined();
    expect(added.features).not.toContain("fast hands");
    expect(r.changes[0].ops.at(-1)).toMatchObject({ target: P, op: "replace", path: "/script" });
    const state = applyAndUndo(r.changes[0].ops);
    const s1 = state.scenes.find((s) => s.id === "scene-1")!;
    expect(s1.mentions.map((m) => m.castId)).toEqual(["rosa", "milo", "bakery"]);
    expect(s1.status).toBe("empty");
    expect(s1.description).toBeUndefined();
    expect(state.script.startsWith("Rosa and Milo open her bakery before sunrise. A long line")).toBe(true);
  });

  it("refuses a new character no line names", () => {
    const r = settle("add Milo", [{ target: P, op: "add", path: "/cast/-", value: { name: "Milo", kind: "character", features: ["red cap"] } }]);
    expect(r.errors.join(" ")).toMatch(/no line names "Milo"/);
  });

  it("removes a prop: its mentions go, a staged scene that used it is cleared", () => {
    const r = settle("remove the new oven", [{ target: P, op: "remove", path: "/cast/new-oven" }]);
    expect(r.errors).toEqual([]);
    const state = applyAndUndo(r.changes[0].ops);
    expect(state.cast.some((c) => c.id === "new-oven")).toBe(false);
    const s4 = state.scenes.find((s) => s.id === "scene-4")!;
    expect(s4.mentions.some((m) => m.castId === "new-oven")).toBe(false);
    expect(s4).toMatchObject({ status: "empty", actors: [], clips: [] });
  });

  it("refuses a removal that leaves a scene with nobody, unless asked", () => {
    const ops = [{ target: P, op: "remove", path: "/cast/customers" }];
    expect(settle("remove the customers", ops).errors.join(" ")).toMatch(/scene scene-2: nobody would be in it/);
    expect(settle("remove the customers even if the street is empty", ops).errors).toEqual([]);
  });

  it("renames a character and edits the lines that name her", () => {
    const r = settle("call Rosa Maria", [
      { target: { kind: "cast", id: "rosa" }, op: "replace", path: "/name", value: "Maria" },
      { target: P, op: "replace", path: "/scenes/scene-1/line", value: "Maria opens her bakery before sunrise." },
      { target: P, op: "replace", path: "/scenes/scene-3/line", value: "Her old oven breaks and Maria looks worried." },
    ]);
    expect(r.errors).toEqual([]);
    const state = applyAndUndo(r.changes[0].ops);
    expect(state.cast.find((c) => c.id === "rosa")!.name).toBe("Maria");
    expect(state.scenes[0].mentions.filter((m) => m.castId === "rosa")).toEqual([{ castId: "rosa", start: 0, end: 5 }]);
    // "Her" carried over from the old line's mentions.
    expect(state.scenes[2].mentions.filter((m) => m.castId === "rosa").length).toBeGreaterThanOrEqual(1);
  });

  it("merges two characters: mentions move to the one kept", () => {
    const r = settle("the customers and the neighbours are the same people", [{ target: P, op: "remove", path: "/cast/neighbours", value: { into: "customers" } }]);
    expect(r.errors).toEqual([]);
    expect(r.changes[0].ops[0]).toEqual({ target: P, op: "remove", path: "/cast/neighbours", value: { into: "customers" } });
    const state = applyAndUndo(r.changes[0].ops);
    const s4 = state.scenes.find((s) => s.id === "scene-4")!;
    expect(s4.mentions.some((m) => m.castId === "customers")).toBe(true);
    expect(s4.status).toBe("empty");
  });

  it("changes a scene's place", () => {
    const r = settle("set the first scene on the street", [{ target: P, op: "replace", path: "/scenes/scene-1/place", value: "street" }]);
    expect(r.errors).toEqual([]);
    expect(applyAndUndo(r.changes[0].ops).scenes[0].place).toBe("street");
    expect(settle("x", [{ target: P, op: "replace", path: "/scenes/scene-1/place", value: "rosa" }]).errors.join(" ")).toMatch(/not a place/);
  });

  it("edits a line: mentions re-derived, scene needs animating again, script kept in step", () => {
    const r = settle("make the oven explode", [{ target: P, op: "replace", path: "/scenes/scene-3/line", value: "Her old oven explodes and Rosa looks worried." }]);
    expect(r.errors).toEqual([]);
    const state = applyAndUndo(r.changes[0].ops);
    const s3 = state.scenes[2];
    expect(s3.mentions.map((m) => m.castId)).toEqual(["old-oven", "rosa"]);
    expect(s3.status).toBe("empty");
    expect(state.script).toContain("Her old oven explodes");
  });

  it("splits a scene: the first part stays, the rest is a new scene after it", () => {
    const r = settle("split the last scene", [
      { target: P, op: "replace", path: "/scenes/scene-4/line", value: "The neighbours carry in a new oven." },
      { target: P, op: "add", path: "/scenes/-", value: { line: "Rosa and the neighbours cheer.", after: "scene-4" } },
    ]);
    expect(r.errors).toEqual([]);
    const state = applyAndUndo(r.changes[0].ops);
    expect(state.scenes.map((s) => s.id)).toEqual(["scene-1", "scene-2", "scene-3", "scene-4", "scene-5"]);
    expect(state.scenes[4]).toMatchObject({ line: "Rosa and the neighbours cheer.", place: "bakery", status: "empty" });
    expect(state.scenes[4].mentions.map((m) => m.castId)).toEqual(["rosa", "neighbours"]);
    expect(state.script.endsWith("The neighbours carry in a new oven. Rosa and the neighbours cheer.")).toBe(true);
    // A new scene that names nobody is sent back.
    const nobody = settle("split", [{ target: P, op: "add", path: "/scenes/-", value: { line: "Everyone cheers.", after: "scene-4" } }]);
    expect(nobody.errors.join(" ")).toMatch(/nobody would be in it/);
  });

  it("adds a place, at most three, and needs a scene set there", () => {
    const add = { target: P, op: "add", path: "/cast/-", value: { name: "Garden", kind: "place", features: ["apple tree", "picket fence"] } };
    const r = settle("set the queue in a garden", [add, { target: P, op: "replace", path: "/scenes/scene-2/place", value: "garden" }]);
    expect(r.errors).toEqual([]);
    expect(r.changes[0].ops[0].value).toMatchObject({ id: "garden", kind: "place", color: null, status: "proposed" });
    expect((r.changes[0].ops[0].value as CastItem).description).toBeTruthy();
    expect(applyAndUndo(r.changes[0].ops).scenes[1].place).toBe("garden");
    expect(settle("add a garden", [add]).errors.join(" ")).toMatch(/no scene set there/);
    const fourth = settle("two more places", [add, { ...add, value: { name: "Park", kind: "place", features: ["bench"] } }, { target: P, op: "replace", path: "/scenes/scene-2/place", value: "garden" }, { target: P, op: "replace", path: "/scenes/scene-3/place", value: "park" }]);
    expect(fourth.errors.join(" ")).toMatch(/at most 3 places/);
  });

  it("rejects ops outside the project paths and staging edits", () => {
    expect(settle("x", [{ target: { kind: "scene", id: "scene-1" }, op: "replace", path: "/duration", value: 6 }]).errors.join(" ")).toMatch(/project paths/);
    expect(settle("x", [{ target: P, op: "replace", path: "/scenes/scene-9/line", value: "A." }]).errors.join(" ")).toMatch(/does not exist/);
    expect(settle("x", [{ target: { kind: "cast", id: "rosa" }, op: "replace", path: "/id", value: "maria" }]).errors.join(" ")).toMatch(/may change/);
  });
});

describe("descriptions", () => {
  it("breakdown keeps the model's description and writes one when it is missing", async () => {
    const answer = {
      title: "Bakery",
      cast: [
        { id: "rosa", name: "Rosa", kind: "character", features: ["white apron", "grey bun"], description: "Runs the corner bakery and opens before sunrise. White apron, grey bun." },
        { id: "bakery", name: "Bakery", kind: "place", features: ["bread shelves"] },
      ],
      scenes: [{ place: "bakery", mentions: [{ castId: "rosa", phrase: "Rosa" }], set: {} }],
    };
    const r = await breakdown("Rosa opens her bakery.", { provider: fakeProvider([JSON.stringify(answer)]) });
    expect(r.cast.find((c) => c.id === "rosa")!.description).toBe("Runs the corner bakery and opens before sunrise. White apron, grey bun.");
    // The place had none: one retry asks for it, then the code fallback stands.
    expect(r.receipt.attempts).toBe(2);
    expect(r.cast.find((c) => c.id === "bakery")!.description).toBe("Where scene 1 is set. Bread shelves.");
  });

  it("breakdown sends back a description that starts with the name or quotes the script", async () => {
    const answer = (d: string) =>
      JSON.stringify({ title: "B", cast: [{ id: "rosa", name: "Rosa", kind: "character", features: ["white apron", "grey bun"], description: d }, { id: "bakery", name: "Bakery", kind: "place", features: ["bread shelves"], description: "Where the bread is baked. Bread shelves." }], scenes: [{ place: "bakery", mentions: [{ castId: "rosa", phrase: "Rosa" }], set: {} }] });
    const provider = fakeProvider([answer("Rosa opens her bakery."), answer("Opens the bakery each morning. White apron, grey bun.")]);
    const r = await breakdown("Rosa opens her bakery.", { provider });
    expect(provider.calls[1].messages.at(-1)!.content).toMatch(/must not start with its own name/);
    expect(r.cast[0].description).toBe("Opens the bakery each morning. White apron, grey bun.");
  });

  it("a replayed film keeps its recorded descriptions, with no live call", async () => {
    const p = bakery();
    const provider = createReplayProvider(path.join(process.cwd(), "fixtures", "replay-bakery"));
    const bd = await breakdown(p.script, { provider });
    expect(bd.cast.map((c) => c.description)).toEqual(p.cast.map((c) => c.description));
    const scene = { ...p.scenes[0], status: "animating" as const };
    delete scene.description;
    const out = await animate(scene, p.cast, p.script, 0, p.scenes.length, { provider });
    expect(out.scene.description).toBe(p.scenes[0].description);
  });

  it("animation takes the description from its own answer, else writes one by code", async () => {
    const p = bakery();
    const scene = { ...p.scenes[0], status: "animating" as const };
    const answer = (description?: string) => JSON.stringify({ beats: [{ kind: "action", seconds: 2, lineup: ["rosa"], acts: [{ who: "rosa", does: "cheer" }] }], ...(description ? { description } : {}) });
    const given = await animate(scene, p.cast, p.script, 0, 4, { provider: fakeProvider([answer("Rosa unlocks the door and cheers, glad to start.")]) });
    expect(given.scene.description).toBe("Rosa unlocks the door and cheers, glad to start.");
    expect(given.receipt.attempts).toBe(1);
    const missing = await animate(scene, p.cast, p.script, 0, 4, { provider: fakeProvider([answer()]) });
    expect(missing.receipt.attempts).toBe(2);
    expect(missing.scene.description).not.toBe(p.scenes[0].description);
    expect(missing.scene.description).toMatch(/^Rosa /);
  });

  it("a scene note that restages supplies the new description in its own answer", async () => {
    const p = bakery();
    const scene = p.scenes[0];
    const i = scene.clips.findIndex((c) => c.verb === "do");
    const answer = JSON.stringify({ reply: "I moved her cheer later.", description: "Rosa unlocks the bakery, waits, then cheers.", changes: [{ summary: "She cheers later", ops: [{ target: { kind: "scene", id: scene.id }, op: "replace", path: `/clips/${i}/t0`, value: scene.clips[i].t0 + 0.2 }] }] });
    const r = await note({ kind: "scene", sceneId: scene.id }, "cheer a bit later", p.cast, scene, { provider: fakeProvider([answer]) });
    expect(r.kind === "changes" && r.changes[0].ops.find((o) => o.path === "/description")?.value).toBe("Rosa unlocks the bakery, waits, then cheers.");
  });
});
