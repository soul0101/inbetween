import { describe, expect, it } from "vitest";
import type { PlaceSpec, SetPiece } from "@/engine/spec";
import { deltaE, lightness } from "./color";
import {
  CLEAR,
  CLEAR_LOW_MAX,
  isLow,
  CORNER,
  DRAWN_MAX,
  HEAD_Y,
  PIECES,
  WALL_COSTUME_DE,
  WALL_L,
  checkPlaceSpec,
  defaultPlace,
  dressPlace,
  inferTime,
  pieceKinds,
  pieceRule,
  placeProblems,
  settleWall,
} from "./places";
import { placeSpecSchema } from "./schemas";

const TOPS = ["#B5473A", "#5B7FA6", "#7A7A4A"];
const BOX = `<rect x="10" y="10" width="100" height="100" fill="#C98A5E"/>`;
const piece = (kind: string, plane: string, x: number, y?: number, extra: Record<string, unknown> = {}) => ({ kind, plane, x, ...(y !== undefined ? { y } : {}), ...extra });

const INTERIOR = {
  kind: "interior",
  time: "day",
  wall: { color: "#8FB0A8", pattern: "plain", accent: "#6F928A" },
  ground: { color: "#A8784E", pattern: "boards" },
  view: "city",
  pieces: [
    piece("window", "wall", 270, 330),
    piece("whiteboard", "wall", 1600, 300),
    piece("frame", "wall", 760, 250),
    piece("bookcase", "floor", 200),
    piece("desk", "floor", 1650),
    piece("plant", "front", 100),
  ],
};

/** A handful of varied answers, good and bad, that must all come out clean. */
const ANSWERS: Record<string, unknown> = {
  good: INTERIOR,
  synonyms: { ...INTERIOR, pieces: [piece("board", "wall", 300, 300), piece("lamp", "floor", 200), piece("potted-plant", "floor", 1700), piece("monitor", "wall", 1550, 280), piece("painting", "wall", 1000, 200)] },
  "outdoor pieces indoors": { ...INTERIOR, pieces: [...INTERIOR.pieces, piece("tree", "mid", 700), piece("streetlamp", "mid", 900)] },
  "all in the middle": {
    ...INTERIOR,
    pieces: [piece("desk", "floor", 960), piece("sofa", "floor", 800), piece("table", "floor", 1100), piece("whiteboard", "wall", 960, 450), piece("screen", "wall", 900, 500), piece("poster", "wall", 1000, 400)],
  },
  "wall matches a costume": { ...INTERIOR, wall: { color: "#5B7FA6", pattern: "stripes", accent: "#5B7FA6" } },
  "wall too dark": { ...INTERIOR, wall: { color: "#101820", pattern: "brick", accent: "#000000" }, ground: { color: "#101820", pattern: "carpet" } },
  "wall too pale and loud": { ...INTERIOR, wall: { color: "#FFFFFF", pattern: "tiles", accent: "#FF00FF" }, ground: { color: "#FFFFFF", pattern: "tiles" } },
  "twelve pieces": {
    ...INTERIOR,
    pieces: [
      piece("window", "wall", 330, 380), piece("frame", "wall", 1500, 250), piece("clock", "wall", 960, 200), piece("poster", "wall", 130, 280),
      piece("bookcase", "floor", 180), piece("plant", "floor", 480), piece("desk", "floor", 1650), piece("floor-lamp", "floor", 1450),
      piece("rug", "floor", 960), piece("sofa", "floor", 800), piece("plant", "front", 80), piece("chair", "front", 1840),
    ],
  },
  exterior: {
    kind: "exterior",
    time: "dusk",
    ground: { color: "#8E9A6A", pattern: "grass" },
    view: "hills",
    pieces: [piece("tree", "mid", 260), piece("bench", "mid", 1500), piece("window", "wall", 900, 300), piece("shelf", "wall", 700, 300), piece("bush", "front", 960), piece("bush", "front", 1000)],
  },
  "bare interior": { kind: "interior", wall: { color: "#7FA3A8" }, pieces: [] },
  "no kind, odd fields": { time: "teatime", view: "mars", wall: { color: "blue", pattern: "zigzag" }, ground: { pattern: "lava" }, pieces: [piece("sofa", "floor", 960), { kind: "spaceship" }, null] },
  "too many front pieces": { ...INTERIOR, pieces: [...INTERIOR.pieces, piece("plant", "front", 1000), piece("chair", "front", 1900), piece("boxes", "front", 500)] },
};

describe("dressPlace: every answer ends clean", () => {
  it.each(Object.keys(ANSWERS))("%s", (name) => {
    const r = dressPlace(ANSWERS[name], { tops: TOPS });
    expect(placeProblems(r.spec, TOPS)).toEqual([]);
    expect(placeSpecSchema.safeParse(r.spec).success).toBe(true);
    expect(checkPlaceSpec(r.spec, TOPS)).toEqual([]);
    expect(r.spec.pieces.length).toBeGreaterThanOrEqual(PIECES.min);
    expect(r.spec.pieces.length).toBeLessThanOrEqual(PIECES.max);
    // piece ids are unique
    expect(new Set(r.spec.pieces.map((p) => p.id)).size).toBe(r.spec.pieces.length);
  });

  it("leaves a clean answer alone", () => {
    const r = dressPlace(INTERIOR, { tops: TOPS });
    expect(r.errors).toEqual([]);
    expect(r.spec.time).toBe("day");
    expect(r.spec.pieces.find((p) => p.kind === "window")).toMatchObject({ plane: "wall", x: 270, y: 330 });
  });

  it("is deterministic and idempotent: dressing a dressed place changes nothing", () => {
    const once = dressPlace(INTERIOR, { tops: TOPS }).spec;
    expect(dressPlace(INTERIOR, { tops: TOPS }).spec).toEqual(once);
    expect(dressPlace(once, { tops: TOPS }).spec).toEqual(once);
  });
});

describe("dressPlace: pieces", () => {
  it("maps synonyms to library kinds and drops what has no kind", () => {
    const r = dressPlace(ANSWERS.synonyms, { tops: TOPS });
    const kinds = r.spec.pieces.map((p) => p.kind);
    expect(kinds).toContain("whiteboard");
    expect(kinds).toContain("floor-lamp");
    expect(kinds).toContain("screen");
    expect(r.fixes.join("\n")).not.toMatch(/painting|monitor|potted|board.*not in the library/);
    expect(kinds).toContain("plant");
    const odd = dressPlace(ANSWERS["no kind, odd fields"], { tops: TOPS });
    expect(odd.fixes.join("\n")).toMatch(/spaceship.*not in the library/);
    expect(odd.spec.pieces.every((p) => pieceKinds().includes(p.kind))).toBe(true);
  });

  it("drops outdoor pieces from an interior and wall pieces from an exterior", () => {
    const inside = dressPlace(ANSWERS["outdoor pieces indoors"], { tops: TOPS });
    expect(inside.spec.pieces.some((p) => ["tree", "streetlamp"].includes(p.kind))).toBe(false);
    expect(inside.fixes.join("\n")).toMatch(/tree is an outdoor piece/);
    const outside = dressPlace(ANSWERS.exterior, { tops: TOPS });
    expect(outside.spec.pieces.some((p) => p.plane === "wall")).toBe(false);
    expect(outside.spec.wall).toBeUndefined();
    expect(outside.spec.pieces.some((p) => p.kind === "window" || p.kind === "shelf")).toBe(false);
    expect(outside.fixes.join("\n")).toMatch(/window hangs on a wall/);
    expect(outside.spec.time).toBe("dusk");
  });

  it("corrects a plane the kind cannot be on", () => {
    const r = dressPlace({ ...INTERIOR, pieces: [...INTERIOR.pieces, piece("bookcase", "wall", 500, 300), piece("tree", "mid", 900)] }, { tops: TOPS });
    const bookcase = r.spec.pieces.filter((p) => p.kind === "bookcase");
    expect(bookcase.every((p) => p.plane === "floor")).toBe(true);
    expect(r.fixes.join("\n")).toMatch(/plane "wall" changed to floor/);
    // an interior has no "mid" plane
    expect(r.spec.pieces.some((p) => p.plane === "mid")).toBe(false);
  });

  it("lets one low piece stand in the middle third, sends tall ones to the sides (a rug is exempt) and hangs wall pieces above head height", () => {
    const r = dressPlace({ ...ANSWERS["all in the middle"] as object, pieces: [...(ANSWERS["all in the middle"] as { pieces: unknown[] }).pieces, piece("rug", "floor", 960), piece("bookcase", "floor", 1000)] }, { tops: TOPS });
    const hitsOf = (p: SetPiece) => {
      const w = pieceRule(p.kind)!.width * (p.scale ?? 1);
      return p.x + w / 2 > CLEAR.from && p.x - w / 2 < CLEAR.to;
    };
    const inMiddle = r.spec.pieces.filter((p) => p.plane === "floor" && p.kind !== "rug" && hitsOf(p));
    expect(inMiddle.length).toBeLessThanOrEqual(CLEAR_LOW_MAX);
    expect(inMiddle.every((p) => isLow(p))).toBe(true);
    // the model's first low piece keeps its place at the back of the stage
    expect(r.spec.pieces.find((p) => p.kind === "desk")?.x).toBe(960);
    const bookcase = r.spec.pieces.find((p) => p.kind === "bookcase");
    if (bookcase) expect(hitsOf(bookcase)).toBe(false);
    for (const p of r.spec.pieces) if (p.plane === "wall" && hitsOf(p)) expect(p.y!, p.id).toBeLessThan(HEAD_Y);
    const rug = r.spec.pieces.find((p) => p.kind === "rug")!;
    expect(rug.x).toBe(960);
    expect(r.fixes.length).toBeGreaterThan(0);
  });

  it("lifts a wall piece in the middle third that hangs at head height", () => {
    const r = dressPlace({ ...INTERIOR, pieces: [...INTERIOR.pieces, piece("clock", "wall", 960, 450)] }, { tops: TOPS });
    const clock = r.spec.pieces.find((p) => p.kind === "clock")!;
    const w = pieceRule("clock")!.width;
    const inMiddle = clock.x + w / 2 > CLEAR.from && clock.x - w / 2 < CLEAR.to;
    if (inMiddle) expect(clock.y).toBeLessThan(HEAD_Y);
    expect(placeProblems(r.spec, TOPS)).toEqual([]);
  });

  it("leaves no overlaps on a plane: two pieces at one spot are moved apart or one is left out", () => {
    const r = dressPlace({ ...INTERIOR, pieces: [...INTERIOR.pieces, piece("sofa", "floor", 200), piece("table", "floor", 210)] }, { tops: TOPS });
    expect(placeProblems(r.spec, TOPS).filter((p) => /overlaps/.test(p))).toEqual([]);
    expect(r.fixes.join("\n")).toMatch(/moved to x|left out/);
  });

  it("gives an interior at least one window and three wall pieces", () => {
    const r = dressPlace({ kind: "interior", wall: { color: "#7FA3A8" }, pieces: [piece("desk", "floor", 200), piece("sofa", "floor", 1650)] }, { tops: TOPS });
    expect(r.spec.pieces.some((p) => p.kind === "window")).toBe(true);
    expect(r.spec.pieces.filter((p) => p.plane === "wall").length).toBeGreaterThanOrEqual(3);
    expect(r.fixes.join("\n")).toMatch(/added a window/i);
  });

  it("puts a floor or mid piece on each side of the cast", () => {
    const r = dressPlace({ ...INTERIOR, pieces: [piece("window", "wall", 330, 380), piece("frame", "wall", 1500, 250), piece("clock", "wall", 960, 200), piece("plant", "front", 100)] }, { tops: TOPS });
    expect(r.spec.pieces.some((p) => p.plane === "floor" && p.x < CLEAR.from)).toBe(true);
    expect(r.spec.pieces.some((p) => p.plane === "floor" && p.x > CLEAR.to)).toBe(true);
    const ext = dressPlace({ kind: "exterior", ground: { color: "#8E9A6A", pattern: "grass" }, pieces: [piece("tree", "mid", 200)] }, { tops: TOPS });
    expect(ext.spec.pieces.some((p) => p.plane === "mid" && p.x > CLEAR.to)).toBe(true);
  });

  it("keeps one or two foreground pieces, in the corners", () => {
    for (const name of ["good", "too many front pieces", "exterior", "bare interior", "twelve pieces"]) {
      const fronts = dressPlace(ANSWERS[name], { tops: TOPS }).spec.pieces.filter((p) => p.plane === "front");
      expect(fronts.length, name).toBeGreaterThanOrEqual(1);
      expect(fronts.length, name).toBeLessThanOrEqual(2);
      for (const f of fronts) expect(f.x <= CORNER || f.x >= 1920 - CORNER, `${name} ${f.id} at ${f.x}`).toBe(true);
    }
    // a front piece asked for at the centre is moved to a corner
    const r = dressPlace({ ...INTERIOR, pieces: [...INTERIOR.pieces.filter((p) => p.plane !== "front"), piece("plant", "front", 960)] }, { tops: TOPS });
    const f = r.spec.pieces.find((p) => p.plane === "front")!;
    expect(f.x <= 300 || f.x >= 1620).toBe(true);
  });

  it("ends a twelve-piece answer with at most nine and no problems", () => {
    const r = dressPlace(ANSWERS["twelve pieces"], { tops: TOPS });
    expect(r.spec.pieces.length).toBeLessThanOrEqual(9);
    expect(r.fixes.join("\n")).toMatch(/more than 9 pieces/);
    expect(placeProblems(r.spec, TOPS)).toEqual([]);
  });

  it("clamps scale to 0.6..1.6 and keeps wall y within 120..600", () => {
    const r = dressPlace({ ...INTERIOR, pieces: [piece("window", "wall", 330, 9000, { scale: 5 }), ...INTERIOR.pieces.slice(1)] }, { tops: TOPS });
    const w = r.spec.pieces.find((p) => p.kind === "window")!;
    expect(w.scale ?? 1).toBeLessThanOrEqual(1.6);
    expect(w.y!).toBeLessThanOrEqual(600);
    expect(w.y!).toBeGreaterThanOrEqual(120);
  });

  it("harmonises piece colours: no piece sits on the wall's own colour", () => {
    const r = dressPlace({ ...INTERIOR, pieces: INTERIOR.pieces.map((p) => ({ ...p, color: "#8FB0A8" })) }, { tops: TOPS });
    for (const p of r.spec.pieces) expect(deltaE(p.color!, r.spec.wall!.color), p.id).toBeGreaterThanOrEqual(10 - 0.5);
  });
});

describe("dressPlace: drawn pieces", () => {
  const drawn = (x: number, svg: string, extra: Record<string, unknown> = {}) => piece("drawn", "floor", x, undefined, { svg, width: 120, height: 120, ...extra });

  it("keeps a drawn piece with sanitised SVG and a box", () => {
    const dirty = `<g onclick="x()"><script>alert(1)</script>${BOX}<text>hi</text></g>`;
    const r = dressPlace({ ...INTERIOR, pieces: [...INTERIOR.pieces, drawn(1700, dirty)] }, { tops: TOPS });
    const p = r.spec.pieces.find((q) => q.kind === "drawn");
    expect(p).toBeDefined();
    expect(p!.svg).not.toMatch(/script|onclick|<text/);
    expect(p!.svg).toMatch(/<rect/);
    expect(p!.width).toBeGreaterThan(0);
    expect(p!.width!).toBeLessThanOrEqual(400);
    expect(placeSpecSchema.safeParse(r.spec).success).toBe(true);
  });

  it("allows at most two drawn pieces", () => {
    const three = [drawn(150, BOX, { id: "a" }), drawn(1750, BOX, { id: "b" }), drawn(1600, BOX, { id: "c" })];
    const r = dressPlace({ ...INTERIOR, pieces: [...INTERIOR.pieces.slice(0, 3), ...three, piece("plant", "front", 100)] }, { tops: TOPS });
    expect(r.spec.pieces.filter((p) => p.kind === "drawn").length).toBeLessThanOrEqual(DRAWN_MAX);
    expect(r.fixes.join("\n")).toMatch(/at most 2 drawn pieces/);
    expect(placeProblems(r.spec, TOPS)).toEqual([]);
  });

  it("drops a drawn piece that draws nothing or spills outside 400", () => {
    const empty = dressPlace({ ...INTERIOR, pieces: [...INTERIOR.pieces, drawn(1700, `<text>hi</text>`)] }, { tops: TOPS });
    expect(empty.spec.pieces.some((p) => p.kind === "drawn")).toBe(false);
    expect(empty.fixes.join("\n")).toMatch(/draws nothing/);
    const spill = dressPlace({ ...INTERIOR, pieces: [...INTERIOR.pieces, drawn(1700, `<rect x="0" y="0" width="900" height="100" fill="#C98A5E"/>`)] }, { tops: TOPS });
    expect(spill.spec.pieces.some((p) => p.kind === "drawn")).toBe(false);
    expect(spill.fixes.join("\n")).toMatch(/spills outside/);
  });
});

describe("dressPlace: colours", () => {
  it("brings the wall to a middle value, whatever the model wrote", () => {
    for (const name of ["wall too dark", "wall too pale and loud", "good"]) {
      const l = lightness(dressPlace(ANSWERS[name], { tops: TOPS }).spec.wall!.color);
      expect(l, name).toBeGreaterThanOrEqual(WALL_L.min - 0.01);
      expect(l, name).toBeLessThanOrEqual(WALL_L.max + 0.01);
    }
  });

  it("moves a wall that matches a costume apart from every costume", () => {
    const r = dressPlace(ANSWERS["wall matches a costume"], { tops: TOPS });
    for (const t of TOPS) expect(deltaE(r.spec.wall!.color, t)).toBeGreaterThanOrEqual(WALL_COSTUME_DE);
    expect(r.spec.wall!.color).not.toBe("#5B7FA6");
    expect(r.fixes.join("\n")).toMatch(/wall hue moved|wall made neutral/);
  });

  it("makes the ground differ from the wall, and darker/apart when the model matched them", () => {
    for (const name of ["wall too dark", "wall too pale and loud"]) {
      const s = dressPlace(ANSWERS[name], { tops: TOPS }).spec;
      expect(deltaE(s.ground.color, s.wall!.color), name).toBeGreaterThanOrEqual(14 - 0.5);
    }
    const dark = dressPlace({ ...INTERIOR, ground: { color: "#8FB0A8", pattern: "boards" } }, { tops: TOPS }).spec;
    expect(lightness(dark.ground.color)).toBeLessThan(lightness(dark.wall!.color));
  });

  it("falls back from unknown patterns, views and times", () => {
    const r = dressPlace(ANSWERS["no kind, odd fields"], { tops: TOPS, time: "night" });
    expect(r.spec.kind).toBe("interior");
    expect(r.spec.time).toBe("night");
    expect(r.spec.view).toBe("city");
    expect(r.spec.wall!.pattern).toBe("plain");
    expect(r.spec.ground.pattern).toBe("boards");
  });

  it("uses the model's valid time over the script's", () => {
    expect(dressPlace({ ...INTERIOR, time: "dusk" }, { tops: [], time: "night" }).spec.time).toBe("dusk");
    expect(dressPlace({ ...INTERIOR, time: undefined }, { tops: [] }).spec.time).toBe("morning");
    expect(dressPlace(ANSWERS.exterior, { tops: [] }).spec.time).toBe("dusk");
    expect(dressPlace({ ...(ANSWERS.exterior as object), time: undefined }, { tops: [] }).spec.time).toBe("day");
  });
});

describe("settleWall", () => {
  it("reports a missing colour and gives a middle value", () => {
    const r = settleWall(null, []);
    expect(r.fixed.join()).toMatch(/missing/);
    expect(lightness(r.color)).toBeGreaterThanOrEqual(WALL_L.min - 0.01);
  });

  it("keeps a good wall as it is", () => {
    const r = settleWall("#8FB0A8", ["#B5473A"]);
    expect(r.fixed).toEqual([]);
    expect(deltaE(r.color, "#8FB0A8")).toBeLessThan(2);
  });

  it("moves the hue away from a matching costume, keeping the value", () => {
    const wall = "#7FA3A8";
    const r = settleWall(wall, [wall]);
    expect(deltaE(r.color, wall)).toBeGreaterThanOrEqual(WALL_COSTUME_DE);
    expect(r.fixed.join()).toMatch(/hue moved/);
    expect(Math.abs(lightness(r.color) - lightness(wall))).toBeLessThan(0.12);
  });

  it("stands apart from every costume at once", () => {
    const tops = ["#C8553D", "#5B7FA6", "#6E8B5E", "#D9874A", "#7D6B9A", "#E3B85B"];
    const r = settleWall("#6E8B5E", tops);
    for (const t of tops) expect(deltaE(r.color, t)).toBeGreaterThanOrEqual(WALL_COSTUME_DE - 1);
  });
});

describe("unusable answers and defaults", () => {
  it("an empty answer returns errors", () => {
    for (const raw of [{}, null, undefined, "nope", []]) expect(dressPlace(raw, { tops: TOPS }).errors.length, String(raw)).toBeGreaterThan(0);
  });

  it("an answer with only a wall colour is usable", () => {
    expect(dressPlace({ wall: { color: "#7FA3A8" } }, { tops: TOPS }).errors).toEqual([]);
  });

  it("defaultPlace always yields a place without problems, interior or exterior, with the time from the words", () => {
    const interior = defaultPlace({ name: "Studio", features: ["warm light", "tall window"] }, TOPS);
    expect(interior.kind).toBe("interior");
    const street = defaultPlace({ name: "Street corner", features: ["night", "wet pavement"] }, TOPS);
    expect(street.kind).toBe("exterior");
    expect(street.time).toBe("night");
    const forced = defaultPlace({ name: "Garden", features: [] }, TOPS, "golden");
    expect(forced.time).toBe("golden");
    for (const spec of [interior, street, forced, defaultPlace({ name: "", features: [] }, TOPS)]) {
      expect(placeProblems(spec, TOPS)).toEqual([]);
      expect(placeSpecSchema.safeParse(spec).success).toBe(true);
    }
  });

  it("defaultPlace keeps the wall apart from costumes even when they match its colour", () => {
    const spec = defaultPlace({ name: "Studio", features: [] }, ["#7FA3A8", "#5E8288"]);
    expect(placeProblems(spec, ["#7FA3A8", "#5E8288"])).toEqual([]);
  });
});

describe("placeProblems / checkPlaceSpec", () => {
  const good = () => dressPlace(INTERIOR, { tops: TOPS }).spec;
  const withPieces = (pieces: SetPiece[]): PlaceSpec => ({ ...good(), pieces });
  const sp = (o: Omit<SetPiece, "label"> & { label?: string }): SetPiece => ({ label: o.kind, ...o });

  it("passes a dressed place and says what is wrong with a broken one", () => {
    expect(placeProblems(good(), TOPS)).toEqual([]);
    expect(placeProblems(withPieces(good().pieces.slice(0, 2)), TOPS).join("\n")).toMatch(/pieces: 2, want 4 to 9/);
    const tall = withPieces([...good().pieces.filter((p) => !(p.plane === "floor" && p.x > 400 && p.x < 1500)), sp({ id: "b", kind: "bookcase", plane: "floor", x: 960 })].slice(0, 9));
    expect(placeProblems(tall, TOPS).join("\n")).toMatch(/a tall piece in the middle third/);
    const two = withPieces([...good().pieces.filter((p) => !(p.plane === "floor" && p.x > 400 && p.x < 1500)), sp({ id: "d", kind: "desk", plane: "floor", x: 760 }), sp({ id: "s", kind: "sofa", plane: "floor", x: 1300 })]);
    expect(placeProblems(two, TOPS).join("\n")).toMatch(/2 low pieces in the middle third/);
    expect(isLow(sp({ id: "s", kind: "sofa", plane: "floor", x: 960 }))).toBe(true);
    expect(isLow(sp({ id: "b", kind: "bookcase", plane: "floor", x: 960 }))).toBe(false);
    const head = withPieces([...good().pieces.slice(0, 5), sp({ id: "f", kind: "frame", plane: "wall", x: 960, y: 450 })]);
    expect(placeProblems(head, TOPS).join("\n")).toMatch(/head height/);
    const centreFront = withPieces(good().pieces.map((p) => (p.plane === "front" ? { ...p, x: 960 } : p)));
    expect(placeProblems(centreFront, TOPS).join("\n")).toMatch(/foreground piece reaches into the stage/);
  });

  it("flags a wall too close to a costume and one that is not a middle value", () => {
    const near = { ...good(), wall: { ...good().wall!, color: "#5B7FA6" } };
    expect(placeProblems(near, TOPS).join("\n")).toMatch(/too close to costume #5B7FA6/);
    const dark = { ...good(), wall: { ...good().wall!, color: "#101010" } };
    expect(placeProblems(dark, []).join("\n")).toMatch(/not a middle value/);
  });

  it("flags a missing window, too few wall pieces, a bare side and overlaps", () => {
    const noWindow = withPieces(good().pieces.filter((p) => p.kind !== "window").concat(sp({ id: "x", kind: "frame", plane: "wall", x: 700, y: 250 })));
    expect(placeProblems(noWindow, TOPS).join("\n")).toMatch(/needs a window/);
    const few = withPieces(good().pieces.filter((p) => p.plane !== "wall").concat(sp({ id: "w", kind: "window", plane: "wall", x: 330, y: 380 }), sp({ id: "p", kind: "plant", plane: "front", x: 90 })));
    expect(placeProblems(few, TOPS).join("\n")).toMatch(/three wall pieces/);
    const oneSide = withPieces(good().pieces.filter((p) => !(p.plane === "floor" && p.x > CLEAR.to)).concat(sp({ id: "w2", kind: "poster", plane: "wall", x: 1700, y: 300 })));
    expect(placeProblems(oneSide, TOPS).join("\n")).toMatch(/each side/);
    const a = good().pieces.find((p) => p.plane === "floor")!;
    const overlapping = withPieces([...good().pieces.filter((p) => p !== a), a, { ...a, id: "twin" }].slice(0, 9));
    expect(placeProblems(overlapping, TOPS).join("\n")).toMatch(/overlaps/);
  });

  it("checkPlaceSpec reads the contract shape first, then the dressing rules", () => {
    expect(checkPlaceSpec(good(), TOPS)).toEqual([]);
    expect(checkPlaceSpec({ kind: "interior" }, TOPS).length).toBeGreaterThan(0);
    expect(checkPlaceSpec(null, TOPS).length).toBeGreaterThan(0);
    expect(checkPlaceSpec({ ...good(), pieces: good().pieces.slice(0, 3) }, TOPS).length).toBeGreaterThan(0);
    expect(checkPlaceSpec({ ...good(), wall: { ...good().wall!, color: "#5B7FA6" } }, TOPS).join("\n")).toMatch(/too close to costume/);
  });
});

describe("library and time words", () => {
  it("pieceKinds lists the library, never drawn; pieceRule knows where a kind goes", () => {
    const kinds = pieceKinds();
    expect(kinds).toContain("window");
    expect(kinds).toContain("tree");
    expect(kinds).not.toContain("drawn");
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(pieceRule("tree")!.where).toBe("out");
    expect(pieceRule("desk")!.where).toBe("in");
    expect(pieceRule("window")!.planes).toContain("wall");
    for (const k of kinds) expect(pieceRule(k), k).toBeDefined();
  });

  it("inferTime reads the time of day from words", () => {
    expect(inferTime("late at night, the stars")).toBe("night");
    expect(inferTime("An evening in the studio")).toBe("dusk");
    expect(inferTime("the sunset over the harbour")).toBe("golden");
    expect(inferTime("over breakfast")).toBe("morning");
    // coffee is drunk at any hour: no time from it
    expect(inferTime("before her coffee is cold")).toBeUndefined();
    expect(inferTime("at noon")).toBe("day");
    expect(inferTime("She hands it to the studio.")).toBeUndefined();
  });
});
