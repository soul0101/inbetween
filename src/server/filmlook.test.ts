/**
 * Film look v5 on the server: places in the breakdown and the drawing department, acting faces,
 * speech, the foreground row, reading-time durations, notes on a place, and the wire schemas.
 */
import { describe, expect, it } from "vitest";
import type { CastItem, PlaceItem, SceneDoc } from "@/studio/contract";
import { cast, founder, helper, mug, sceneBase } from "./__fixtures__/answers";
import { fakeProvider } from "./__fixtures__/helpers";
import { EMOTE_MIN, EMOTE_SECONDS, FORE_MIN_BODIES, FORE_X, compileBlocking } from "./blocking";
import { checkAnimation } from "./departments/animate";
import { MAX_PLACES, checkBreakdown } from "./departments/breakdown";
import { checkDrawnPlace, drawPlace } from "./departments/draw";
import { settleChanges } from "./departments/note";
import { AUDIENCE, EMOTIONS, MOTION_FACE, emotionOf, lineFeeling, speaks } from "./faces";
import { defaultPlace, placeProblems } from "./places";
import { castItemSchema, placeSpecSchema, sceneActorSchema, sceneDocSchema } from "./schemas";
import { READ_LEAD, READ_WPS, SCENE_MAX, STAGE_X, readSeconds, repairScene } from "./validate";

const TOPS = ["#B5473A", "#5B7FA6", "#7A7A4A"];
const placeItem = (over: Partial<PlaceItem> = {}): PlaceItem => ({ id: "studio", name: "Studio", kind: "place", features: ["warm light"], color: null, status: "ready", spec: defaultPlace({ name: "Studio", features: [] }, TOPS), ...over });

/* ------------------------------- breakdown ------------------------------- */

describe("breakdown: places", () => {
  const LINES = ["She walks into the studio.", "A market buzzes at night.", "Back in the studio at dawn.", "The street is empty."];
  const person = { id: "founder", name: "The Founder", kind: "character", features: ["olive jacket", "laptop bag"] };
  const place = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: id.toUpperCase(), kind: "place", features: ["warm light"], ...extra });
  const scene = (placeId: string | undefined, extra: Record<string, unknown> = {}) => ({ mentions: [{ castId: "founder", phrase: "She" }], ...(placeId ? { place: placeId } : {}), ...extra });
  const check = (json: unknown) => checkBreakdown(LINES)(json);

  it("parses places as cast items of kind place, with no colour, and sets each scene in its place", () => {
    const r = check({ title: "T", cast: [person, place("studio"), place("market")], scenes: [scene("studio"), scene("market"), scene("studio"), scene("market")] });
    expect(r.errors).toEqual([]);
    const places = r.value.cast.filter((c) => c.kind === "place");
    expect(places.map((p) => p.id)).toEqual(["studio", "market"]);
    for (const p of places) expect(p).toMatchObject({ kind: "place", color: null, status: "proposed" });
    expect(r.value.cast.find((c) => c.id === "founder")!.color).toBe("peach");
    expect(r.value.scenes.map((s) => s.place)).toEqual(["studio", "market", "studio", "market"]);
  });

  it("keeps at most 3 places: extras are merged into the first and their scenes remapped", () => {
    expect(MAX_PLACES).toBe(3);
    const r = check({ title: "T", cast: [person, place("a"), place("b"), place("c"), place("d")], scenes: [scene("a"), scene("b"), scene("c"), scene("d")] });
    expect(r.value.cast.filter((c) => c.kind === "place").map((c) => c.id)).toEqual(["a", "b", "c"]);
    expect(r.value.scenes.map((s) => s.place)).toEqual(["a", "b", "c", "a"]);
    expect(r.soft.join("\n")).toMatch(/at most 3 places; scenes there use a/);
  });

  it("a scene without a place inherits the previous scene's; the first falls to the first place", () => {
    const r = check({ title: "T", cast: [person, place("studio"), place("market")], scenes: [scene(undefined), scene("market"), scene(undefined), scene(undefined)] });
    expect(r.value.scenes.map((s) => s.place)).toEqual(["studio", "market", "market", "market"]);
    expect(r.soft).toEqual([]);
  });

  it("an unknown scene.place gives a soft message and the previous place", () => {
    const r = check({ title: "T", cast: [person, place("studio")], scenes: [scene("studio"), scene("nowhere"), scene(undefined), scene(undefined)] });
    expect(r.errors).toEqual([]);
    expect(r.soft.join("\n")).toMatch(/scenes\.1\.place: "nowhere" is not a place in the cast/);
    expect(r.value.scenes.map((s) => s.place)).toEqual(["studio", "studio", "studio", "studio"]);
  });

  it("matches a place by its name when the model wrote the name for the id", () => {
    const r = check({ title: "T", cast: [person, place("old-market", { name: "Old Market" })], scenes: [scene("Old Market"), scene("old-market"), scene(undefined), scene(undefined)] });
    expect(r.soft).toEqual([]);
    expect(r.value.scenes.map((s) => s.place)).toEqual(["old-market", "old-market", "old-market", "old-market"]);
  });

  it("sets a scene's time only when its line says when it is (a valid model time refines the words)", () => {
    const r = check({ title: "T", cast: [person, place("studio")], scenes: [scene("studio", { time: "dusk" }), scene("studio", { time: "teatime" }), scene("studio", { time: "golden" }), scene("studio", { time: "golden" })] });
    // no time words: the place's time holds; words: an invalid model time falls back to them, a valid one refines them
    expect(r.value.scenes.map((s) => s.time)).toEqual([undefined, "night", "golden", undefined]);
  });

  it("adds a default studio when the model gives no place, and does not count places as cast", () => {
    const r = check({ title: "T", cast: [person], scenes: [scene(undefined), scene(undefined), scene(undefined), scene(undefined)] });
    expect(r.value.cast.filter((c) => c.kind === "place")).toEqual([expect.objectContaining({ id: "studio", name: "Studio", color: null })]);
    expect(r.value.scenes.every((s) => s.place === "studio")).toBe(true);
    const many = check({
      title: "T",
      cast: [person, ...["a", "b", "c", "d", "e"].map((id) => ({ ...person, id, name: id })), place("studio"), place("market"), place("park")],
      scenes: [scene("studio"), scene("market"), scene("park"), scene("park")],
    });
    expect(many.errors.join("\n")).not.toMatch(/at most 5 characters/);
  });

  it("does not use a place as a drawing feature check: place features are kept as written", () => {
    const r = check({ title: "T", cast: [person, place("studio", { features: ["big tall window", "warm lamp light", "wooden floor"] })], scenes: [scene("studio"), scene("studio"), scene("studio"), scene("studio")] });
    expect(r.value.cast.find((c) => c.id === "studio")!.features).toEqual(["big tall window", "warm lamp light", "wooden floor"]);
    expect(r.soft).toEqual([]);
  });
});

/* ---------------------------- drawing a place ---------------------------- */

describe("checkDrawnPlace", () => {
  const item = { name: "Studio", features: ["warm light"] };
  const usable = {
    kind: "interior",
    time: "dusk",
    wall: { color: "#8FB0A8", pattern: "plain", accent: "#6F928A" },
    ground: { color: "#A8784E", pattern: "boards" },
    view: "city",
    pieces: [{ kind: "window", plane: "wall", x: 270, y: 330 }, { kind: "bookcase", plane: "floor", x: 200 }, { kind: "desk", plane: "floor", x: 1650 }, { kind: "plant", plane: "front", x: 100 }],
  };

  it("a usable answer is the spec, with no errors and nothing soft", () => {
    const r = checkDrawnPlace(item, TOPS)(usable);
    expect(r.errors).toEqual([]);
    expect(r.soft).toBeUndefined();
    expect(r.value.time).toBe("dusk");
    expect(placeProblems(r.value, TOPS)).toEqual([]);
    expect(placeSpecSchema.safeParse(r.value).success).toBe(true);
  });

  it("an unusable answer gives the default place as the value, with soft set", () => {
    for (const bad of [{}, null, "nonsense"]) {
      const r = checkDrawnPlace(item, TOPS, "night")(bad);
      expect(r.errors).toEqual([]);
      expect(r.soft!.length).toBeGreaterThan(0);
      expect(r.value).toEqual(defaultPlace(item, TOPS, "night"));
      expect(r.value.time).toBe("night");
      expect(placeProblems(r.value, TOPS)).toEqual([]);
    }
  });

  it("one retry with the problem fed back, then the default stands", async () => {
    const fake = fakeProvider(["{}"]);
    const out = await drawPlace(placeItem({ spec: undefined, status: "proposed" }), "She walks into the studio.", [{ id: "founder", name: "The Founder", kind: "character", features: ["olive jacket"] }], { provider: fake });
    expect(fake.calls).toHaveLength(2);
    expect(fake.calls[1].messages.at(-1)!.content).toMatch(/no pieces and no wall/);
    expect(out.receipt.attempts).toBe(2);
    expect(placeProblems(out.spec)).toEqual([]);
    expect(out.spec.kind).toBe("interior");
  });

  it("a usable first answer takes one call", async () => {
    const fake = fakeProvider([JSON.stringify(usable)]);
    const out = await drawPlace(placeItem({ spec: undefined, status: "proposed" }), "She walks into the studio.", [], { provider: fake });
    expect(fake.calls).toHaveLength(1);
    expect(out.receipt.attempts).toBe(1);
    // the script does not call for the dark: dusk turns to day
    expect(out.spec.time).toBe("day");
    expect(placeProblems(out.spec, [])).toEqual([]);
    const dark = await drawPlace(placeItem({ spec: undefined, status: "proposed" }), "She walks into the studio at dusk.", [], { provider: fakeProvider([JSON.stringify(usable)]) });
    expect(dark.spec.time).toBe("dusk");
  });
});

/* ----------------------------- blocking: faces ---------------------------- */

describe("compileBlocking: faces, speech, foreground", () => {
  const QUIET = "The studio is quiet.";
  const mentions = (...ids: string[]) => ids.map((id, i) => ({ castId: id, start: i * 4, end: i * 4 + 3 }));
  const go = (raw: unknown, o: { cast?: CastItem[]; line?: string; ids?: string[]; index?: number } = {}) =>
    compileBlocking(raw, { base: sceneBase({ line: o.line ?? QUIET, mentions: mentions(...(o.ids ?? ["founder"])) }), cast: o.cast ?? cast(), index: o.index ?? 1 });
  type C = { actor: string; verb: string; t0: number; t1: number; params?: Record<string, unknown> };
  type A = { id: string; x?: number; row?: string };
  const clips = (r: ReturnType<typeof go>, actor: string) => (r.scene.clips as C[]).filter((c) => c.actor === actor);
  const emotes = (r: ReturnType<typeof go>, actor: string) => clips(r, actor).filter((c) => c.verb === "emote");
  const motions = (r: ReturnType<typeof go>, actor: string) => clips(r, actor).filter((c) => c.verb === "do").map((c) => c.params?.motion);
  const actorsOf = (r: ReturnType<typeof go>) => r.scene.actors as A[];
  const raw = (acts: unknown[], lineup = ["founder", "helper"]) => ({
    start: lineup,
    beats: [
      { kind: "action", seconds: 2, lineup, acts },
      { kind: "hold", seconds: 0.8, lineup, acts: [] },
    ],
  });

  describe("faces", () => {
    it("an act with face worried holds that face for its beat, then a neutral emote lets it go", () => {
      const r = go(raw([{ who: "founder", does: "point", to: "helper", face: "worried" }]));
      const e = emotes(r, "founder");
      expect(e).toHaveLength(2);
      expect(e[0].params).toEqual({ emotion: "worried" });
      expect(e[0].t1 - e[0].t0).toBeGreaterThanOrEqual(EMOTE_MIN - 1e-6);
      expect(e[1].params).toEqual({ emotion: "neutral" });
      expect(e[1].t0).toBeCloseTo(e[0].t1, 5);
      expect(e[1].t1 - e[1].t0).toBeCloseTo(EMOTE_SECONDS, 5);
      expect(emotes(r, "helper").filter((c) => c.params?.emotion === "worried")).toEqual([]);
    });

    it("no emote runs into the final stillness, even in the last beat or the last scene", () => {
      for (const index of [1, 4]) {
        const r = go({ ...raw([{ who: "founder", does: "point", to: "helper", face: "worried" }]), beats: [{ kind: "action", seconds: 2, lineup: ["founder", "helper"], acts: [{ who: "founder", does: "nod", face: "sad" }] }] }, { index });
        const end = (r.scene as { duration: number }).duration;
        for (const e of emotes(r, "founder")) expect(e.t1, JSON.stringify(e)).toBeLessThanOrEqual(end - 0.5 + 1e-6);
      }
    });

    it("adds nothing when the act's motion already has that face (cheer is happy)", () => {
      expect(MOTION_FACE.cheer).toBe("happy");
      const r = go(raw([{ who: "founder", does: "cheer", face: "happy" }]));
      expect(emotes(r, "founder").filter((c) => c.params?.emotion === "happy")).toEqual([]);
      const other = go(raw([{ who: "founder", does: "cheer", face: "sad" }]));
      expect(emotes(other, "founder").map((c) => c.params?.emotion)).toContain("sad");
    });

    it("the line's feeling goes on the first-named character in the main beat", () => {
      const line = "A founder has a story to tell and no one to animate it.";
      expect(lineFeeling(line)).toBe("worried");
      const r = go(raw([{ who: "founder", does: "talk" }, { who: "helper", does: "nod" }]), { line });
      const e = emotes(r, "founder");
      expect(e.map((c) => c.params?.emotion)).toEqual(["worried", "neutral"]);
      expect(emotes(r, "helper")).toEqual([]);
      // a motion that already shows it needs no emote
      expect(MOTION_FACE.shrug).toBe("worried");
      const same = go(raw([{ who: "founder", does: "shrug" }, { who: "helper", does: "nod" }]), { line });
      expect(emotes(same, "founder")).toEqual([]);
    });

    it("the line's feeling is not added when the model already asked for a face on that character", () => {
      const line = "A founder has a story to tell and no one to animate it.";
      const r = go(raw([{ who: "founder", does: "talk", face: "proud" }, { who: "helper", does: "nod" }]), { line });
      const e = emotes(r, "founder");
      expect(e.map((c) => c.params?.emotion)).toEqual(["proud", "neutral"]);
      // an emote is face only: it plays over the talk, from its start
      const talk = clips(r, "founder").find((c) => c.params?.motion === "talk")!;
      expect(e[0].t0).toBeCloseTo(talk.t0, 5);
    });

    it("an unfeeling line adds no emotes of its own", () => {
      expect(lineFeeling(QUIET)).toBeUndefined();
      const r = go(raw([{ who: "founder", does: "point", to: "helper" }, { who: "helper", does: "nod" }]));
      expect((r.scene.clips as C[]).filter((c) => c.verb === "emote")).toEqual([]);
    });

    it("old emotion names map to the new set (surprise is shocked, joy is happy)", () => {
      expect(emotionOf("surprise")).toBe("shocked");
      expect(emotionOf("Joy")).toBe("happy");
      expect(emotionOf("anxious")).toBe("worried");
      expect(emotionOf("nonsense")).toBeUndefined();
      const a = go(raw([{ who: "founder", does: "point", to: "helper", face: "surprise" }]));
      expect(emotes(a, "founder")[0].params?.emotion).toBe("shocked");
      const b = go(raw([{ who: "founder", does: "point", to: "helper", feeling: "joy" }]));
      expect(emotes(b, "founder")[0].params?.emotion).toBe("happy");
      // a bare emotion name as the act is an emote
      const c = go(raw([{ who: "founder", does: "sad" }]));
      expect(emotes(c, "founder")[0].params?.emotion).toBe("sad");
    });

    it("an invalid face is ignored", () => {
      const r = go(raw([{ who: "founder", does: "point", to: "helper", face: "grumpy-ish" }]));
      expect(emotes(r, "founder")).toEqual([]);
    });

    it("every emote in a compiled and repaired scene carries an Emotion", () => {
      const line = "A founder has a story to tell and no one to animate it.";
      const r = go(raw([{ who: "founder", does: "point", to: "helper", face: "surprise" }, { who: "helper", does: "emote", emotion: "joy" }]), { line });
      const fixed = repairScene(r.scene, { base: sceneBase({ line, mentions: mentions("founder") }), cast: cast() });
      expect(fixed.errors).toEqual([]);
      const all = fixed.value.clips.filter((c) => c.verb === "emote");
      expect(all.length).toBeGreaterThan(0);
      for (const c of all) expect(EMOTIONS).toContain(c.params?.emotion);
    });

    it("validate maps and defaults an emote clip's emotion: synonyms map, junk becomes shocked, always an Emotion", () => {
      const base = sceneBase({ line: QUIET });
      const clipOf = (emotion: unknown, t0: number) => ({ actor: "founder", verb: "emote", t0, t1: t0 + 0.3, params: { emotion } });
      const r = repairScene(
        { duration: 7, actors: [{ id: "founder", rig: "founder", x: 900 }], clips: [clipOf("joy", 1), clipOf("surprise", 2), clipOf("worried", 3), clipOf("???", 4), clipOf(undefined, 5)] },
        { base, cast: cast() },
      );
      const got = r.value.clips.filter((c) => c.verb === "emote").map((c) => c.params?.emotion);
      expect(got).toEqual(["happy", "shocked", "worried", "shocked", "shocked"]);
      for (const g of got) expect(EMOTIONS).toContain(g);
    });
  });

  describe("speech", () => {
    it("a line without speech words turns talk acts into present (first act) and nod (others)", () => {
      expect(speaks(QUIET)).toBe(false);
      const r = go(raw([{ who: "founder", does: "talk" }, { who: "helper", does: "talk" }]));
      expect((r.scene.clips as C[]).filter((c) => c.verb === "do" && c.params?.motion === "talk")).toEqual([]);
      expect(motions(r, "founder")).toContain("present");
      expect(motions(r, "helper")).toContain("nod");
      expect(r.notes.join("\n")).toMatch(/no one speaks in the line/);
    });

    it("a line with tells, explains or pitches gets a talk act for the first-named character when the model gave none", () => {
      for (const line of ["She tells the studio her story.", "The founder explains the plan.", "She pitches it to the master."]) {
        expect(speaks(line)).toBe(true);
        const r = go(raw([{ who: "founder", does: "point", to: "helper" }, { who: "helper", does: "nod" }]), { line });
        expect(motions(r, "founder"), line).toContain("talk");
        expect(motions(r, "helper"), line).not.toContain("talk");
        expect(r.notes.join("\n")).toMatch(/founder speaks in the line/);
      }
    });

    it("keeps the model's own talk when the line speaks, and adds none", () => {
      const r = go(raw([{ who: "helper", does: "talk" }, { who: "founder", does: "nod" }]), { line: "She tells the studio her story." });
      expect(motions(r, "helper")).toContain("talk");
      expect(motions(r, "founder")).not.toContain("talk");
    });
  });

  describe("foreground", () => {
    const guest = (id: string): CastItem => ({ ...helper(), id, name: id }) as CastItem;
    const four = () => [founder(), helper(), guest("guest"), guest("guest-2")];
    const ids4 = ["founder", "helper", "guest", "guest-2"];
    const rawFour = (acts: unknown[] = [{ who: "founder", does: "talk" }]) => raw(acts, ids4);
    const fore = (r: ReturnType<typeof go>) => actorsOf(r).filter((a) => a.row === "fore");

    it("from FORE_MIN_BODIES bodies, up to two who never act watch from the corners", () => {
      expect(FORE_MIN_BODIES).toBe(4);
      const r = go(rawFour(), { cast: four(), line: "She tells the studio her story." });
      const f = fore(r);
      expect(f).toHaveLength(2);
      expect(f.map((a) => a.x).sort((p, q) => p! - q!)).toEqual([FORE_X.left, FORE_X.right]);
      expect(f.map((a) => a.id)).not.toContain("founder");
      expect(actorsOf(r).filter((a) => a.row !== "fore").length).toBeGreaterThanOrEqual(2);
      for (const a of f) expect(clips(r, a.id).filter((c) => c.verb === "do" && c.params?.motion !== "idle")).toEqual([]);
    });

    it("fewer than FORE_MIN_BODIES bodies and no audience words: nobody in the foreground", () => {
      const r = go(raw([{ who: "founder", does: "talk" }], ["founder", "helper", "guest"]), { cast: four().slice(0, 3), line: "She tells the studio her story." });
      expect(fore(r)).toEqual([]);
    });

    it("an acting character stays in the scene; a quiet reactor the line does not name may watch from the front", () => {
      const r = go(rawFour([{ who: "founder", does: "talk" }, { who: "helper", does: "wave" }, { who: "guest", does: "nod" }]), { cast: four(), line: "She tells the studio her story." });
      expect(fore(r).map((a) => a.id)).toEqual(["guest-2", "guest"]);
      expect(fore(r).map((a) => a.id)).not.toContain("helper");
      // named in the line: stays in the scene
      const named = go(rawFour([{ who: "founder", does: "talk" }, { who: "helper", does: "wave" }, { who: "guest", does: "nod" }]), { cast: four(), line: "She tells the guest her story.", ids: ["founder", "guest"] });
      expect(fore(named).map((a) => a.id)).not.toContain("guest");
    });

    it("AUDIENCE words put a silent watcher in the foreground, even with three bodies, never the line's main character", () => {
      const line = "The crowd watches her pitch it.";
      expect(AUDIENCE.test(line)).toBe(true);
      const three = four().slice(0, 3);
      const r = go(raw([{ who: "helper", does: "nod" }], ["founder", "helper", "guest"]), { cast: three, line });
      const f = fore(r);
      expect(f.length).toBeGreaterThanOrEqual(1);
      expect(f.length).toBeLessThanOrEqual(2);
      expect(f.map((a) => a.id)).not.toContain("founder");
      expect(actorsOf(r).filter((a) => a.row !== "fore").length).toBeGreaterThanOrEqual(2);
      for (const a of f) expect([FORE_X.left, FORE_X.right]).toContain(a.x);
    });

    it("a quiet nodder may watch from the foreground when the line is about an audience, but a speaker may not", () => {
      const line = "The audience watches as the founder says hello.";
      expect(speaks(line) && AUDIENCE.test(line)).toBe(true);
      const r = go(rawFour([{ who: "founder", does: "talk" }, { who: "helper", does: "talk" }, { who: "guest", does: "nod" }, { who: "guest-2", does: "cheer" }]), { cast: four(), line });
      const ids = fore(r).map((a) => a.id);
      expect(ids).not.toContain("helper");
      expect(ids).not.toContain("founder");
      expect(ids.length).toBeLessThanOrEqual(2);
    });

    it("never more than two, and the main character is never one of them, at any size", () => {
      const many: CastItem[] = [founder(), helper(), guest("g1"), guest("g2"), guest("g3"), guest("g4")];
      const r = go(raw([{ who: "founder", does: "talk" }], ["founder", "helper", "g1", "g2", "g3", "g4"]), { cast: many, line: "The crowd watches her pitch it." });
      const f = fore(r);
      expect(f.length).toBeLessThanOrEqual(2);
      expect(f.map((a) => a.id)).not.toContain("founder");
    });

    it("someone holding a prop does not go to the foreground", () => {
      const r = go({ ...rawFour(), holding: { guest: "mug" } }, { cast: [...four(), mug()], line: "She tells the studio her story." });
      expect(fore(r).map((a) => a.id)).not.toContain("guest");
    });

    it("validate keeps row fore and does not apply the 200 px spacing to it", () => {
      const r = repairScene(
        {
          duration: 5,
          actors: [
            { id: "founder", rig: "founder", x: 300, facing: 1 },
            { id: "helper", rig: "helper", x: 170, facing: 1, row: "fore" },
          ],
          clips: [],
        },
        { base: sceneBase({ line: QUIET }), cast: cast() },
      );
      expect(r.errors).toEqual([]);
      const byId = new Map(r.value.actors.map((a) => [a.id, a]));
      expect(byId.get("helper")).toMatchObject({ row: "fore", x: 170 });
      expect(byId.get("founder")!.x).toBe(300);
    });

    it("a compiled foreground scene passes repair with its fore actors untouched", () => {
      const compiled = go(rawFour(), { cast: four(), line: "She tells the studio her story." });
      const base = sceneBase({ line: "She tells the studio her story.", mentions: mentions("founder") });
      const r = repairScene(compiled.scene, { base, cast: four() });
      expect(r.errors).toEqual([]);
      const f = r.value.actors.filter((a) => a.row === "fore");
      expect(f).toHaveLength(2);
      expect(f.map((a) => a.x).sort((p, q) => p! - q!)).toEqual([FORE_X.left, FORE_X.right]);
      expect(STAGE_X.min).toBeLessThanOrEqual(FORE_X.left);
    });
  });
});

/* -------------------------------- durations ------------------------------- */

describe("durations last long enough to read the line", () => {
  const LONG = "Nexus decides who does what, so the film is ready before her coffee is cold and the whole studio can go home early tonight.";
  const SHORT = "She hands it to the studio.";
  const mentions = [{ castId: "founder", start: 0, end: 3 }];

  it("readSeconds is words over 2.8 plus a second, rounded, capped at 8", () => {
    expect(readSeconds(SHORT)).toBeCloseTo(6 / READ_WPS + READ_LEAD, 2);
    expect(readSeconds(LONG)).toBe(SCENE_MAX);
    expect(readSeconds("")).toBe(READ_LEAD);
    expect(readSeconds("  one   two ")).toBeCloseTo(2 / READ_WPS + READ_LEAD, 2);
  });

  it("repairScene lifts a short duration to the reading time", () => {
    const base = sceneBase({ line: LONG, mentions });
    const r = repairScene({ duration: 3, actors: [{ id: "founder", rig: "founder", x: 900 }], clips: [] }, { base, cast: cast() });
    expect(r.value.duration).toBeGreaterThanOrEqual(readSeconds(LONG));
    const mid = sceneBase({ line: "Nexus decides who does what and the film is ready.", mentions });
    const m = repairScene({ duration: 3, actors: [{ id: "founder", rig: "founder", x: 900 }], clips: [] }, { base: mid, cast: cast() });
    expect(m.value.duration).toBeGreaterThanOrEqual(readSeconds(mid.line));
    expect(m.value.duration).toBeGreaterThan(3);
  });

  it("a compiled blocking lasts at least the reading time of its line", () => {
    const blocking = { start: ["founder"], beats: [{ kind: "action", seconds: 1.2, lineup: ["founder"], acts: [{ who: "founder", does: "nod" }] }, { kind: "hold", seconds: 0.6, lineup: ["founder"], acts: [] }] };
    for (const line of [SHORT, LONG, "Nexus decides who does what and the film is ready."]) {
      const base = sceneBase({ line, mentions });
      const r = checkAnimation(base, cast(), 1)(blocking);
      expect(r.errors).toEqual([]);
      expect(r.value.duration, line).toBeGreaterThanOrEqual(readSeconds(line));
      expect(r.value.duration).toBeLessThanOrEqual(SCENE_MAX);
    }
  });

  it("clips and the 0.5 s hold still fit inside a lengthened scene", () => {
    const base = sceneBase({ line: LONG, mentions });
    const r = repairScene(
      { duration: 3, actors: [{ id: "founder", rig: "founder", x: 900 }], clips: [{ actor: "founder", verb: "do", t0: 0.5, t1: 1.5, params: { motion: "wave" } }] },
      { base, cast: cast() },
    );
    expect(r.errors).toEqual([]);
    expect(Math.max(...r.value.clips.map((c) => c.t1))).toBeLessThanOrEqual(r.value.duration - 0.5 + 1e-6);
  });
});

/* ---------------------------------- notes --------------------------------- */

describe("notes on a place and on a scene's time", () => {
  const target = { kind: "cast" as const, id: "studio" };
  const ctx = () => ({ scope: { kind: "character" as const, castId: "studio" }, cast: [founder(), helper(), placeItem()] });
  const specOf = (docs: Map<string, unknown>) => (docs.get("cast:studio") as PlaceItem).spec!;

  it("patches /spec/time to night, re-dressed with no problems", () => {
    const c = ctx();
    const r = settleChanges([{ summary: "It is night", ops: [{ target, op: "replace", path: "/spec/time", value: "night" }] }], c);
    expect(r.errors).toEqual([]);
    expect(r.noop).toBeUndefined();
    expect(r.changes).toHaveLength(1);
    expect(r.changes[0].ops[0]).toMatchObject({ op: "replace", path: "/spec/time", value: "night" });
    expect(specOf(r.docs).time).toBe("night");
    expect(placeProblems(specOf(r.docs), TOPS)).toEqual([]);
  });

  it("a patch that changes nothing is a noop", () => {
    const c = ctx();
    const time = (c.cast[2] as PlaceItem).spec!.time;
    const r = settleChanges([{ summary: "Same time", ops: [{ target, op: "replace", path: "/spec/time", value: time }] }], c);
    expect(r.noop).toBe(true);
    expect(r.changes).toEqual([]);
    expect(r.errors).toEqual([]);
  });

  it("an undrawn place cannot be patched", () => {
    const c = { ...ctx(), cast: [founder(), placeItem({ spec: undefined, status: "proposed" })] };
    const r = settleChanges([{ summary: "Night", ops: [{ target, op: "replace", path: "/spec/time", value: "night" }] }], c);
    expect(r.errors.join("\n")).toMatch(/does not exist|has not been drawn yet/);
  });

  it("a scene patch on /time is allowed", () => {
    const scene: SceneDoc = sceneBase({ time: "day", place: "studio", status: "ready", mentions: [{ castId: "founder", start: 0, end: 3 }], actors: [{ id: "founder", rig: "founder", x: 900, facing: 1 }], caption: { text: "She hands it to the studio.", position: "bottom" } });
    const r = settleChanges([{ summary: "At night", ops: [{ target: { kind: "scene", id: scene.id }, op: "replace", path: "/time", value: "night" }] }], { scope: { kind: "scene", sceneId: scene.id }, cast: [founder(), placeItem()], scene });
    expect(r.errors).toEqual([]);
    expect(r.changes).toHaveLength(1);
    expect((r.docs.get(`scene:${scene.id}`) as SceneDoc).time).toBe("night");
  });

  it("the scene's place is in the note's scope", () => {
    const scene: SceneDoc = sceneBase({ time: "day", place: "studio", status: "ready", mentions: [{ castId: "founder", start: 0, end: 3 }], actors: [{ id: "founder", rig: "founder", x: 900, facing: 1 }], caption: { text: "She hands it to the studio.", position: "bottom" } });
    const r = settleChanges([{ summary: "At dusk", ops: [{ target, op: "replace", path: "/spec/time", value: "dusk" }] }], { scope: { kind: "scene", sceneId: scene.id }, cast: [founder(), placeItem()], scene });
    expect(r.errors).toEqual([]);
    expect(specOf(r.docs).time).toBe("dusk");
  });
});

/* --------------------------------- schemas -------------------------------- */

describe("wire schemas", () => {
  it("castItemSchema accepts a place item, with or without a spec, and rejects a bad one", () => {
    expect(castItemSchema.safeParse(placeItem()).success).toBe(true);
    expect(castItemSchema.safeParse(placeItem({ spec: undefined, status: "proposed" })).success).toBe(true);
    const bad = { ...placeItem(), spec: { ...placeItem().spec!, pieces: [] } };
    expect(castItemSchema.safeParse(bad).success).toBe(false);
    expect(castItemSchema.safeParse({ ...placeItem(), color: "peach" }).success).toBe(true);
  });

  it("sceneDocSchema accepts place and time, and rejects an unknown time", () => {
    const doc = sceneBase({ place: "studio", time: "golden" });
    const parsed = sceneDocSchema.safeParse(doc);
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data).toMatchObject({ place: "studio", time: "golden" });
    expect(sceneDocSchema.safeParse(sceneBase()).success).toBe(true);
    expect(sceneDocSchema.safeParse({ ...doc, time: "teatime" }).success).toBe(false);
  });

  it("sceneActorSchema accepts row fore, front and back, and rejects others", () => {
    for (const row of ["fore", "front", "back"]) expect(sceneActorSchema.safeParse({ id: "a", rig: "a", row }).success).toBe(true);
    expect(sceneActorSchema.safeParse({ id: "a", rig: "a", row: "middle" }).success).toBe(false);
  });
});
