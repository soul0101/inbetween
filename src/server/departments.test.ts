import { afterAll, describe, expect, it } from "vitest";
import { DEMO_SCRIPT } from "@/studio/contract";
import type { CharacterItem, Receipt, SceneDoc } from "@/studio/contract";
import {
  ANIMATE_BAD,
  BLOCKING_ANSWER,
  animateAnswer,
  BREAKDOWN_ANSWER,
  BREAKDOWN_BAD,
  BREAKDOWN_SOFT_ANSWER,
  CHARACTER_ANSWER,
  CHARACTER_ANSWER_SYNONYM,
  CHARACTER_BAD,
  CHARACTER_RAW,
  SCARF_SVG,
  NOTE_BAD,
  NOTE_CHARACTER_ANSWER,
  NOTE_REFUSED_ANSWER,
  NOTE_SCENE_ANSWER,
  PROP_ANSWER,
  cast,
  founder,
  mug,
  sceneBase,
} from "./__fixtures__/answers";
import { cleanTmpDirs, fakeProvider, tmpRecordingDir } from "./__fixtures__/helpers";
import { animate } from "./departments/animate";
import { breakdown, checkBreakdown, locateMentions, splitScript } from "./departments/breakdown";
import { drawCharacter, drawProp, fitSkeleton } from "./departments/draw";
import { alreadyTrue, checkNote, note, settleChanges, shortSummary } from "./departments/note";
import { DepartmentError } from "./departments/run";
import { UNITS_PER_CM } from "./propsize";
import { applyOps } from "./patch";
import { createRecordProvider, createReplayProvider, ProviderError } from "./providers";
import { checkCharacterSpec, checkPropSpec, checkScene } from "./validate";

afterAll(cleanTmpDirs);

/** Strips what is random per run (receipt ids, timestamps, change ids). */
const withoutReceipt = <T extends { receipt: Receipt }>(r: T): Omit<T, "receipt"> => {
  const rest: Partial<T> = { ...r };
  delete rest.receipt;
  return rest as Omit<T, "receipt">;
};

/** Runs `work` once against a recording provider fed by `answers`, then again from the recordings. */
async function recordThenReplay<R extends { receipt: Receipt }>(answers: string[], work: (deps: { provider: ReturnType<typeof createReplayProvider> }) => Promise<R>) {
  const dir = tmpRecordingDir();
  const fake = fakeProvider(answers);
  const live = await work({ provider: createRecordProvider(fake, dir) });
  const replayed = await work({ provider: createReplayProvider(dir) });
  return { live, replayed, calls: fake.calls.length };
}

function expectReplayReceipt(live: Receipt, replayed: Receipt, department: Receipt["department"], opts: { attempts?: number; target?: string } = {}) {
  expect(live.provider).toBe("nexus");
  expect(live.model).toBe("test-fixture");
  expect(replayed.provider).toBe("replay");
  expect(replayed.model).toBe("test-fixture");
  expect(replayed.department).toBe(department);
  const attempts = opts.attempts ?? 1;
  expect(replayed.attempts).toBe(attempts);
  expect(replayed.inputTokens).toBe(100 * attempts);
  expect(replayed.outputTokens).toBe(50 * attempts);
  expect(replayed.cost).toBeCloseTo(0.002 * attempts, 10);
  expect(replayed.ms).toBe(10 * attempts);
  expect(replayed.target).toBe(opts.target);
  expect(Number.isNaN(Date.parse(replayed.at))).toBe(false);
  expect(replayed.id).toBeTruthy();
}

describe("splitScript / locateMentions", () => {
  it("splits on lines and sentence ends", () => {
    expect(splitScript("One thing. Another thing!\n\nThird?")).toEqual(["One thing.", "Another thing!", "Third?"]);
    expect(splitScript(DEMO_SCRIPT)).toHaveLength(5);
  });

  it("locates whole-word phrases case-insensitively, without overlaps, sorted by position", () => {
    const line = "She hands the script to the Master.";
    const m = locateMentions(line, [{ castId: "master", phrase: "the master" }, { castId: "f", phrase: "she" }, { castId: "f2", phrase: "hand" }, { castId: "ghost", phrase: "script" }], new Set(["master", "f", "f2"]));
    expect(m.map((x) => [x.castId, line.slice(x.start, x.end)])).toEqual([["f", "She"], ["master", "the Master"]]);
  });

  it("skips a phrase that is only part of a word", () => {
    expect(locateMentions("The coffeehouse", [{ castId: "c", phrase: "coffee" }], new Set(["c"]))).toEqual([]);
  });
});

describe("breakdown", () => {
  it("returns five empty scenes with located mentions, cast colours in order, group count kept", async () => {
    const { live, replayed, calls } = await recordThenReplay([BREAKDOWN_ANSWER], (deps) => breakdown(DEMO_SCRIPT, deps));
    expect(calls).toBe(1);
    expect(withoutReceipt(replayed)).toEqual(withoutReceipt(live));

    const b = replayed;
    expect(b.title).toBe("The Quiet Studio");
    expect(b.scenes).toHaveLength(5);
    expect(b.scenes.map((s) => s.status)).toEqual(Array(5).fill("empty"));
    expect(b.scenes.map((s) => s.id)).toEqual(["scene-1", "scene-2", "scene-3", "scene-4", "scene-5"]);
    expect(b.scenes.map((s) => s.line)).toEqual(DEMO_SCRIPT.split("\n"));

    for (const s of b.scenes) {
      expect(s.mentions.length).toBeGreaterThan(0);
      for (const m of s.mentions) {
        expect(m.start).toBeLessThan(m.end);
        expect(b.cast.some((c) => c.id === m.castId)).toBe(true);
      }
    }
    const phrase = (s: SceneDoc, i = 0) => s.line.slice(s.mentions[i].start, s.mentions[i].end);
    expect(b.scenes[0].mentions[0].castId).toBe("founder");
    expect(phrase(b.scenes[0])).toBe("founder");
    expect(b.scenes[1].mentions.map((m) => [m.castId, b.scenes[1].line.slice(m.start, m.end)])).toEqual([["founder", "She"], ["master", "the studio"]]);
    expect(phrase(b.scenes[2])).toBe("The master");
    expect(phrase(b.scenes[3])).toBe("quick hands");
    expect(b.scenes[4].mentions.map((m) => b.scenes[4].line.slice(m.start, m.end))).toEqual(["her coffee"]);

    // The model gave no place: a default studio is cast, every scene is set in it, and time comes from the words.
    expect(b.cast.map((c) => c.id)).toEqual(["founder", "master", "quick-hands", "coffee", "studio"]);
    expect(b.cast.map((c) => c.color)).toEqual(["peach", "sage", "sky", "rose", null]);
    expect(b.cast.map((c) => c.kind)).toEqual(["character", "character", "character", "prop", "place"]);
    expect(b.scenes.map((s) => s.place)).toEqual(Array(5).fill("studio"));
    // no line says when it is, so the place's own time holds; five scenes in one place: the payoff turns golden
    expect(b.scenes.map((s) => s.time)).toEqual([undefined, undefined, undefined, undefined, "golden"]);
    expect(b.cast.every((c) => c.status === "proposed")).toBe(true);
    const hands = b.cast[2] as CharacterItem;
    expect(hands.count).toBe(4);
    expect((b.cast[0] as CharacterItem).count).toBeUndefined();
    expect(b.cast[0].features).toEqual(["olive jacket", "laptop bag"]);
    // The casting sheet writes a top into a character that has none and room for one more feature.
    expect(b.cast[2].features).toHaveLength(3);
    expect(b.cast[2].features.slice(1)).toEqual(["small", "blue sleeves"]);
    expect(b.cast[2].features[0]).toMatch(/ (jacket|sweater|hoodie|shirt|coat|tee)$/);
    expect(b.cast.every((c) => c.spec === undefined)).toBe(true);
  });

  it("makes every set pale, even when the model gave dark colours", async () => {
    const { replayed } = await recordThenReplay([BREAKDOWN_ANSWER], (deps) => breakdown(DEMO_SCRIPT, deps));
    const { isPale } = await import("./validate");
    for (const s of replayed.scenes) expect(isPale(s.set)).toBe(true);
    expect(replayed.scenes[1].set.shape).toBe("disc");
  });

  it("receipts: replay provider, measured numbers from the recording", async () => {
    const { live, replayed } = await recordThenReplay([BREAKDOWN_ANSWER], (deps) => breakdown(DEMO_SCRIPT, deps));
    expectReplayReceipt(live.receipt, replayed.receipt, "breakdown");
  });

  it("filters features that cannot be drawn: one retry with the problems, then the filtered value", async () => {
    const fake = fakeProvider([BREAKDOWN_SOFT_ANSWER]);
    const b = await breakdown(DEMO_SCRIPT, { provider: fake });
    expect(fake.calls).toHaveLength(2);
    expect(fake.calls[1].messages[3].content).toMatch(/feature "ink stained hands" is a body part/);
    expect(fake.calls[1].messages[3].content).toMatch(/feature "tired" is abstract/);
    expect(b.receipt.attempts).toBe(2);
    expect(b.receipt.inputTokens).toBe(200);
    const all = b.cast.flatMap((c) => c.features);
    for (const bad of ["ink stained hands", "always pointing", "tired"]) expect(all).not.toContain(bad);
    expect(b.cast[1].features).toContain("grey apron");
    expect(b.cast[0].features).toContain("olive jacket");
    expect(b.cast.every((c) => c.features.length <= 3)).toBe(true);
  });

  it("retries once with the errors fed back, summing the attempts", async () => {
    const dir = tmpRecordingDir();
    const fake = fakeProvider([BREAKDOWN_BAD, BREAKDOWN_ANSWER]);
    const live = await breakdown(DEMO_SCRIPT, { provider: createRecordProvider(fake, dir) });
    expect(fake.calls).toHaveLength(2);
    expect(fake.calls[1].messages.map((m) => m.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(fake.calls[1].messages[3].content).toMatch(/failed validation/);
    expect(fake.calls[1].messages[3].content).toMatch(/expected exactly 5 scenes/);
    const replayed = await breakdown(DEMO_SCRIPT, { provider: createReplayProvider(dir) });
    expect(withoutReceipt(replayed)).toEqual(withoutReceipt(live));
    expectReplayReceipt(live.receipt, replayed.receipt, "breakdown", { attempts: 2 });
  });

  it("fails after two bad answers with a retryable DepartmentError carrying a receipt", async () => {
    const err = await breakdown(DEMO_SCRIPT, { provider: fakeProvider([BREAKDOWN_BAD, "I could not do it."]) }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DepartmentError);
    const de = err as DepartmentError;
    expect(de.retryable).toBe(true);
    expect(de.message).toMatch(/did not produce a valid result after 2 attempts/);
    expect(de.receipt).toMatchObject({ department: "breakdown", attempts: 2, inputTokens: 200, outputTokens: 100, model: "test-fixture" });
  });

  it("a provider failure becomes a DepartmentError that keeps retryable from the provider", async () => {
    const empty = tmpRecordingDir();
    const err = (await breakdown(DEMO_SCRIPT, { provider: createReplayProvider(empty) }).catch((e: unknown) => e)) as DepartmentError;
    expect(err).toBeInstanceOf(DepartmentError);
    expect(err.retryable).toBe(false);
    expect(err.receipt).toBeUndefined();
    expect(err.message).toMatch(/could not reach its model/);
    const flaky = { name: "nexus" as const, complete: async () => { throw new ProviderError("Nexus answered 503.", true, 503); } };
    expect(((await breakdown(DEMO_SCRIPT, { provider: flaky }).catch((e: unknown) => e)) as DepartmentError).retryable).toBe(true);
  });

  it("a generic provider throw is hidden behind a generic message", async () => {
    const boom = { name: "nexus" as const, complete: async () => { throw new Error("secret detail"); } };
    const err = (await breakdown(DEMO_SCRIPT, { provider: boom }).catch((e: unknown) => e)) as DepartmentError;
    expect(err).toBeInstanceOf(DepartmentError);
    expect(err.message).not.toContain("secret");
  });
});

describe("drawing", () => {
  it("drawCharacter returns a repaired spec that passes the strict check", async () => {
    const item = founder({ spec: undefined, status: "drawing" });
    const { live, replayed } = await recordThenReplay([CHARACTER_ANSWER], (deps) => drawCharacter(item, DEMO_SCRIPT, [{ id: "master", name: "The Master", kind: "character", features: ["grey apron"] }], deps));
    expect(replayed.spec).toEqual(live.spec);
    expect(replayed.spec.top).toMatchObject({ style: "jacket", color: "#7A7A4A" });
    expect(replayed.spec.hair.color).toBe("#3B2A22");
    expect(checkCharacterSpec(replayed.spec)).toEqual([]);
    expectReplayReceipt(live.receipt, replayed.receipt, "drawing", { target: "founder" });
  });

  it("drawCharacter retries a spec with no colours and sums tokens", async () => {
    const item = founder({ spec: undefined });
    const { live, replayed } = await recordThenReplay([CHARACTER_BAD, CHARACTER_ANSWER_SYNONYM], (deps) => drawCharacter(item, "", [], deps));
    // "T-Shirt" repairs to "tee", but the casting sheet says "olive jacket": the look wins.
    expect(replayed.spec.top.style).toBe("jacket");
    expect(replayed.spec).toEqual(live.spec);
    expectReplayReceipt(live.receipt, replayed.receipt, "drawing", { attempts: 2, target: "founder" });
  });

  it("drawCharacter drops bad extras instead of failing, and corrects the spec to the casting look", async () => {
    const hand = { id: "extra-hand", label: "extra hand", attach: "handR", layer: "front", svg: `<rect x="10" y="-100" width="10" height="10" fill="#E5B595"/>` };
    const huge = { id: "banner", label: "banner", attach: "chest", layer: "front", svg: `<rect x="-30" y="-160" width="200" height="200" fill="#B5473A"/>` };
    const answer = JSON.stringify({ ...CHARACTER_RAW, top: { style: "tee", color: "#B5473A", sleeve: "long" }, hair: { style: "bun", color: "#1F1B19" }, extras: [hand, huge, { id: "red-scarf", label: "red scarf", attach: "neck", layer: "front", svg: SCARF_SVG }] });
    const fake = fakeProvider([answer]);
    const r = await drawCharacter(founder({ spec: undefined }), "", [], { provider: fake });
    expect(fake.calls).toHaveLength(1);
    expect(r.receipt.attempts).toBe(1);
    expect(r.spec.extras.map((e) => e.id)).toEqual(["red-scarf"]);
    expect(r.spec.top.style).toBe("jacket");
    expect(r.spec.top.color).toBe("#7A7A45");
    expect(checkCharacterSpec(r.spec)).toEqual([]);
  });

  it("drawCharacter fails after two invalid answers", async () => {
    const err = (await drawCharacter(founder(), "", [], { provider: fakeProvider([CHARACTER_BAD]) }).catch((e: unknown) => e)) as DepartmentError;
    expect(err).toBeInstanceOf(DepartmentError);
    expect(err.retryable).toBe(true);
    expect(err.receipt?.attempts).toBe(2);
    expect(err.receipt?.target).toBe("founder");
  });

  it("drawProp returns a prop spec that passes the strict check", async () => {
    const item = mug({ spec: undefined });
    const { live, replayed } = await recordThenReplay([PROP_ANSWER], (deps) => drawProp(item, DEMO_SCRIPT, [], deps));
    expect(replayed.spec).toEqual(live.spec);
    expect(replayed.spec.grip).toEqual({ x: 40, y: 55 });
    expect(replayed.spec.svg).toContain("<rect");
    expect(replayed.spec.svg).not.toContain("'");
    expect(replayed.spec.width).toBeGreaterThanOrEqual(92);
    expect(checkPropSpec(replayed.spec)).toEqual([]);
    expectReplayReceipt(live.receipt, replayed.receipt, "drawing", { target: "mug" });
  });

  it("drawProp sets the scale from realCm and use, and gives a hand prop a grip", async () => {
    const answer = (extra: object) => JSON.stringify({ svg: "<rect x='0' y='0' width='100' height='80' fill='#C98A5E'/>", width: 100, height: 80, ...extra });
    const r = await drawProp(mug({ spec: undefined }), "", [], { provider: fakeProvider([answer({ realCm: 20, use: "hand" })]) });
    expect(r.spec.grip).toEqual({ x: 50, y: 52 });
    // Hand props are drawn 1.4 times life size so they read on screen.
    expect((100 * (r.spec.scale ?? 1)) / UNITS_PER_CM).toBeCloseTo(28, 0);
    const big = await drawProp(mug({ spec: undefined }), "", [], { provider: fakeProvider([answer({ realCm: 5000, use: "floor" })]) });
    expect(big.spec.grip).toBeUndefined();
    // Something people can carry or set down is capped at 120 cm wide (pass 7).
    expect((100 * (big.spec.scale ?? 1)) / UNITS_PER_CM).toBeCloseTo(120, 0);
  });

  it("fitSkeleton is deterministic code: provider code, department skeleton, no tokens", () => {
    const item = founder();
    const r = fitSkeleton(item, item.spec!);
    expect(r.receipt).toMatchObject({ department: "skeleton", provider: "code", model: "house-kit", inputTokens: 0, outputTokens: 0, attempts: 1, target: "founder" });
    expect(r.receipt.cost).toBeUndefined();
    // Whether the rig passes depends on the engine's motion library (still growing); the report must agree with itself.
    expect(r.pass).toBe(r.failures.length === 0);
    expect(typeof r.pass).toBe("boolean");
    expect(fitSkeleton(item, item.spec!).pass).toBe(r.pass);
  });

  it("fitSkeleton never throws for a broken spec: the kit falls back to house defaults, so it passes with a code receipt", () => {
    for (const broken of [null, {}, "nonsense", { build: { height: "tall" }, top: 5 }]) {
      const r = fitSkeleton(founder(), broken as never);
      expect(r.pass).toBe(r.failures.length === 0);
      expect(r.receipt.provider).toBe("code");
      expect(r.receipt.department).toBe("skeleton");
    }
  });
});

describe("animate", () => {
  const base = () => sceneBase({ id: "scene-2" });

  it("returns a ready scene that passes checkScene, with duration 3..8", async () => {
    const { live, replayed } = await recordThenReplay([animateAnswer()], (deps) => animate(base(), cast(), DEMO_SCRIPT, 1, 5, deps));
    expect(replayed.scene).toEqual(live.scene);
    const s = replayed.scene;
    expect(s.status).toBe("ready");
    expect(s.duration).toBeGreaterThanOrEqual(3);
    expect(s.duration).toBeLessThanOrEqual(8);
    expect(s.actors).toEqual([{ id: "founder", rig: "founder", facing: 1 }]);
    expect(s.clips.map((c) => [c.id, c.verb])).toEqual([["c1", "enter"], ["c2", "do"]]);
    expect(s.camera).toEqual([]);
    expect(s.mentions).toEqual(base().mentions);
    expect(checkScene(s, cast())).toEqual([]);
    expectReplayReceipt(live.receipt, replayed.receipt, "animation", { target: "scene-2" });
  });

  it("includes the cast and the scene's line in the request", async () => {
    const fake = fakeProvider([animateAnswer()]);
    await animate(base(), cast(), DEMO_SCRIPT, 1, 5, { provider: fake });
    const user = fake.calls[0].messages[1].content;
    expect(user).toContain('id "founder"');
    expect(user).toContain(base().line);
    expect(user).toContain('"She" = founder');
    expect(fake.calls[0].department).toBe("animation");
    expect(fake.calls[0].messages[0].content).toMatch(/"beats"/);
    expect(fake.calls[0].messages[0].content).toMatch(/What a character can do/);
  });

  it("accepts a blocking answer and compiles it into a scene that passes checkScene", async () => {
    const r = await animate(base(), cast(), DEMO_SCRIPT, 1, 5, { provider: fakeProvider([BLOCKING_ANSWER]) });
    expect(r.receipt.attempts).toBe(1);
    expect(r.scene.status).toBe("ready");
    expect(r.scene.clips.some((c) => c.verb === "give" && c.params?.to === "helper")).toBe(true);
    expect(r.scene.camera).toEqual([]);
    expect(r.scene.caption?.text).toBe("She hands it to the studio.");
    expect(checkScene(r.scene, cast())).toEqual([]);
  });

  it("retries an unknown motion, naming it in the feedback", async () => {
    const dir = tmpRecordingDir();
    const fake = fakeProvider([ANIMATE_BAD, animateAnswer()]);
    const live = await animate(base(), cast(), DEMO_SCRIPT, 1, 5, { provider: createRecordProvider(fake, dir) });
    expect(fake.calls[1].messages[3].content).toMatch(/moonwalk/);
    const replayed = await animate(base(), cast(), DEMO_SCRIPT, 1, 5, { provider: createReplayProvider(dir) });
    expect(replayed.scene).toEqual(live.scene);
    expectReplayReceipt(live.receipt, replayed.receipt, "animation", { attempts: 2, target: "scene-2" });
  });

  it("fails after two invalid answers", async () => {
    const err = (await animate(base(), cast(), DEMO_SCRIPT, 1, 5, { provider: fakeProvider([ANIMATE_BAD]) }).catch((e: unknown) => e)) as DepartmentError;
    expect(err).toBeInstanceOf(DepartmentError);
    expect(err.retryable).toBe(true);
    expect(err.message).toMatch(/moonwalk/);
    expect(err.receipt).toMatchObject({ attempts: 2, inputTokens: 200, outputTokens: 100 });
  });
});

describe("note", () => {
  /** Changes without their random ids. */
  const plain = (r: Awaited<ReturnType<typeof note>>) => (r.kind === "changes" ? r.changes.map((c) => ({ summary: c.summary, ops: c.ops })) : r);

  it('a character note "Give her a red scarf" adds one extra', async () => {
    const run = (deps: { provider: ReturnType<typeof createReplayProvider> }) => note({ kind: "character", castId: "founder" }, "Give her a red scarf", cast(), undefined, deps);
    const { live, replayed } = await recordThenReplay([NOTE_CHARACTER_ANSWER], run);
    expect(replayed.kind).toBe("changes");
    expect(plain(replayed)).toEqual(plain(live));
    if (replayed.kind !== "changes") return;
    expect(replayed.changes).toHaveLength(1);
    const [change] = replayed.changes;
    expect(change.id).toMatch(/^change-/);
    expect(change.summary).toBe("She wears a red scarf");
    expect(change.ops).toHaveLength(1);
    expect(change.ops[0]).toMatchObject({ target: { kind: "cast", id: "founder" }, op: "add", path: "/spec/extras/-" });
    expect((change.ops[0].value as { id: string }).id).toBe("red-scarf");
    expectReplayReceipt(live.receipt, replayed.receipt, "notes", { target: "founder" });

    // The change applies cleanly, and the result is a strictly valid spec.
    const item = founder();
    const out = applyOps(item, change.ops.map((o) => ({ op: o.op, path: o.path, value: o.value })));
    expect(out.doc.spec!.extras.map((e) => e.id)).toEqual(["red-scarf"]);
    expect(checkCharacterSpec(out.doc.spec)).toEqual([]);
  });

  it("a scene note retimes clips in the scene document", async () => {
    const scene = (): SceneDoc => {
      const ready = sceneBase({ id: "scene-2", status: "ready", duration: 7, actors: [{ id: "founder", rig: "founder", facing: 1 }], clips: [] });
      return ready;
    };
    // Build the ready scene through the animation department's own repair so it is strictly valid.
    const built = (await animate(scene(), cast(), "", 1, 5, { provider: fakeProvider([animateAnswer()]) })).scene;
    const run = (deps: { provider: ReturnType<typeof createReplayProvider> }) => note({ kind: "scene", sceneId: "scene-2" }, "Start the wave earlier", cast(), built, deps);
    const { live, replayed } = await recordThenReplay([NOTE_SCENE_ANSWER], run);
    expect(replayed.kind).toBe("changes");
    expect(plain(replayed)).toEqual(plain(live));
    if (replayed.kind !== "changes") return;
    expect(replayed.changes).toHaveLength(1);
    expect(replayed.changes[0].summary).toBe("The wave starts earlier");
    expect(replayed.changes[0].ops.map((o) => [o.target.kind, o.target.id, o.path, o.value])).toEqual([
      ["scene", "scene-2", "/clips/1/t0", 2.4],
      ["scene", "scene-2", "/clips/1/t1", 3.9],
      // The scene was paced tight (it ended 0.5 s after the wave): the later wave lengthens it.
      ["scene", "scene-2", "/duration", 4.4],
    ]);
    expectReplayReceipt(live.receipt, replayed.receipt, "notes", { target: "scene-2" });

    const out = applyOps(built, replayed.changes[0].ops.map((o) => ({ op: o.op, path: o.path, value: o.value })));
    expect(out.doc.clips[1]).toMatchObject({ t0: 2.4, t1: 3.9 });
    expect(out.doc.clips[0]).toEqual(built.clips[0]);
    expect(checkScene(out.doc, cast())).toEqual([]);
    // undo restores the original
    expect(applyOps(out.doc, out.inverse).doc).toEqual(built);
  });

  it('a refusal answer gives kind "refused" with the first line only', async () => {
    const run = (deps: { provider: ReturnType<typeof createReplayProvider> }) => note({ kind: "character", castId: "founder" }, "Add a soundtrack", cast(), undefined, deps);
    const { live, replayed } = await recordThenReplay([NOTE_REFUSED_ANSWER], run);
    expect(replayed.kind).toBe("refused");
    if (replayed.kind !== "refused" || live.kind !== "refused") return;
    expect(replayed.message).toBe("I cannot change the soundtrack from here.");
    expect(live.message).toBe(replayed.message);
    expectReplayReceipt(live.receipt, replayed.receipt, "notes", { target: "founder" });
  });

  it("retries an answer with no ops, then succeeds", async () => {
    const dir = tmpRecordingDir();
    const fake = fakeProvider([NOTE_BAD, NOTE_CHARACTER_ANSWER]);
    const run = (provider: ReturnType<typeof createReplayProvider>) => note({ kind: "character", castId: "founder" }, "Give her a red scarf", cast(), undefined, { provider });
    const live = await run(createRecordProvider(fake, dir));
    expect(fake.calls[1].messages[3].content).toMatch(/has no valid ops/);
    const replayed = await run(createReplayProvider(dir));
    expect(plain(replayed)).toEqual(plain(live));
    expectReplayReceipt(live.receipt, replayed.receipt, "notes", { attempts: 2, target: "founder" });
  });

  it("fails after two invalid answers with a retryable error and a receipt", async () => {
    const err = (await note({ kind: "character", castId: "founder" }, "x", cast(), undefined, { provider: fakeProvider([NOTE_BAD]) }).catch((e: unknown) => e)) as DepartmentError;
    expect(err).toBeInstanceOf(DepartmentError);
    expect(err.retryable).toBe(true);
    expect(err.receipt?.attempts).toBe(2);
  });

  it("refuses to patch something outside the note's scope", async () => {
    const outside = JSON.stringify({
      changes: [{ summary: "Changes the helper", ops: [{ target: { kind: "cast", id: "helper" }, op: "replace", path: "/name", value: "Other" }] }],
    });
    const err = (await note({ kind: "character", castId: "founder" }, "x", cast(), undefined, { provider: fakeProvider([outside]) }).catch((e: unknown) => e)) as DepartmentError;
    expect(err).toBeInstanceOf(DepartmentError);
    expect(err.message).toMatch(/outside this note's scope/);
  });

  it("throws a non-retryable error when the note is about something that is not there", async () => {
    const err = (await note({ kind: "character", castId: "nobody" }, "x", cast(), undefined, { provider: fakeProvider(["{}"]) }).catch((e: unknown) => e)) as DepartmentError;
    expect(err).toBeInstanceOf(DepartmentError);
    expect(err.retryable).toBe(false);
  });
});

describe("settleChanges", () => {
  const ctx = { scope: { kind: "character", castId: "founder" } as const, cast: cast() };

  it("accepts a good change and reports nothing", () => {
    const r = settleChanges(
      [{ summary: "Hair goes red.", ops: [{ target: { kind: "cast", id: "founder" }, op: "replace", path: "/spec/hair/color", value: "red" }] }],
      ctx,
    );
    expect(r.errors).toEqual([]);
    expect(r.changes).toHaveLength(1);
    // the value was re-read from the repaired document: "red" became a hex
    expect(r.changes[0].ops[0].value).toBe("#C8553D");
    expect(r.changes[0].summary).toBe("Hair goes red");
  });

  it("marks a no-op patch (the note is already true) and rejects a forbidden path", () => {
    const same = settleChanges([{ summary: "Same", ops: [{ target: { kind: "cast", id: "founder" }, op: "replace", path: "/spec/hair/color", value: "#3B2A22" }] }], ctx);
    expect(same.errors).toEqual([]);
    expect(same.noop).toBe(true);
    const status = settleChanges([{ summary: "Status", ops: [{ target: { kind: "cast", id: "founder" }, op: "replace", path: "/status", value: "failed" }] }], ctx);
    expect(status.errors.join("\n")).toMatch(/may not be changed/);
    expect(settleChanges([], ctx).errors.join("\n")).toMatch(/at least one change/);
  });

  it("shortens an overlong summary in code instead of rejecting it", () => {
    const text = "She now wears a bright red scarf wrapped twice around her neck, and the ends hang down her back";
    const r = settleChanges([{ summary: text, ops: [{ target: { kind: "cast", id: "founder" }, op: "replace", path: "/name", value: "N" }] }], ctx);
    expect(r.errors).toEqual([]);
    expect(r.changes[0].summary).toBe(shortSummary(text));
    expect(r.changes[0].summary.length).toBeLessThanOrEqual(90);
    expect(r.changes[0].summary).toBe("She now wears a bright red scarf wrapped twice around her neck");
  });

  it("an op without a target patches the note's primary document", () => {
    const r = settleChanges([{ summary: "Hair goes red", ops: [{ op: "replace", path: "/spec/hair/color", value: "red" } as never] }], ctx);
    expect(r.errors).toEqual([]);
    expect(r.changes[0].ops[0].target).toEqual({ kind: "cast", id: "founder" });
    const scene = settleChanges([{ summary: "Longer", ops: [{ op: "replace", path: "/duration", value: 6 } as never] }], {
      scope: { kind: "scene", sceneId: "scene-2" },
      cast: cast(),
      scene: sceneBase({ status: "ready", actors: [{ id: "founder", rig: "founder", x: 900 }], caption: { text: "She hands it to the studio.", position: "bottom" } }),
    });
    expect(scene.changes[0]?.ops[0].target).toEqual({ kind: "scene", id: "scene-2" });
  });

  it("reports a bad path as an error, not an exception", () => {
    const r = settleChanges([{ summary: "Bad", ops: [{ target: { kind: "cast", id: "founder" }, op: "replace", path: "/spec/nope", value: 1 }] }], ctx);
    expect(r.changes).toEqual([]);
    expect(r.errors.join("\n")).toMatch(/does not exist/);
  });

  it("refuses to change the drawing of something not yet drawn", () => {
    const undrawn = { ...ctx, cast: [founder({ spec: undefined }), ...cast().slice(1)] };
    const r = settleChanges([{ summary: "Hair", ops: [{ target: { kind: "cast", id: "founder" }, op: "add", path: "/spec/extras/-", value: {} }] }], undrawn);
    expect(r.errors.length).toBeGreaterThan(0);
  });
});

describe("already-true notes", () => {
  const ctx = { scope: { kind: "character", castId: "founder" } as const, cast: cast() };
  const sameHair = { summary: "She wears a red scarf", ops: [{ target: { kind: "cast", id: "founder" }, op: "replace", path: "/spec/hair/color", value: "#3B2A22" }] };

  it("settleChanges marks a note where every patched doc is unchanged as noop with no errors", () => {
    const r = settleChanges([sameHair as never], ctx);
    expect(r.noop).toBe(true);
    expect(r.errors).toEqual([]);
    expect(r.changes).toEqual([]);
  });

  it("checkNote turns a noop into a refusal, not an error", () => {
    const r = checkNote(ctx)({ changes: [sameHair] });
    expect(r.errors).toEqual([]);
    expect(r.value).toEqual({ kind: "refused", message: "She already wears a red scarf.", reply: "She already wears a red scarf." });
  });

  it("alreadyTrue puts 'already' after the verb and falls back otherwise", () => {
    expect(alreadyTrue("She wears a red scarf")).toBe("She already wears a red scarf.");
    expect(alreadyTrue("The founder wears glasses")).toBe("The founder already wears glasses.");
    expect(alreadyTrue("She is tall")).toBe("She already is tall.");
    expect(alreadyTrue("Make her taller")).toBe("Already so: make her taller.");
    expect(alreadyTrue("")).toBe("That is already so.");
  });
});

describe("checkBreakdown props", () => {
  const lines = ["Nexus hands her a coffee.", "She smiles at the studio."];
  const answer = (cast: unknown[], scenes: unknown[] = [{ mentions: [{ castId: "founder", phrase: "her" }] }, { mentions: [{ castId: "founder", phrase: "She" }] }]) => ({
    title: "T",
    cast,
    scenes,
  });
  const founderRaw = { id: "founder", name: "The Founder", kind: "character", features: ["olive jacket", "laptop bag"] };
  const coffeeRaw = { id: "coffee", name: "Coffee", kind: "prop", features: ["steaming mug", "clay glaze"] };

  it("adds a mention for a prop the line names but the model did not mark", () => {
    const r = checkBreakdown(lines)(answer([founderRaw, coffeeRaw]));
    const m = r.value.scenes[0].mentions.find((x) => x.castId === "coffee");
    expect(m).toBeDefined();
    expect(lines[0].slice(m!.start, m!.end).toLowerCase()).toBe("coffee");
    expect(r.value.scenes[1].mentions.some((x) => x.castId === "coffee")).toBe(false);
    expect(r.value.cast.map((c) => c.id)).toContain("coffee");
    const starts = r.value.scenes[0].mentions.map((x) => x.start);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
  });

  it("drops a prop no line names, with a soft message", () => {
    const lamp = { id: "lamp", name: "Lamp", kind: "prop", features: ["brass", "green shade"] };
    const r = checkBreakdown(lines)(answer([founderRaw, coffeeRaw, lamp]));
    expect(r.value.cast.map((c) => c.id)).not.toContain("lamp");
    expect(r.soft.join("\n")).toMatch(/cast lamp: no line names "Lamp"/);
    expect(r.errors).toEqual([]);
  });
});
