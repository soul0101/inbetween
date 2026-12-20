import { describe, expect, it } from "vitest";
import type { Clip } from "@/engine/types";
import type { DrawnPart } from "@/engine/spec";
import { BLOCKING_ANSWER, CHARACTER_RAW, SCARF_SVG, cast, founder, helper, mug, sceneBase } from "./__fixtures__/answers";
import { fakeProvider } from "./__fixtures__/helpers";
import { FRONT_MAX, UPSTAGE_END, actingReport, compileBlocking, gapXs, parseBlocking, roster, slotXs, spacingFor, stageMentionedProps } from "./blocking";
import { FAMILIES, FAMILY_TOLERANCE, applyLook, castLooks, statedLook } from "./casting";
import { deltaE } from "./color";
import { checkAnimation } from "./departments/animate";
import { shortSummary } from "./departments/note";
import { DepartmentError, runWork } from "./departments/run";
import { EXTRA_MAX, MAX_EXTRAS, extraProblems, policeExtras } from "./extras";
import { duplicatesProp, judgeFeature } from "./features";
import { UNITS_PER_CM, sizeProp } from "./propsize";
import { mentionedProps, propProblems } from "./staging";
import { captionFor, checkScene, repairCharacterSpec, repairScene } from "./validate";
import type { CastItem, SceneDoc } from "@/studio/contract";

const person = (id: string, features: string[] = []) => ({ id, name: id, kind: "character", features });

/* -------------------------------- casting -------------------------------- */

describe("castLooks", () => {
  const unstated = (n: number) => Array.from({ length: n }, (_v, i) => person(`char-${i}`));

  it("gives a 4 to 6 character cast distinct top families", () => {
    for (const n of [4, 5, 6]) {
      const looks = [...castLooks(unstated(n)).values()];
      expect(looks).toHaveLength(n);
      expect(new Set(looks.map((l) => l.family)).size).toBe(n);
      for (const l of looks) expect(FAMILIES.find((f) => f.name === l.family)?.hex).toBe(l.topHex);
    }
  });

  it("honours a stated colour and garment: 'olive jacket' is olive and a jacket", () => {
    const looks = castLooks([person("a", ["olive jacket", "laptop bag"]), person("b"), person("c")]);
    expect(looks.get("a")).toMatchObject({ family: "olive", topStyle: "jacket" });
    // The others keep away from the stated family.
    expect(looks.get("b")!.family).not.toBe("olive");
    expect(looks.get("c")!.family).not.toBe("olive");
    expect(looks.get("b")!.family).not.toBe(looks.get("c")!.family);
  });

  it("reads stated glasses, beard and hair from the features", () => {
    const s = statedLook(["round glasses", "white beard", "grey apron"]);
    expect(s).toMatchObject({ glasses: "round", beard: "full", topStyle: "apron", family: "charcoal" });
  });

  it("is order-independent: shuffled input gives the same looks", () => {
    const list = [person("zed", ["olive jacket"]), person("amy"), person("bob", ["blue hoodie"]), person("cy"), person("di", ["curly hair"])];
    const forward = castLooks(list);
    const shuffled = castLooks([list[3], list[0], list[4], list[2], list[1]]);
    expect([...shuffled.entries()].sort()).toEqual([...forward.entries()].sort());
    expect(castLooks([...list].reverse()).get("cy")).toEqual(forward.get("cy"));
  });

  it("ignores props", () => {
    const looks = castLooks([person("a"), { id: "mug", name: "Mug", kind: "prop", features: [] }]);
    expect([...looks.keys()]).toEqual(["a"]);
  });
});

describe("applyLook", () => {
  const look = castLooks([person("a", ["olive jacket", "round glasses"])]).get("a")!;
  const spec = () => repairCharacterSpec({ ...CHARACTER_RAW, top: { style: "tee", color: "#B5473A", sleeve: "long" }, hair: { style: "bun", color: "#DCD7CC" }, face: { brows: true, glasses: "none", beard: "none" } }).value;

  it("overrides a wrong top style, top colour, hair and glasses, and reports the fixes", () => {
    const r = applyLook(spec(), look);
    expect(r.spec.top.style).toBe("jacket");
    expect(r.spec.top.color).toBe(look.topHex);
    expect(r.spec.hair.style).toBe(look.hairStyle);
    expect(r.spec.hair.color).toBe(look.hairHex);
    expect(r.spec.face.glasses).toBe("round");
    expect(r.fixes.join("\n")).toMatch(/top\.style tee -> jacket/);
    expect(r.fixes.join("\n")).toMatch(/top\.color/);
  });

  it("keeps a colour within FAMILY_TOLERANCE of the family", () => {
    const near = "#7E7E49";
    expect(deltaE(near, look.topHex)).toBeLessThanOrEqual(FAMILY_TOLERANCE);
    const input = { ...spec(), top: { style: look.topStyle, color: near, sleeve: "long" as const }, hair: { style: look.hairStyle, color: look.hairHex } };
    const r = applyLook(input, look);
    expect(r.spec.top.color).toBe(near);
    expect(r.fixes.join("\n")).not.toMatch(/top\.color/);
  });

  it("does not mutate its input", () => {
    const input = spec();
    const copy = structuredClone(input);
    applyLook(input, look);
    expect(input).toEqual(copy);
  });
});

/* ------------------------------- features -------------------------------- */

describe("judgeFeature", () => {
  it.each(["many hands", "fast motion", "tired eyes", "always pointing", "ink stained hands", "smart", "one two three four five"])("rejects %s", (f) => {
    expect(judgeFeature(f).ok).toBe(false);
  });
  it.each(["olive jacket", "round glasses", "megaphone", "laptop bag", "small", "blue sleeves"])("accepts %s", (f) => {
    expect(judgeFeature(f)).toEqual({ ok: true });
  });
  it("says why", () => {
    expect(judgeFeature("tired eyes")).toMatchObject({ ok: false, why: expect.stringMatching(/body part/) });
    expect(judgeFeature("fast motion")).toMatchObject({ ok: false, why: expect.stringMatching(/motion/) });
  });
});

describe("duplicatesProp", () => {
  const props = [{ id: "story", name: "Story", features: [] }, { id: "mug", name: "Mug", features: [] }];
  it('"story notebook" is the prop story', () => {
    expect(duplicatesProp("story notebook", props)).toBe("story");
    expect(duplicatesProp("coffee cup", props)).toBe("mug");
  });
  it("leaves clothing alone", () => {
    expect(duplicatesProp("olive jacket", props)).toBeNull();
    expect(duplicatesProp("olive jacket", [])).toBeNull();
  });
});

/* -------------------------------- extras --------------------------------- */

describe("extraProblems / policeExtras", () => {
  const part = (over: Partial<DrawnPart> = {}): DrawnPart => ({ id: "red-scarf", label: "red scarf", attach: "neck", layer: "front", svg: SCARF_SVG, ...over });

  it("passes a scarf at the neck", () => {
    expect(extraProblems(part())).toEqual([]);
  });
  it("fails an extra hand", () => {
    expect(extraProblems(part({ id: "extra-hand", label: "extra hand", attach: "handR", svg: `<rect x="10" y="-100" width="10" height="10" fill="#E5B595"/>` })).join()).toMatch(/body part/);
  });
  it("fails a garment or something the kit draws", () => {
    expect(extraProblems(part({ label: "round glasses", id: "glasses" })).join()).toMatch(/body part, a garment/);
    expect(extraProblems(part({ label: "blue jacket", id: "jacket" })).join()).toMatch(/body part, a garment/);
  });
  it("fails an oversized extra", () => {
    const svg = `<rect x="-30" y="-165" width="${EXTRA_MAX.w + 10}" height="${EXTRA_MAX.h + 10}" fill="#B5473A"/>`;
    expect(extraProblems(part({ attach: "chest", svg })).join()).toMatch(/too big/);
  });
  it("fails an extra far from its attach point", () => {
    expect(extraProblems(part({ svg: `<rect x="400" y="-100" width="20" height="20" fill="#B5473A"/>` })).join()).toMatch(/\(attach neck\) spans x 400\.\.420/);
    expect(extraProblems(part({ attach: "handL", svg: `<rect x="10" y="-100" width="10" height="10" fill="#B5473A"/>` })).join()).toMatch(/keep it within x -70\.\.0/);
  });
  it("fails an extra that draws nothing", () => {
    expect(extraProblems(part({ svg: "" }))).toEqual([`"red scarf" draws nothing`]);
  });
  it("fails a prop duplicate", () => {
    const pen = part({ id: "coffee-mug", label: "coffee mug", attach: "handR", svg: `<rect x="10" y="-100" width="10" height="10" fill="#C98A5E"/>` });
    expect(extraProblems(pen)).toEqual([]);
    expect(extraProblems(pen, [{ id: "mug", name: "Mug", features: [] }]).join()).toMatch(/already the separate prop "mug"/);
  });

  it(`keeps at most ${MAX_EXTRAS} and says why the rest were dropped`, () => {
    const five = Array.from({ length: 5 }, (_v, i) => part({ id: `scarf-${i}`, label: `scarf ${i}` }));
    const r = policeExtras(five);
    expect(r.kept.map((e) => e.id)).toEqual(["scarf-0", "scarf-1", "scarf-2"]);
    expect(r.dropped).toHaveLength(2);
    expect(r.dropped[0]).toMatch(/more than 3 extras/);
  });
  it("drops bad ones without counting them against the limit", () => {
    const r = policeExtras([part({ id: "hand", label: "hand", attach: "handR" }), part({ id: "a", label: "badge" }), part({ id: "b", label: "pin" })]);
    expect(r.kept.map((e) => e.id)).toEqual(["a", "b"]);
    expect(r.dropped).toHaveLength(1);
  });
});

/* ------------------------------- prop sizing ------------------------------ */

describe("sizeProp", () => {
  const base = { svg: `<rect width="100" height="80" fill="#C98A5E"/>`, width: 100, height: 80 };
  const onStageCm = (spec: { width: number; height: number; scale?: number }) => (Math.max(spec.width, spec.height) * (spec.scale ?? 1)) / UNITS_PER_CM;

  it("draws a hand prop larger than life (20 cm reads as 28 cm) and gives it a grip", () => {
    const r = sizeProp(base, 20, "hand");
    expect(r.use).toBe("hand");
    expect(onStageCm(r.spec)).toBeCloseTo(28, 0);
    expect(r.cm).toBeCloseTo(28, 0);
    expect(r.spec.grip).toEqual({ x: 50, y: 52 });
  });
  it("keeps an existing grip", () => {
    expect(sizeProp({ ...base, grip: { x: 10, y: 10 } }, 10, "hand").spec.grip).toEqual({ x: 10, y: 10 });
  });
  it("gives no grip to a floor prop, and clamps it to 40 cm .. the carry cap (scenery up to 200+)", () => {
    const small = sizeProp(base, 5, "floor");
    expect(small.spec.grip).toBeUndefined();
    expect(small.cm).toBeCloseTo(40, 0);
    expect(sizeProp(base, 9999, "floor").cm).toBeCloseTo(120, 0);
    expect(sizeProp(base, 200, "floor", { name: "Delivery van" }).cm).toBeCloseTo(200, 0);
    expect(onStageCm(sizeProp(base, 120, "floor").spec)).toBeCloseTo(120, 0);
  });
  it("falls back to the default size, clamps hand props to 24..48 cm and reads synonyms", () => {
    expect(sizeProp(base, undefined, "floor").cm).toBeCloseTo(90, 0);
    const tiny = { svg: `<rect width="20" height="16" fill="#C98A5E"/>`, width: 20, height: 16 };
    expect(sizeProp(tiny, 1, "hand").cm).toBeCloseTo(24, 0);
    expect(sizeProp(tiny, 500, "handheld").cm).toBeCloseTo(48, 0);
    // The scale itself is clamped to PROP_SCALE (0.1..3): a 100 unit drawing cannot go below 0.1.
    expect(sizeProp({ ...base, width: 400, height: 400 }, 1, "hand").spec.scale).toBe(0.1);
    expect(sizeProp(base, "30", "desk").use).toBe("table");
    expect(sizeProp({ ...base, grip: { x: 1, y: 1 } }, 10, undefined).use).toBe("hand");
    expect(sizeProp(base, 10, undefined).use).toBe("floor");
  });
});

/* -------------------------------- spacing -------------------------------- */

describe("slotXs / spacingFor", () => {
  it("spaces two by 340, never under 240", () => {
    expect(spacingFor(2)).toBe(340);
    expect(spacingFor(1)).toBe(340);
    for (let n = 2; n <= 10; n++) expect(spacingFor(n)).toBeGreaterThanOrEqual(240);
    expect(spacingFor(20)).toBe(240);
    expect(spacingFor(3)).toBeLessThan(spacingFor(2));
  });
  it("centres the slots on 960", () => {
    expect(slotXs([0])).toEqual([960]);
    expect(slotXs([0, 0])).toEqual([790, 1130]);
    for (let n = 2; n <= 6; n++) {
      const xs = slotXs(Array(n).fill(0));
      expect((xs[0] + xs[n - 1]) / 2).toBeCloseTo(960, 0);
      for (let i = 1; i < n; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(240);
      expect(xs[0]).toBeGreaterThanOrEqual(200);
      expect(xs[n - 1]).toBeLessThanOrEqual(1720);
    }
  });
  it("leaves room for a carry group's own width", () => {
    const xs = slotXs([260, 0]);
    expect(xs[1] - xs[0]).toBe(340 + 130);
  });
});

/* -------------------------------- blocking -------------------------------- */

describe("compileBlocking via checkAnimation", () => {
  const base = (over = {}) => sceneBase({ mentions: [{ castId: "founder", start: 0, end: 3 }], ...over });
  const compile = (raw: unknown, index = 1, c = cast(), b = base()) => checkAnimation(b, c, index)(raw);
  const blocking = (over: Record<string, unknown> = {}) => ({ ...JSON.parse(BLOCKING_ANSWER), ...over });
  const lineup = (...ids: string[]) => ids;
  const clipsOf = (r: ReturnType<typeof compile>, actor: string) => r.value.clips.filter((c) => c.actor === actor);

  it("turns the fixture blocking into a scene that passes repair and checkScene", () => {
    const r = compile(blocking());
    expect(r.errors).toEqual([]);
    expect(r.value.status).toBe("ready");
    expect(r.value.duration).toBeGreaterThanOrEqual(3);
    expect(r.value.duration).toBeLessThanOrEqual(8);
    expect(r.value.camera).toEqual([]);
    expect(r.value.caption?.text).toBe("She hands it to the studio.");
    expect(checkScene(r.value, cast())).toEqual([]);
  });

  it("a give between two characters makes a give clip with params.to, and the giver steps within reach", () => {
    // Far apart on purpose: the helper starts at the far left, the founder at the far right.
    const raw = blocking({
      start: ["founder", "helper"],
      beats: [
        { kind: "set-up", seconds: 1.5, lineup: lineup("helper", "founder"), acts: [{ who: "founder", does: "talk" }] },
        { kind: "action", seconds: 2, lineup: lineup("helper", "founder"), acts: [{ who: "founder", does: "give", to: "helper" }] },
        { kind: "hold", seconds: 0.8, lineup: lineup("helper", "founder"), acts: [] },
      ],
    });
    const r = compile(raw);
    expect(r.errors).toEqual([]);
    const give = r.value.clips.find((c) => c.verb === "give")!;
    expect(give).toBeDefined();
    expect(give.actor).toBe("founder");
    expect(give.params?.to).toBe("helper");
    // The mug was in the founder's hand at the start.
    expect(r.value.actors.find((a) => a.id === "founder")?.prop).toBe("mug");
    // Stage positions: helper left of founder, 340 apart, so the giver steps in to GIVE_REACH (215) of the receiver.
    const helperX = r.value.actors.find((a) => a.id === "helper")!.x!;
    const founderX = r.value.actors.find((a) => a.id === "founder")!.x!;
    expect(founderX - helperX).toBe(340);
    const stepIn = r.value.clips.find((c) => c.actor === "founder" && c.verb === "move" && c.t1 <= give.t0 + 1e-6);
    expect(stepIn?.params?.x).toBe(helperX + 215);
    expect((stepIn?.params?.x as number) - helperX).toBeLessThanOrEqual(230);
    expect(checkScene(r.value, cast())).toEqual([]);
  });

  it("scene 0 opens with the first-mentioned character already on stage (x, no enter clip)", () => {
    const raw = blocking({ start: [], holding: {}, beats: [{ kind: "action", seconds: 2, lineup: ["helper", "founder"], acts: [{ who: "helper", does: "wave" }] }, { kind: "hold", seconds: 0.8 }] });
    const r = compile(raw, 0);
    expect(r.errors).toEqual([]);
    const f = r.value.actors.find((a) => a.id === "founder")!;
    expect(f.x).toBeDefined();
    expect(clipsOf(r, "founder").some((c) => c.verb === "enter")).toBe(false);
    // The other character is not on stage at the start: it walks in.
    expect(r.value.actors.find((a) => a.id === "helper")!.x).toBeUndefined();
    expect(clipsOf(r, "helper").some((c) => c.verb === "enter")).toBe(true);
    // In a later scene the same answer lets the founder walk in.
    const later = compile(raw, 1);
    expect(clipsOf(later, "founder").some((c) => c.verb === "enter")).toBe(true);
  });

  it("entrances come from a side", () => {
    const r = compile(blocking({ start: ["founder"], holding: {} }));
    const enter = clipsOf(r, "helper").find((c) => c.verb === "enter")!;
    expect(["left", "right"]).toContain(enter.params?.from);
    expect(r.value.actors.find((a) => a.id === "helper")!.x).toBeUndefined();
  });

  it("lineup order maps to ascending x", () => {
    for (const order of [["founder", "helper"], ["helper", "founder"]]) {
      const raw = blocking({ start: order, holding: {}, beats: [{ kind: "action", seconds: 2, lineup: order, acts: [{ who: order[0], does: "wave" }] }, { kind: "hold", seconds: 0.8 }] });
      const r = compile(raw);
      const x = (id: string) => r.value.actors.find((a) => a.id === id)!.x!;
      expect(x(order[0])).toBeLessThan(x(order[1]));
      // A pair stands in depth: the lead (founder) downstage, the other a step upstage beside them.
      const row = (id: string) => r.value.actors.find((a) => a.id === id)!.row;
      expect(row("founder")).toBeUndefined();
      expect(row("helper")).toBe("back");
      expect(Math.abs(x(order[1]) - x(order[0]) - UPSTAGE_END * 340)).toBeLessThanOrEqual(1);
    }
  });

  it("a hold beat adds no clips, only time", () => {
    const withActs = blocking({ beats: [...blocking().beats.slice(0, 3), { kind: "hold", seconds: 0.8, lineup: ["founder", "helper"], acts: [{ who: "founder", does: "wave" }, { who: "helper", does: "cheer" }] }] });
    const a = compile(blocking());
    const b = compile(withActs);
    expect(b.value.clips).toEqual(a.value.clips);
  });

  it("every character acts in every non-hold beat, and nobody idles long", () => {
    const raw = blocking({
      start: ["founder", "helper"],
      beats: [
        { kind: "set-up", seconds: 1.5, lineup: ["founder", "helper"], acts: [{ who: "founder", does: "talk", to: "helper" }] },
        { kind: "action", seconds: 2, lineup: ["founder", "helper"], acts: [{ who: "founder", does: "point", to: "helper" }] },
        { kind: "reaction", seconds: 1.5, lineup: ["founder", "helper"], acts: [{ who: "helper", does: "cheer" }] },
        { kind: "hold", seconds: 0.8, lineup: ["founder", "helper"], acts: [] },
      ],
    });
    const r = compile(raw);
    expect(r.errors).toEqual([]);
    const report = actingReport(r.value, cast());
    expect(report.map((x) => x.actor).sort()).toEqual(["founder", "helper"]);
    for (const row of report) {
      expect(row.clips).toBeGreaterThanOrEqual(3);
      expect(row.idle).toBeLessThanOrEqual(1.6);
    }
    // The helper never has a named act in the first two beats, so the filler (a listening motion) covers them.
    const helperDo = clipsOf(r, "helper").filter((c) => c.verb === "do");
    expect(helperDo.length).toBeGreaterThanOrEqual(3);
  });

  it("is deterministic and survives repair unchanged (checkScene)", () => {
    const a = compile(blocking());
    const b = compile(blocking());
    expect(a.value).toEqual(b.value);
    expect(checkScene(a.value, cast())).toEqual([]);
  });

  it("still accepts a clip-level answer with no beats (back-compat)", () => {
    const r = compile({
      duration: 5,
      actors: [{ id: "founder", rig: "founder", x: 900 }],
      clips: [{ actor: "founder", verb: "do", t0: 1, t1: 2.4, params: { motion: "wave" } }],
    });
    expect(r.errors).toEqual([]);
    expect(r.value.clips.map((c) => c.verb)).toEqual(["do"]);
    expect(r.value.camera).toEqual([]);
  });

  it("fits any blocking into 3..8 seconds", () => {
    const long = { start: ["founder"], beats: Array.from({ length: 4 }, (_v, i) => ({ kind: i === 3 ? "hold" : "action", seconds: 3, lineup: ["founder", "helper"], acts: [{ who: "founder", does: "talk" }, { who: "helper", does: "think" }] })) };
    const r = compile(long);
    expect(r.value.duration).toBeLessThanOrEqual(8);
    expect(r.value.duration).toBeGreaterThanOrEqual(3);
    expect(compileBlocking(long, { base: base(), cast: cast(), index: 1 }).scene.duration).toBeLessThanOrEqual(8);
  });

  it("an unknown cast id is ignored rather than failing", () => {
    const r = compile(blocking({ beats: [{ kind: "action", seconds: 2, lineup: ["founder", "ghost"], acts: [{ who: "ghost", does: "wave" }, { who: "founder", does: "wave" }] }, { kind: "hold", seconds: 0.8 }] }));
    expect(r.errors).toEqual([]);
    expect(r.value.actors.map((a) => a.id)).not.toContain("ghost");
  });

  it("uses the clips the engine accepts only", () => {
    const r = compile(blocking());
    const verbs = new Set<Clip["verb"]>(r.value.clips.map((c) => c.verb));
    for (const v of verbs) expect(["enter", "exit", "move", "face", "do", "hold", "give", "emote", "set", "wait"]).toContain(v);
  });
});

describe("repairScene spacing: carrying the same prop", () => {
  it("is exempt from the end spacing check, unlike two characters with nothing in common", () => {
    // Two characters 120 px apart (< MIN_GAP). Both hold the mug at the end: allowed. Otherwise: error.
    const near = (holdBoth: boolean) => {
      const clips = [
        { actor: "founder", verb: "hold", t0: 0.5, t1: 1, params: { prop: "mug" } },
        ...(holdBoth ? [{ actor: "helper", verb: "hold", t0: 0.5, t1: 1, params: { prop: "mug" } }] : []),
      ];
      return { duration: 4, actors: [{ id: "founder", rig: "founder", x: 900 }, { id: "helper", rig: "helper", x: 1020 }, { id: "mug", rig: "mug", x: 960 }], clips };
    };
    const run = (raw: unknown) => checkAnimation(sceneBase({ mentions: [{ castId: "founder", start: 0, end: 3 }, { castId: "helper", start: 4, end: 6 }] }), cast(), 1)({ ...(raw as object), caption: { text: "x" } });
    expect(run(near(false)).errors.join()).toMatch(/spacing: founder \(x 900\) and helper \(x 1020\) end less than 200px apart/);
    expect(run(near(true)).errors.join()).not.toMatch(/spacing/);
  });
});

/* --------------------------------- runWork -------------------------------- */

describe("runWork soft problems", () => {
  const ask = (answers: string[], check: Parameters<typeof runWork<string>>[0]["check"]) => {
    const provider = fakeProvider(answers);
    const p = runWork({ department: "breakdown", system: "s", user: "u", check }, { provider });
    return { provider, p };
  };
  /** Answers "good" are clean, "meh" soft, "bad" hard. */
  const check: Parameters<typeof runWork<string>>[0]["check"] = (json) => {
    const v = String((json as { v: string }).v);
    return { value: v, errors: v === "bad" ? ["broken"] : [], soft: v === "meh" ? ["could be better"] : [] };
  };
  const a = (v: string) => JSON.stringify({ v });

  it("retries once on a soft problem and keeps the better answer; the receipt sums both attempts", async () => {
    const { provider, p } = ask([a("meh"), a("good")], check);
    const r = await p;
    expect(r.value).toBe("good");
    expect(provider.calls).toHaveLength(2);
    expect(provider.calls[1].messages[3].content).toMatch(/could be better/);
    expect(r.receipt).toMatchObject({ attempts: 2, inputTokens: 200, outputTokens: 100 });
  });

  it("does not retry a clean answer", async () => {
    const { provider, p } = ask([a("good")], check);
    expect((await p).receipt.attempts).toBe(1);
    expect(provider.calls).toHaveLength(1);
  });

  it("accepts the usable value when the retry is still soft", async () => {
    const { provider, p } = ask([a("meh"), a("meh")], check);
    const r = await p;
    expect(r.value).toBe("meh");
    expect(provider.calls).toHaveLength(2);
    expect(r.receipt).toMatchObject({ attempts: 2, inputTokens: 200 });
  });

  it("keeps the first usable value when the retry is worse (hard errors or unparseable)", async () => {
    for (const second of [a("bad"), "no json at all"]) {
      const { provider, p } = ask([a("meh"), second], check);
      const r = await p;
      expect(r.value).toBe("meh");
      expect(provider.calls).toHaveLength(2);
      expect(r.receipt).toMatchObject({ attempts: 2, inputTokens: 200, outputTokens: 100 });
    }
  });

  it("a hard error then a soft answer returns the soft value", async () => {
    const { p } = ask([a("bad"), a("meh")], check);
    expect((await p).value).toBe("meh");
  });

  it("two hard failures still throw a retryable DepartmentError with both attempts on the receipt", async () => {
    const { p } = ask([a("bad"), a("bad")], check);
    const err = (await p.catch((e: unknown) => e)) as DepartmentError;
    expect(err).toBeInstanceOf(DepartmentError);
    expect(err.retryable).toBe(true);
    expect(err.receipt?.attempts).toBe(2);
  });
});

/* --------------------------------- notes ---------------------------------- */

describe("shortSummary", () => {
  it("keeps a short sentence and drops the full stop", () => {
    expect(shortSummary("She wears a red scarf.")).toBe("She wears a red scarf");
    expect(shortSummary("  Hair   goes red  ")).toBe("Hair goes red");
  });
  it("keeps only the first sentence", () => {
    expect(shortSummary("Hair goes red. The jacket is now blue.")).toBe("Hair goes red");
  });
  it("cuts a long sentence to its main clause, or at a word boundary within 90 characters", () => {
    expect(shortSummary("She now wears a bright red scarf wrapped twice around her neck, and the ends hang down her back")).toBe("She now wears a bright red scarf wrapped twice around her neck");
    const run = shortSummary("word ".repeat(40));
    expect(run.length).toBeLessThanOrEqual(90);
    expect(run).toMatch(/word$/);
  });
  it("returns an empty string for nothing", () => {
    expect(shortSummary("   ")).toBe("");
  });
});

describe("fixtures stay consistent", () => {
  it("the cast has a character with a grip prop for the blocking fixture", () => {
    expect(founder().kind).toBe("character");
    expect(helper().kind).toBe("character");
    expect(mug().spec?.grip).toBeDefined();
  });
});

/* ---------------------------- blocking: new acts ---------------------------- */

describe("compileBlocking: acts, crowds, props, payoff", () => {
  const board = (): CastItem => mug({ id: "board", name: "Board", spec: { ...mug().spec!, grip: undefined } as never });
  const withBoard = () => [...cast(), board()];
  const mentions = (...ids: string[]) => ids.map((id, i) => ({ castId: id, start: i * 4, end: i * 4 + 3 }));
  const base = (...ids: string[]) => sceneBase({ mentions: mentions(...(ids.length ? ids : ["founder"])) });
  const go = (raw: unknown, o: { ids?: string[]; cast?: CastItem[]; last?: boolean; index?: number } = {}) =>
    compileBlocking(raw, { base: base(...(o.ids ?? [])), cast: o.cast ?? cast(), index: o.index ?? 1, last: o.last });
  type C = { actor: string; verb: string; t0: number; t1: number; params?: Record<string, unknown> };
  const clipsOf = (r: ReturnType<typeof go>, actor: string) => (r.scene.clips as C[]).filter((c) => c.actor === actor);
  const motions = (r: ReturnType<typeof go>, actor: string) => clipsOf(r, actor).filter((c) => c.verb === "do").map((c) => c.params?.motion);
  const one = (acts: unknown[], over: Record<string, unknown> = {}) => ({
    start: ["founder"],
    beats: [
      { kind: "action", seconds: 2, lineup: ["founder"], acts },
      { kind: "hold", seconds: 0.8, lineup: ["founder"], acts: [] },
    ],
    ...over,
  });
  const endX = (r: ReturnType<typeof go>, id: string) => {
    const a = (r.scene.actors as { id: string; x?: number }[]).find((q) => q.id === id)!;
    const last = clipsOf(r, id).filter((c) => c.verb === "move" || c.verb === "enter").pop();
    return (last?.params?.x as number | undefined) ?? a.x!;
  };

  it.each([["press", "press"], ["write", "write"], ["type", "type"], ["putdown", "putdown"], ["sketches", "write"], ["presses", "press"], ["types", "type"], ["puts down", "putdown"]])("accepts act %s as %s", (given, motion) => {
    const holding = motion === "putdown" ? { founder: "mug" } : {};
    const r = go(one([{ who: "founder", does: given }], { holding }));
    expect(motions(r, "founder")).toContain(motion);
    expect(r.notes.join("\n")).not.toMatch(/unknown act/);
  });

  it("write and type are loops lasting about the beat", () => {
    for (const m of ["write", "type"]) {
      const r = go(one([{ who: "founder", does: m }]));
      const c = clipsOf(r, "founder").find((q) => q.params?.motion === m)!;
      expect(c.t1 - c.t0).toBeGreaterThanOrEqual(1.2);
      expect(c.t1 - c.t0).toBeLessThanOrEqual(2.2);
    }
  });

  it.each([["press", 120], ["write", 170], ["type", 170]])("%s at a standing prop walks within reach (%d px) and faces it", (does, reach) => {
    const raw = {
      start: ["founder"],
      beats: [
        { kind: "action", seconds: 2, lineup: ["founder", "board"], acts: [{ who: "founder", does, prop: "board" }] },
        { kind: "hold", seconds: 0.8, lineup: ["founder", "board"], acts: [] },
      ],
    };
    const r = go(raw, { cast: withBoard() });
    const bx = endX(r, "board");
    const fx = endX(r, "founder");
    expect(Math.abs(fx - bx)).toBeLessThanOrEqual(reach + 5);
    const press = clipsOf(r, "founder").find((c) => c.params?.motion === does)!;
    const face = clipsOf(r, "founder").filter((c) => c.verb === "face" && c.t0 <= press.t0);
    const dir = face.pop()?.params?.dir ?? (fx < bx ? "right" : "left");
    expect(dir).toBe(fx < bx ? "right" : "left");
  });

  it("putdown by a holder clears the hold, for every carrier; with nothing held it is ignored with a note", () => {
    const shared = {
      start: ["founder", "helper"],
      beats: [
        { kind: "action", seconds: 2, lineup: ["founder", "helper", "mug"], acts: [{ who: "founder", does: "lift", prop: "mug" }, { who: "helper", does: "lift", prop: "mug" }] },
        { kind: "action", seconds: 2, lineup: ["founder", "helper", "mug"], acts: [{ who: "founder", does: "putdown" }] },
        { kind: "hold", seconds: 0.8, lineup: ["founder", "helper", "mug"], acts: [] },
      ],
    };
    const r = go(shared, { ids: ["founder", "helper", "mug"] });
    for (const id of ["founder", "helper"]) expect(motions(r, id)).toContain("putdown");
    const own = go(one([{ who: "founder", does: "putdown" }], { holding: { founder: "mug" } }));
    expect(motions(own, "founder")).toContain("putdown");
    const none = go(one([{ who: "founder", does: "putdown" }]));
    expect(motions(none, "founder")).not.toContain("putdown");
    expect(none.notes.join("\n")).toMatch(/founder puts down nothing/);
  });

  it("never switches hands: a holder who points, presents, waves or talks gets no hold clip with params.hand", () => {
    for (const does of ["point", "present", "wave", "talk"]) {
      const raw = {
        start: ["founder", "helper"],
        holding: { founder: "mug" },
        beats: [
          { kind: "action", seconds: 2, lineup: ["helper", "founder"], acts: [{ who: "founder", does, to: "helper" }] },
          { kind: "hold", seconds: 0.8, lineup: ["helper", "founder"], acts: [] },
        ],
      };
      const r = go(raw);
      expect((r.scene.clips as C[]).filter((c) => c.verb === "hold" && c.params?.hand !== undefined)).toEqual([]);
      expect(clipsOf(r, "founder").filter((c) => c.verb === "hold")).toEqual([]);
    }
  });

  describe("crowds", () => {
    const crowd = (): CastItem => ({ ...helper(), id: "crowd", name: "Crowd", count: 4 }) as CastItem;
    const big = () => [founder(), helper(), crowd(), mug()];
    const raw = (ids: string[]) => ({
      start: ids,
      beats: [
        { kind: "action", seconds: 2, lineup: ids, acts: [{ who: "founder", does: "talk" }, ...ids.filter((i) => i !== "founder").map((who) => ({ who, does: "nod" }))] },
        { kind: "hold", seconds: 0.8, lineup: ids, acts: [] },
      ],
    });
    type A = { id: string; x?: number; row?: string };
    const actors = (r: ReturnType<typeof go>) => r.scene.actors as A[];
    const gaps = (xs: number[]) => xs.slice(1).map((v, i) => v - xs[i]);

    it("splits groups into a back row above FRONT_MAX bodies; rows keep 200 px apart and back sits in the gaps", () => {
      // The line names everyone, so nobody is sent to the foreground to watch.
      const r = go(raw(["founder", "crowd", "helper"]), { cast: big(), ids: ["founder", "crowd", "helper"] });
      const back = actors(r).filter((a) => a.row === "back");
      const front = actors(r).filter((a) => a.row !== "back");
      expect(back.map((a) => a.id)).toEqual(["crowd-2", "crowd-4"]);
      expect(front.map((a) => a.id).sort()).toEqual(["crowd-1", "crowd-3", "founder", "helper"]);
      const fx = front.map((a) => a.x!).sort((p, q) => p - q);
      const bx = back.map((a) => a.x!).sort((p, q) => p - q);
      for (const g of [...gaps(fx), ...gaps(bx)]) expect(g).toBeGreaterThanOrEqual(200);
      for (const x of bx) expect(fx.some((v, i) => i > 0 && x > fx[i - 1] && x < v)).toBe(true);
      const checked = repairScene(r.scene, { base: base(), cast: big() });
      expect(checked.errors).toEqual([]);
    });

    it("keeps one row at FRONT_MAX bodies or fewer", () => {
      const c = [founder(), helper(), { ...crowd(), count: 3 } as CastItem, mug()];
      const r = go(raw(["founder", "crowd", "helper"]), { cast: c });
      expect(FRONT_MAX).toBe(5);
      // No crowd back row: only the depth stagger, which leaves at least two downstage and never the lead.
      const back = actors(r).filter((a) => a.row === "back");
      expect(back.length).toBeLessThanOrEqual(2);
      expect(back.some((a) => a.id === "founder")).toBe(false);
      expect(actors(r).filter((a) => a.id !== "mug" && !a.row).length).toBeGreaterThanOrEqual(2);
    });

    it("gapXs puts back-row places midway between front-row neighbours", () => {
      expect(gapXs([200, 600, 1000], 0)).toEqual([]);
      expect(gapXs([200, 600, 1000], 2)).toEqual([400, 800]);
      expect(gapXs([1000, 200, 600], 1)).toEqual([800]);
      expect(gapXs([960], 2)).toEqual(slotXs([0, 0]));
      expect(gapXs([200, 600], 3)).toEqual(slotXs([0, 0, 0]));
    });
  });

  describe("stageMentionedProps", () => {
    const ctxOf = (...ids: string[]) => ({ base: base(...ids), cast: withBoard(), index: 1 });
    const parse = (raw: unknown) => {
      const ros = roster(withBoard());
      return { ros, b: parseBlocking(raw, ros) };
    };
    const talk = one([{ who: "founder", does: "talk" }]);

    it("a gripped prop goes into the first mentioned character's hand, who presents it", () => {
      const { ros, b } = parse(talk);
      const added = stageMentionedProps(b, ros, ctxOf("founder", "mug"));
      expect(added).toHaveLength(1);
      expect(b.holding.get("founder")).toBe("mug");
      expect(b.beats[0].acts.some((a) => a.actor === "founder" && a.does === "present")).toBe(true);
    });

    it("a prop with no grip joins the lineup and pulses", () => {
      const { ros, b } = parse(talk);
      const added = stageMentionedProps(b, ros, ctxOf("founder", "board"));
      expect(added).toHaveLength(1);
      expect(b.beats[0].lineup).toContain("board");
      expect(b.beats[0].acts).toContainEqual({ actor: "board", does: "pulse" });
    });

    it("compileBlocking mirrors it in `staged` and the scene", () => {
      const held = go(talk, { ids: ["founder", "mug"] });
      expect(held.staged).toHaveLength(1);
      expect(held.notes).toEqual(expect.arrayContaining(held.staged));
      expect((held.scene.actors as { id: string; prop?: string }[]).find((a) => a.id === "founder")?.prop).toBe("mug");
      expect(motions(held, "founder")).toContain("present");
      const stood = go(talk, { ids: ["founder", "board"], cast: withBoard() });
      expect(stood.staged).toHaveLength(1);
      expect(motions(stood, "board")).toContain("pulse");
    });

    it("adds nothing when the blocking already uses the prop", () => {
      const give = parse(JSON.parse(BLOCKING_ANSWER));
      expect(stageMentionedProps(give.b, give.ros, ctxOf("founder", "mug"))).toEqual([]);
      const presenter = parse(one([{ who: "founder", does: "present" }], { holding: { founder: "mug" } }));
      expect(stageMentionedProps(presenter.b, presenter.ros, ctxOf("founder", "mug"))).toEqual([]);
      const press = parse({ start: ["founder"], beats: [{ kind: "action", seconds: 2, lineup: ["founder", "board"], acts: [{ who: "founder", does: "press", prop: "board" }] }, { kind: "hold", seconds: 0.8 }] });
      expect(stageMentionedProps(press.b, press.ros, ctxOf("founder", "board"))).toEqual([]);
      expect(go(JSON.parse(BLOCKING_ANSWER), { ids: ["founder", "mug"] }).staged).toEqual([]);
    });
  });

  describe("payoff in the last scene", () => {
    const quiet = (r: ReturnType<typeof go>) => {
      const ends = (r.scene.clips as C[]).filter((c) => c.verb !== "exit" && !(c.verb === "do" && ["write", "type", "float", "pulse", "shake", "spin"].includes(String(c.params?.motion)))).map((c) => c.t1);
      return (r.scene.duration as number) - Math.max(0, ...ends);
    };
    const talky = (holding: Record<string, string>) => ({
      start: ["founder", "helper"],
      holding,
      beats: [
        { kind: "set-up", seconds: 1.5, lineup: ["founder", "helper"], acts: [{ who: "founder", does: "talk", to: "helper" }] },
        { kind: "action", seconds: 2, lineup: ["founder", "helper"], acts: [{ who: "founder", does: "talk", to: "helper" }] },
        { kind: "hold", seconds: 0.5, lineup: ["founder", "helper"], acts: [] },
      ],
    });

    it("ends with at least 0.8 s in which no clip is active", () => {
      for (const h of [{}, { founder: "mug" }] as Record<string, string>[]) {
        const r = go(talky(h), { last: true });
        expect(quiet(r)).toBeGreaterThanOrEqual(0.8 - 1e-6);
        const rep = repairScene(r.scene, { base: base(), cast: cast() });
        expect(rep.errors).toEqual([]);
        const live = rep.value.clips.filter((c) => c.verb !== "exit").map((c) => c.t1);
        expect(rep.value.duration - Math.max(...live)).toBeGreaterThanOrEqual(0.8 - 1e-6);
      }
    });

    it("a holder lifts the prop and keeps it overhead; the others clap", () => {
      const r = go(talky({ founder: "mug" }), { last: true });
      const holds = clipsOf(r, "founder").filter((c) => c.verb === "hold");
      expect(holds.length).toBeGreaterThan(0);
      expect(holds.at(-1)!.params).toMatchObject({ prop: "mug", at: "overhead" });
      expect(holds.some((c) => c.params?.at === "hand")).toBe(false);
      expect(motions(r, "helper")).toContain("clap");
      expect(r.notes.join("\n")).toMatch(/payoff/);
    });

    it("without a held prop the named character presents", () => {
      const r = go(talky({}), { last: true });
      expect(motions(r, "founder")).toContain("present");
      expect(r.notes.join("\n")).toMatch(/payoff: founder presents/);
    });

    it("adds nothing when the model's last action already lifts; a present (which returns to rest) still gets a payoff; a non-last scene gets none", () => {
      const lifts = { ...talky({}), beats: [{ kind: "action", seconds: 2, lineup: ["founder", "helper"], acts: [{ who: "founder", does: "lift" }] }, { kind: "hold", seconds: 0.8, lineup: ["founder", "helper"], acts: [] }] };
      expect(go(lifts, { last: true }).notes.join("\n")).not.toMatch(/payoff/);
      const presents = { ...talky({}), beats: [{ kind: "action", seconds: 2, lineup: ["founder", "helper"], acts: [{ who: "founder", does: "present" }] }, { kind: "hold", seconds: 0.8, lineup: ["founder", "helper"], acts: [] }] };
      expect(go(presents, { last: true }).notes.join("\n")).toMatch(/payoff/);
      expect(go(talky({}), { last: false }).notes.join("\n")).not.toMatch(/payoff/);
    });
  });

  describe("caption", () => {
    it("compile gives the model caption or an empty one; repair sets it to the line when short", () => {
      const withCap = go({ ...one([{ who: "founder", does: "talk" }]), caption: "Model words here." });
      expect(withCap.scene.caption).toEqual({ text: "Model words here.", position: "bottom" });
      const without = go(one([{ who: "founder", does: "talk" }]));
      expect(without.scene.caption).toEqual({ text: "", position: "bottom" });
      const r = checkAnimation(base(), cast(), 1)({ ...one([{ who: "founder", does: "talk" }]), caption: "Model words here." });
      expect(r.value.caption?.text).toBe("She hands it to the studio.");
    });
  });
});

/* ------------------------------- prop staging ------------------------------- */

describe("propProblems / mentionedProps", () => {
  const board: CastItem = mug({ id: "board", name: "Board", spec: { ...mug().spec!, grip: undefined } as never });
  const all = [...cast(), board];
  const m = (...ids: string[]) => ids.map((castId, i) => ({ castId, start: i * 4, end: i * 4 + 3 }));
  const clip = (id: string, actor: string, verb: string, t0: number, t1: number, params?: Record<string, unknown>) => ({ id, actor, verb, t0, t1, ...(params ? { params } : {}) }) as Clip;
  const doc = (over: Partial<SceneDoc>, ...ids: string[]) => sceneBase({ mentions: m(...ids), duration: 6, ...over });
  const problems = (d: SceneDoc, c: CastItem[] = all) => propProblems(d, c, d);

  it("mentionedProps lists only mentioned props, once", () => {
    const d = doc({ mentions: [...m("founder", "mug"), { castId: "mug", start: 20, end: 23 }] });
    expect(mentionedProps(d, all)).toEqual(["mug"]);
  });

  it("flags a mentioned prop that is absent", () => {
    expect(problems(doc({ actors: [{ id: "founder", rig: "founder", x: 900 }] }, "founder", "mug")).join()).toMatch(/names mug but it is not in the scene/);
  });

  it("flags a prop that is present but unused", () => {
    const d = doc({ actors: [{ id: "founder", rig: "founder", x: 900, prop: "mug" }] }, "founder", "mug");
    expect(problems(d).join()).toMatch(/mug is on stage but nobody uses it/);
    const stood = doc({ actors: [{ id: "founder", rig: "founder", x: 600 }, { id: "mug", rig: "mug", x: 1200 }] }, "founder", "mug");
    expect(problems(stood).join()).toMatch(/nobody uses it/);
  });

  it("accepts a prop that is held and presented", () => {
    const d = doc({ actors: [{ id: "founder", rig: "founder", x: 900, prop: "mug" }], clips: [clip("c1", "founder", "do", 1, 2.4, { motion: "present" })] }, "founder", "mug");
    expect(problems(d)).toEqual([]);
  });

  it("accepts a prop that is given", () => {
    const d = doc(
      { actors: [{ id: "founder", rig: "founder", x: 800, prop: "mug" }, { id: "helper", rig: "helper", x: 1100 }], clips: [clip("c1", "founder", "give", 1, 2.4, { to: "helper" })] },
      "founder",
      "mug",
    );
    expect(problems(d)).toEqual([]);
  });

  it("accepts a prop that is lifted (hold clip with params.prop)", () => {
    const d = doc(
      { actors: [{ id: "founder", rig: "founder", x: 900 }, { id: "mug", rig: "mug", x: 900 }], clips: [clip("c1", "founder", "hold", 1, 2.2, { prop: "mug", at: "overhead" })] },
      "founder",
      "mug",
    );
    expect(problems(d)).toEqual([]);
  });

  it("accepts a prop actor with its own do clip", () => {
    const d = doc({ actors: [{ id: "founder", rig: "founder", x: 600 }, { id: "mug", rig: "mug", x: 1200 }], clips: [clip("c1", "mug", "do", 1, 2, { motion: "pulse" })] }, "founder", "mug");
    expect(problems(d)).toEqual([]);
  });

  it("accepts a press, write or type by a character within 260 px of a standing prop, not farther", () => {
    for (const motion of ["press", "write", "type"]) {
      const near = doc({ actors: [{ id: "founder", rig: "founder", x: 1000 }, { id: "board", rig: "board", x: 1150 }], clips: [clip("c1", "founder", "do", 1, 2.4, { motion })] }, "founder", "board");
      expect(problems(near)).toEqual([]);
      const far = doc({ actors: [{ id: "founder", rig: "founder", x: 400 }, { id: "board", rig: "board", x: 1500 }], clips: [clip("c1", "founder", "do", 1, 2.4, { motion })] }, "founder", "board");
      expect(problems(far).join()).toMatch(/nobody uses it/);
    }
  });
});

/* -------------------------- checkAnimation soft problems -------------------------- */

describe("checkAnimation soft problems", () => {
  const talk = { start: ["founder"], beats: [{ kind: "action", seconds: 2, lineup: ["founder"], acts: [{ who: "founder", does: "talk" }] }, { kind: "hold", seconds: 0.8, lineup: ["founder"], acts: [] }] };

  it("is quiet when all is well", () => {
    const b = sceneBase({ mentions: [{ castId: "founder", start: 0, end: 3 }] });
    expect(checkAnimation(b, cast(), 1, 3)(JSON.parse(BLOCKING_ANSWER)).soft).toEqual([]);
  });

  it("reports a prop code had to stage", () => {
    const b = sceneBase({ mentions: [{ castId: "founder", start: 0, end: 3 }, { castId: "mug", start: 8, end: 11 }] });
    const r = checkAnimation(b, cast(), 1, 3)(talk);
    expect(r.soft.some((x) => x.startsWith("props:"))).toBe(true);
    expect(r.soft.join()).toMatch(/mug is named in the line but no act uses it/);
    expect(r.soft.some((x) => x.startsWith("caption:"))).toBe(false);
  });

  it("reports a bad caption for a long line", () => {
    const line = "Nexus assigns roles to a team of agents, and the whole film is finished before her coffee cools.";
    const b = sceneBase({ line, mentions: [{ castId: "founder", start: 0, end: 3 }] });
    const bad = checkAnimation(b, cast(), 1, 3)({ ...talk, caption: "Nexus assigns roles; film done before her coffee cools." });
    expect(bad.soft.some((x) => x.startsWith("caption:"))).toBe(true);
    expect(bad.value.caption?.text).toBe(captionFor(line, "").text);
    const good = checkAnimation(b, cast(), 1, 3)({ ...talk, caption: "A team of agents finishes the film before her coffee cools." });
    expect(good.soft.some((x) => x.startsWith("caption:"))).toBe(false);
  });
});
