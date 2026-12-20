import { describe, expect, it } from "vitest";
import type { Clip } from "@/engine/types";
import type { CastItem, SceneDoc } from "@/studio/contract";
import { MAX_EXTRAS } from "./extras";
import { CHARACTER_RAW, SCARF_SVG, cast, founder, helper, mug, sceneBase, walkTime } from "./__fixtures__/answers";
import {
  CAPTION_MAX,
  KEY_HOLD,
  MIN_GAP,
  PROP_SCALE,
  SCENE_MAX,
  characterMotions,
  checkCharacterSpec,
  checkPropSpec,
  checkScene,
  isPale,
  kebabCase,
  propMotions,
  repairCharacterSpec,
  repairPropSpec,
  repairScene,
  repairSet,
  telegraphic,
  captionFor,
  uniqueId,
  walkSeconds,
} from "./validate";

describe("kebabCase / uniqueId", () => {
  it("kebabs plain text and falls back to item", () => {
    expect(kebabCase("The Quick Hands!")).toBe("the-quick-hands");
    expect(kebabCase("  red_scarf  ")).toBe("red-scarf");
    expect(kebabCase("!!!")).toBe("item");
  });
  it("makes ids unique", () => {
    const taken = new Set<string>();
    expect([uniqueId("a", taken), uniqueId("a", taken), uniqueId("a", taken)]).toEqual(["a", "a-2", "a-3"]);
  });
});

describe("repairCharacterSpec", () => {
  it("accepts a good spec with no errors and normalises colours", () => {
    const r = repairCharacterSpec(CHARACTER_RAW);
    expect(r.errors).toEqual([]);
    expect(r.value.hair.color).toBe("#3B2A22");
    expect(r.value.top.color).toBe("#7A7A4A");
    expect(r.value.bottom.color).toBe("#4A4E5A");
    expect(checkCharacterSpec(r.value)).toEqual([]);
  });

  it("clamps build multipliers into 0.85..1.2", () => {
    const r = repairCharacterSpec({ ...CHARACTER_RAW, build: { height: 5, width: 0.1, head: "1.1", limb: "nonsense" } });
    expect(r.value.build).toEqual({ height: 1.2, width: 0.85, head: 1.1, limb: 1 });
    expect(r.errors).toEqual([]);
  });

  it.each([
    ["t-shirt", "tee"],
    ["T-Shirt", "tee"],
    ["Polo", "shirt"],
    ["cardigan", "sweater"],
    ["blazer", "jacket"],
  ])("maps top synonym %s to %s", (given, want) => {
    const r = repairCharacterSpec({ ...CHARACTER_RAW, top: { ...CHARACTER_RAW.top, style: given } });
    expect(r.value.top.style).toBe(want);
    expect(r.errors).toEqual([]);
  });

  it("maps hair, bottom, glasses and beard synonyms", () => {
    const r = repairCharacterSpec({
      ...CHARACTER_RAW,
      hair: { style: "Pony-Tail", color: "#111" },
      bottom: { style: "jeans", color: "navy" },
      face: { brows: false, glasses: "true", beard: "short" },
    });
    expect(r.errors).toEqual([]);
    expect(r.value.hair.style).toBe("ponytail");
    expect(r.value.bottom.style).toBe("trousers");
    expect(r.value.face).toEqual({ brows: false, glasses: "round", beard: "stubble" });
    expect(r.value.hair.color).toBe("#111111");
  });

  it("maps boolean glasses and beard (false -> none, true -> round / full)", () => {
    const r = repairCharacterSpec({ ...CHARACTER_RAW, face: { brows: true, glasses: false, beard: true } });
    expect(r.errors).toEqual([]);
    expect(r.value.face).toEqual({ brows: true, glasses: "none", beard: "full" });
  });

  it("flags an unknown style and a non-colour", () => {
    const r = repairCharacterSpec({ ...CHARACTER_RAW, top: { style: "spacesuit", color: "plaid" }, skin: "banana" });
    expect(r.errors.join("\n")).toMatch(/skin.*not a colour/);
    expect(r.errors.join("\n")).toMatch(/top\.color.*not a colour/);
    expect(r.errors.join("\n")).toMatch(/top\.style/);
  });

  it("flags an empty or missing spec rather than throwing", () => {
    expect(repairCharacterSpec(null).errors.length).toBeGreaterThan(0);
    expect(repairCharacterSpec("nonsense").errors.length).toBeGreaterThan(0);
  });

  it("drops an invalid trim colour silently", () => {
    const r = repairCharacterSpec({ ...CHARACTER_RAW, top: { ...CHARACTER_RAW.top, trim: "nope" } });
    expect(r.value.top.trim).toBeUndefined();
  });

  describe("extras", () => {
    const scarf = { id: "Red Scarf", label: "red scarf", attach: "neck", layer: "front", svg: SCARF_SVG };

    it("keeps a good extra and kebabs its id", () => {
      const r = repairCharacterSpec({ ...CHARACTER_RAW, extras: [scarf] });
      expect(r.errors).toEqual([]);
      expect(r.value.extras).toHaveLength(1);
      expect(r.value.extras[0]).toMatchObject({ id: "red-scarf", attach: "neck", layer: "front" });
    });

    it("truncates more than MAX_EXTRAS extras and reports an error", () => {
      const five = Array.from({ length: 5 }, (_v, i) => ({ ...scarf, id: `s${i}` }));
      const r = repairCharacterSpec({ ...CHARACTER_RAW, extras: five });
      expect(MAX_EXTRAS).toBe(3);
      expect(r.value.extras).toHaveLength(MAX_EXTRAS);
      expect(r.errors.join("\n")).toMatch(/at most 3 extras \(got 5\)/);
    });

    it("makes duplicate extra ids unique", () => {
      const r = repairCharacterSpec({ ...CHARACTER_RAW, extras: [scarf, scarf] });
      expect(r.value.extras.map((e) => e.id)).toEqual(["red-scarf", "red-scarf-2"]);
    });

    it("flags an extra outside the box of its attach point", () => {
      const far = { ...scarf, svg: `<rect x="500" y="-100" width="40" height="40" fill="#B5473A"/>` };
      const r = repairCharacterSpec({ ...CHARACTER_RAW, extras: [far] });
      expect(r.errors.join("\n")).toMatch(/extras\.0: "red scarf" \(attach neck\) spans x 500\.\.540.*keep it within x -31\.\.31, y -174\.\.-106/);
    });

    it("flags an extra that is too high or too low", () => {
      const high = { ...scarf, svg: `<rect x="0" y="-400" width="10" height="10" fill="#B5473A"/>` };
      expect(repairCharacterSpec({ ...CHARACTER_RAW, extras: [high] }).errors.join("\n")).toMatch(/spans x 0\.\.10, y -400\.\.-390; keep it within/);
    });

    it("flags an extra bigger than EXTRA_MAX", () => {
      const big = { ...scarf, attach: "chest", svg: `<rect x="-30" y="-165" width="60" height="85" fill="#B5473A"/>` };
      expect(repairCharacterSpec({ ...CHARACTER_RAW, extras: [big] }).errors.join("\n")).toMatch(/extras\.0: "red scarf" is too big/);
    });

    it("flags a label that names a body part or garment, and one that duplicates a prop", () => {
      const hand = { ...scarf, label: "extra hand", id: "extra-hand" };
      expect(repairCharacterSpec({ ...CHARACTER_RAW, extras: [hand] }).errors.join("\n")).toMatch(/extras\.0: "extra hand" is a body part/);
    });

    it("flags an empty svg and one that is only forbidden content", () => {
      for (const svg of ["", `<script>alert(1)</script>`, `<text>hi</text>`, "   "]) {
        const r = repairCharacterSpec({ ...CHARACTER_RAW, extras: [{ ...scarf, svg }] });
        expect(r.errors.join("\n")).toMatch(/extras\.0: "red scarf" draws nothing/);
      }
    });

    it("sanitises hostile svg but keeps the safe part", () => {
      const r = repairCharacterSpec({ ...CHARACTER_RAW, extras: [{ ...scarf, svg: `<script>x</script><rect onclick="x()" x="0" y="-150" width="10" height="10" fill="red"/>` }] });
      expect(r.errors).toEqual([]);
      expect(r.value.extras[0].svg).not.toMatch(/script|onclick/);
      expect(r.value.extras[0].svg).toContain("#C8553D");
    });

    it("flags an unknown attach point and maps synonyms", () => {
      expect(repairCharacterSpec({ ...CHARACTER_RAW, extras: [{ ...scarf, attach: "tail" }] }).errors.join("\n")).toMatch(/extras\.0\.attach/);
      const inHand = { ...scarf, attach: "hand", label: "pen", id: "pen", svg: `<rect x="10" y="-100" width="8" height="40" fill="#222222"/>` };
      const r = repairCharacterSpec({ ...CHARACTER_RAW, extras: [inHand] });
      expect(r.value.extras[0].attach).toBe("handR");
      expect(r.errors).toEqual([]);
    });
  });
});

describe("repairPropSpec", () => {
  const box = (w: number, h: number) => `<rect x="0" y="0" width="${w}" height="${h}" fill="#C98A5E"/>`;

  it("accepts a drawing inside its box", () => {
    const r = repairPropSpec({ svg: box(80, 60), width: 100, height: 100 });
    expect(r.errors).toEqual([]);
    expect(r.value.width).toBe(100);
    expect(checkPropSpec(r.value)).toEqual([]);
  });

  it("grows the box to hold a drawing that spills a little over", () => {
    const r = repairPropSpec({ svg: box(100, 150), width: 50, height: 50 });
    expect(r.errors).toEqual([]);
    expect(r.value.width).toBeGreaterThanOrEqual(100);
    expect(r.value.height).toBeGreaterThanOrEqual(150);
  });

  it("clamps width and height into 8..240 and defaults missing ones", () => {
    const r = repairPropSpec({ svg: box(10, 10), width: 9999, height: 1 });
    expect(r.value.width).toBe(240);
    expect(r.value.height).toBe(10);
    expect(repairPropSpec({ svg: box(10, 10) }).value).toMatchObject({ width: 120, height: 120 });
  });

  it("clamps the grip into the box and ignores a half grip", () => {
    const r = repairPropSpec({ svg: box(80, 60), width: 100, height: 90, grip: { x: 500, y: -5 } });
    expect(r.value.grip).toEqual({ x: 100, y: 0 });
    expect(repairPropSpec({ svg: box(80, 60), width: 100, height: 90, grip: { x: 5 } }).value.grip).toBeUndefined();
  });

  it("clamps scale", () => {
    expect(repairPropSpec({ svg: box(10, 10), width: 20, height: 20, scale: 99 }).value.scale).toBe(PROP_SCALE.max);
    expect(repairPropSpec({ svg: box(10, 10), width: 20, height: 20, scale: 0 }).value.scale).toBe(PROP_SCALE.min);
    expect([PROP_SCALE.min, PROP_SCALE.max]).toEqual([0.1, 3]);
  });

  it("flags a drawing far outside the box", () => {
    const r = repairPropSpec({ svg: box(400, 50), width: 100, height: 100 });
    expect(r.errors.join("\n")).toMatch(/must stay inside the box/);
  });

  it("flags an empty drawing", () => {
    expect(repairPropSpec({ svg: "", width: 10, height: 10 }).errors.join("\n")).toMatch(/draws nothing/);
    expect(repairPropSpec(undefined).errors.length).toBeGreaterThan(0);
  });
});

describe("repairSet / isPale", () => {
  it("paler-izes dark colours", () => {
    const r = repairSet({ wall: "#000000", floor: "#202020", shape: "disc", shapeColor: "#102030", shapeX: 400 });
    expect(r.errors).toEqual([]);
    expect(isPale(r.value)).toBe(true);
    expect(isPale({ ...r.value, wall: "#000000" })).toBe(false);
    expect(isPale({ ...r.value, floor: "#000000" })).toBe(false);
    expect(isPale({ ...r.value, shapeColor: "#000000" })).toBe(false);
  });

  it("fills defaults, maps shape synonyms and clamps shapeX", () => {
    const d = repairSet({});
    expect(d.errors).toEqual([]);
    expect(isPale(d.value)).toBe(true);
    expect(d.value.shape).toBe("none");
    expect(d.value.shapeX).toBe(1300);
    expect(repairSet({ shape: "circle" }).value.shape).toBe("disc");
    expect(repairSet({ shape: "door" }).value.shape).toBe("arch");
    expect(repairSet({ shape: "triangle" }).value.shape).toBe("none");
    expect(repairSet({ shapeX: 5000 }).value.shapeX).toBe(1920);
    expect(repairSet({ shapeX: -50 }).value.shapeX).toBe(0);
  });

  it("leaves pale colours as they were", () => {
    expect(repairSet({ wall: "#F4EFE6" }).value.wall).toBe("#F4EFE6");
  });

  it("copes with a non-object", () => {
    expect(repairSet(null).errors).toEqual([]);
  });
});

describe("motion catalog readers", () => {
  it("character motions include idle, walk and wave; props are separate", () => {
    const m = characterMotions();
    expect(m).toEqual(expect.arrayContaining(["idle", "walk", "wave"]));
    for (const id of propMotions()) expect(m).not.toContain(id);
  });
});

/* ------------------------------ Scenes ------------------------------ */

const clip = (c: Partial<Clip> & Pick<Clip, "actor" | "verb" | "t0" | "t1">) => c;
const run = (raw: unknown, base: SceneDoc = sceneBase(), c: CastItem[] = cast()) => repairScene(raw, { base, cast: c });

const ENTER_END = Math.round((0.2 + walkTime(440)) * 10) / 10;
const validRaw = () => ({
  duration: 7,
  actors: [{ id: "founder", rig: "founder", facing: 1 }],
  clips: [
    clip({ actor: "founder", verb: "enter", t0: 0.2, t1: ENTER_END, params: { from: "left", x: 300 } }),
    clip({ actor: "founder", verb: "do", t0: ENTER_END + 0.1, t1: ENTER_END + 1.4, params: { motion: "wave" } }),
  ],
});

describe("repairScene", () => {
  it("a valid scene has zero errors, ids c1..cn, a camera, and passes checkScene", () => {
    const r = run(validRaw());
    expect(r.errors).toEqual([]);
    expect(r.value.status).toBe("ready");
    expect(r.value.id).toBe("scene-2");
    expect(r.value.line).toBe(sceneBase().line);
    expect(r.value.clips.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(r.value.actors).toEqual([{ id: "founder", rig: "founder", facing: 1 }]);
    expect(checkScene(r.value, cast())).toEqual([]);
  });

  it("leaves the camera empty (the engine frames the shot) and ignores focusX", () => {
    expect(run(validRaw()).value.camera).toEqual([]);
    expect(run({ ...validRaw(), focusX: 1500 }).value.camera).toEqual([]);
  });

  it("keeps and clamps an explicit camera", () => {
    const r = run({ ...validRaw(), camera: [{ t: -3, x: 5000, y: 540, zoom: 9 }] });
    expect(r.value.camera).toEqual([{ t: 0, x: 1920, y: 540, zoom: 1.4 }]);
  });

  it("clamps duration into 3..8", () => {
    expect(SCENE_MAX).toBe(8);
    expect(run({ ...validRaw(), duration: 99 }).value.duration).toBe(8);
    expect(run({ ...validRaw(), duration: 0.5 }).value.duration).toBeGreaterThanOrEqual(3);
  });

  it("requires MIN_GAP (200) between characters at the end", () => {
    expect(MIN_GAP).toBe(200);
    const two = (gap: number) => run({ duration: 4, actors: [{ id: "founder", rig: "founder", x: 800 }, { id: "helper", rig: "helper", x: 800 + gap }], clips: [] });
    expect(two(MIN_GAP - 10).errors.join("\n")).toMatch(/end less than 200px apart/);
    expect(two(MIN_GAP).errors.join("\n")).not.toMatch(/spacing/);
  });

  it("clamps clip times into the scene", () => {
    const r = run({
      duration: 5,
      actors: [{ id: "founder", rig: "founder", x: 900 }],
      clips: [clip({ actor: "founder", verb: "do", t0: -1, t1: 99, params: { motion: "idle" } })],
    });
    expect(r.errors).toEqual([]);
    expect(r.value.clips[0]).toMatchObject({ t0: 0, t1: 5 });
  });

  it("swaps reversed times and stretches a too-short clip", () => {
    const r = run({
      duration: 5,
      actors: [{ id: "founder", rig: "founder", x: 900 }],
      clips: [clip({ actor: "founder", verb: "do", t0: 2, t1: 1, params: { motion: "idle" } }), clip({ actor: "founder", verb: "do", t0: 3, t1: 3.05, params: { motion: "idle" } })],
    });
    expect(r.value.clips[0]).toMatchObject({ t0: 1, t1: 2 });
    expect(r.value.clips[1].t1 - r.value.clips[1].t0).toBeGreaterThanOrEqual(0.2);
  });

  it("sorts clips by time and numbers them", () => {
    const r = run({
      duration: 6,
      actors: [{ id: "founder", rig: "founder", x: 900 }],
      clips: [
        clip({ actor: "founder", verb: "do", t0: 3, t1: 4, params: { motion: "idle" } }),
        clip({ actor: "founder", verb: "do", t0: 1, t1: 2, params: { motion: "idle" } }),
      ],
    });
    expect(r.value.clips.map((c) => [c.id, c.t0])).toEqual([["c1", 1], ["c2", 3]]);
  });

  it("drops clips for unknown actors", () => {
    const r = run({
      ...validRaw(),
      clips: [...validRaw().clips, clip({ actor: "ghost", verb: "do", t0: 1, t1: 2, params: { motion: "wave" } })],
    });
    expect(r.errors).toEqual([]);
    expect(r.value.clips.every((c) => c.actor === "founder")).toBe(true);
    expect(r.value.clips).toHaveLength(2);
  });

  it("drops actors whose rig is not in the cast, with their clips", () => {
    const r = run({
      ...validRaw(),
      actors: [...validRaw().actors, { id: "stranger", rig: "nobody" }],
      clips: [...validRaw().clips, clip({ actor: "stranger", verb: "do", t0: 1, t1: 2, params: { motion: "wave" } })],
    });
    expect(r.value.actors.map((a) => a.id)).toEqual(["founder"]);
    expect(r.value.clips.some((c) => c.actor === "stranger")).toBe(false);
    expect(r.errors).toEqual([]);
  });

  it("limits actors per rig to the cast count", () => {
    const c = [founder({ count: 2 }), helper(), mug()];
    const three = [1, 2, 3].map((n) => ({ id: `f${n}`, rig: "founder", x: 300 * n }));
    expect(repairScene({ duration: 5, actors: three, clips: [] }, { base: sceneBase(), cast: c }).value.actors).toHaveLength(2);
    expect(run({ duration: 5, actors: three, clips: [] }).value.actors).toHaveLength(1);
  });

  it("rejects an unknown motion id with an error naming it and the catalog", () => {
    const r = run({
      duration: 5,
      actors: [{ id: "founder", rig: "founder", x: 900 }],
      clips: [clip({ actor: "founder", verb: "do", t0: 1, t1: 2, params: { motion: "moonwalk" } })],
    });
    expect(r.errors.join("\n")).toMatch(/motion "moonwalk" is not in the catalog for characters/);
    for (const id of characterMotions()) expect(r.errors.join("\n")).toContain(id);
    expect(r.value.clips).toEqual([]);
  });

  it("rejects an unknown verb and a prop doing a character verb", () => {
    const verb = run({ duration: 5, actors: [{ id: "founder", rig: "founder", x: 900 }], clips: [clip({ actor: "founder", verb: "teleport" as Clip["verb"], t0: 1, t1: 2 })] });
    expect(verb.errors.join("\n")).toMatch(/verb must be one of/);
    const prop = run({ duration: 5, actors: [{ id: "founder", rig: "founder", x: 900 }, { id: "mug", rig: "mug" }], clips: [clip({ actor: "mug", verb: "emote", t0: 1, t1: 2 })] });
    expect(prop.errors.join("\n")).toMatch(/a prop can only/);
  });

  it("requires x for a move", () => {
    const r = run({ duration: 5, actors: [{ id: "founder", rig: "founder", x: 900 }], clips: [clip({ actor: "founder", verb: "move", t0: 1, t1: 3 })] });
    expect(r.errors.join("\n")).toMatch(/params\.x is required/);
  });

  it("staggers simultaneous entrances by at least 0.05 s", () => {
    const r = run({
      duration: 6,
      actors: [{ id: "founder", rig: "founder" }, { id: "helper", rig: "helper" }],
      clips: [
        clip({ actor: "founder", verb: "enter", t0: 1, t1: 1 + walkTime(440), params: { from: "left", x: 300 } }),
        clip({ actor: "helper", verb: "enter", t0: 1, t1: 1 + walkTime(440), params: { from: "right", x: 1620 } }),
      ],
    });
    expect(r.errors).toEqual([]);
    const enters = r.value.clips.filter((c) => c.verb === "enter").sort((a, b) => a.t0 - b.t0);
    expect(enters[1].t0 - enters[0].t0).toBeGreaterThanOrEqual(0.05);
    expect(enters[1].t1 - enters[1].t0).toBeCloseTo(walkTime(440), 5);
  });

  it("extends the duration so the last action is followed by the 0.5 s key hold", () => {
    const r = run({
      duration: 3,
      actors: [{ id: "founder", rig: "founder", x: 900 }],
      clips: [clip({ actor: "founder", verb: "do", t0: 1.5, t1: 2.9, params: { motion: "wave" } })],
    });
    expect(r.errors).toEqual([]);
    expect(r.value.duration).toBeCloseTo(2.9 + KEY_HOLD, 5);
    expect(r.value.camera).toEqual([]);
  });

  it("does not extend for looping motions or exits", () => {
    const r = run({
      duration: 4,
      actors: [{ id: "founder", rig: "founder", x: 900 }],
      clips: [clip({ actor: "founder", verb: "do", t0: 1, t1: 4, params: { motion: "idle" } })],
    });
    expect(r.value.duration).toBe(4);
  });

  it("stretches a walk that is too fast when the time is free", () => {
    const r = run({
      duration: 7,
      actors: [{ id: "founder", rig: "founder" }],
      clips: [clip({ actor: "founder", verb: "enter", t0: 0.5, t1: 0.9, params: { from: "left", x: 1700 } })],
    });
    expect(r.errors.join("\n")).not.toMatch(/too fast to walk/);
    const walk = r.value.clips.find((c) => c.verb === "enter")!;
    expect(walk.t1).toBeGreaterThan(0.9);
    expect(walk.t1 - 0.5).toBeGreaterThanOrEqual(walkSeconds(1840) * 0.4 - 0.1);
    expect(walk.t1).toBeLessThanOrEqual(r.value.duration - KEY_HOLD);
  });

  it("flags a too-fast walk that cannot be stretched (scene too short, or next walk too soon)", () => {
    const short = run({
      duration: 3,
      actors: [{ id: "founder", rig: "founder" }],
      clips: [clip({ actor: "founder", verb: "enter", t0: 1.8, t1: 2.2, params: { from: "left", x: 1700 } })],
    });
    expect(short.errors.join("\n")).toMatch(/too fast to walk/);
    const blocked = run({
      duration: 7,
      actors: [{ id: "founder", rig: "founder" }],
      clips: [
        clip({ actor: "founder", verb: "enter", t0: 0.5, t1: 0.9, params: { from: "left", x: 1700 } }),
        clip({ actor: "founder", verb: "move", t0: 1, t1: 4, params: { x: 900 } }),
      ],
    });
    expect(blocked.errors.join("\n")).toMatch(/too fast to walk/);
  });

  it("flags overlapping walks of one actor", () => {
    const r = run({
      duration: 7,
      actors: [{ id: "founder", rig: "founder", x: 400 }],
      clips: [
        clip({ actor: "founder", verb: "move", t0: 0.5, t1: 4, params: { x: 900 } }),
        clip({ actor: "founder", verb: "move", t0: 2, t1: 5, params: { x: 500 } }),
      ],
    });
    expect(r.errors.join("\n")).toMatch(/starts a walk before the previous one ends/);
  });

  it("flags a character named in the line that has no actor", () => {
    const base = sceneBase({ mentions: [{ castId: "founder", start: 0, end: 3 }, { castId: "helper", start: 4, end: 9 }] });
    const r = run(validRaw(), base);
    expect(r.errors.join("\n")).toMatch(/helper is named in the line but has no actor/);
    expect(r.errors.join("\n")).not.toMatch(/founder is named/);
  });

  it("flags a scene with no actors", () => {
    expect(run({ duration: 5, actors: [], clips: [] }, sceneBase({ mentions: [] })).errors.join("\n")).toMatch(/needs at least one actor/);
  });

  it("captions every scene with its line, word for word, whatever the model wrote", () => {
    const base = sceneBase();
    // the animation's caption always sits at the bottom; only a note (keepIds) may move it
    expect(run({ ...validRaw(), caption: { text: "Founder has story", position: "top" } }, base).value.caption).toEqual({ text: base.line, position: "bottom" });
    expect(repairScene({ ...validRaw(), caption: { text: "x", position: "top" } }, { base, cast: cast(), keepIds: true }).value.caption).toEqual({ text: base.line, position: "top" });
    expect(run({ ...validRaw(), caption: { text: "  " } }, base).value.caption).toEqual({ text: base.line, position: "bottom" });
    expect(run(validRaw(), base).errors.some((e) => e.startsWith("caption"))).toBe(false);
  });

  it("keeps mentions, line and set from the base scene", () => {
    const base = sceneBase();
    const r = run(validRaw(), base);
    expect(r.value.mentions).toEqual(base.mentions);
    expect(r.value.set).toEqual(base.set);
  });

  it("handles garbage input without throwing", () => {
    for (const raw of [null, undefined, "x", 3, [], {}]) expect(() => run(raw)).not.toThrow();
    expect(run(null).errors.length).toBeGreaterThan(0);
  });
});

describe("checkScene", () => {
  it("returns [] for a repaired scene", () => {
    const r = run(validRaw());
    expect(r.errors).toEqual([]);
    expect(checkScene(r.value, cast())).toEqual([]);
  });

  it("flags a clip that ends after the scene", () => {
    const r = run(validRaw());
    const tampered: SceneDoc = { ...r.value, clips: r.value.clips.map((c, i) => (i === 1 ? { ...c, t1: r.value.duration + 2 } : c)) };
    const errors = checkScene(tampered, cast());
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join("\n")).toMatch(/ends after the scene|out of range/);
  });

  it("flags dark set colours", () => {
    const r = run(validRaw());
    const errors = checkScene({ ...r.value, set: { ...r.value.set, wall: "#000000" } }, cast());
    expect(errors.join("\n")).toMatch(/colours must stay pale/);
  });

  it("flags an unknown motion and an out-of-range duration", () => {
    const r = run(validRaw());
    const badMotion: SceneDoc = { ...r.value, clips: r.value.clips.map((c) => (c.verb === "do" ? { ...c, params: { motion: "moonwalk" } } : c)) };
    expect(checkScene(badMotion, cast()).length).toBeGreaterThan(0);
    expect(checkScene({ ...r.value, duration: 50 }, cast()).length).toBeGreaterThan(0);
  });
});

describe("captionFor / telegraphic", () => {
  const long = "Nexus assigns roles to a team of agents, and the whole film is finished before her coffee cools.";
  it("keeps a line of up to 90 characters verbatim, whatever is proposed", () => {
    const line = "She hands it to the studio.";
    expect(captionFor(line, "Something else entirely here.")).toEqual({ text: line });
    expect(captionFor(line, "")).toEqual({ text: line });
    const edge = "a".repeat(CAPTION_MAX - 5) + " end.";
    expect(edge).toHaveLength(CAPTION_MAX);
    expect(captionFor(edge, "x")).toEqual({ text: edge });
  });
  it("accepts a good plain sentence for a longer line", () => {
    const r = captionFor(long, "A team of agents finishes the film before her coffee cools.");
    expect(r.problem).toBeUndefined();
    expect(r.text).toBe("A team of agents finishes the film before her coffee cools.");
  });
  it("refuses a telegraphic proposal and cuts the line in code", () => {
    for (const bad of ["Nexus assigns roles; film done before her coffee cools.", "Nexus assigns roles, film finished, coffee still warm"]) {
      const r = captionFor(long, bad);
      expect(r.problem).toBeTruthy();
      expect(r.text.length).toBeLessThanOrEqual(CAPTION_MAX);
      expect(r.text.endsWith("…")).toBe(true);
    }
  });
  it("refuses an empty or overlong proposal", () => {
    for (const p of ["", "  ", long]) {
      const r = captionFor(long, p);
      expect(r.problem).toBeTruthy();
      expect(r.text.length).toBeLessThanOrEqual(CAPTION_MAX);
      expect(r.text.endsWith("…")).toBe(true);
    }
  });
  it("telegraphic spots semicolons, short text and dropped small words", () => {
    expect(telegraphic("Roles done; film finished.")).toMatch(/semicolon/);
    expect(telegraphic("Too short")).toMatch(/short/);
    expect(telegraphic("Nexus assigns roles, film finishes quickly")).toMatch(/small words/);
    expect(telegraphic("The team finishes the film before her coffee cools.")).toBeNull();
  });
  it("repairScene's caption is always captionFor(line, model text)", () => {
    const base = sceneBase({ line: long });
    const bad = repairScene({ ...validRaw(), caption: { text: "Nexus assigns roles; film done." } }, { base, cast: cast() });
    expect(bad.value.caption?.text).toBe(captionFor(long, "Nexus assigns roles; film done.").text);
    expect(bad.value.caption?.text.endsWith("…")).toBe(true);
    const good = repairScene({ ...validRaw(), caption: { text: "A team of agents finishes the film before her coffee cools." } }, { base, cast: cast() });
    expect(good.value.caption?.text).toBe("A team of agents finishes the film before her coffee cools.");
    const short = repairScene({ ...validRaw(), caption: { text: "Whatever" } }, { base: sceneBase(), cast: cast() });
    expect(short.value.caption?.text).toBe("She hands it to the studio.");
  });
});
