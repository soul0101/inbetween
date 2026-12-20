import { describe, expect, it } from "vitest";
import type { PieceKind, PlaceSpec, SetPiece } from "../spec";
import { buildPlace, drawPiece, PIECE_CATALOG, SAMPLE_PLACES, TIMES } from "./index";
import { BLEED } from "./util";

const ALL_KINDS: PieceKind[] = [
  "window", "door", "frame", "clock", "shelf", "whiteboard", "screen", "poster", "pendant", "sconce",
  "bookcase", "desk", "table", "chair", "sofa", "counter", "plant", "floor-lamp", "easel", "rug", "boxes", "server",
  "tree", "bush", "building", "shopfront", "bench", "streetlamp", "fence", "sign", "drawn",
];

const DRAWN_SVG = '<rect x="10" y="10" width="180" height="120" fill="#C96F4A"/><circle cx="100" cy="60" r="30" fill="#F3E7CF"/>';

/** Nothing executable or external in the markup. */
function assertSafe(svg: string): void {
  expect(svg).not.toMatch(/<script|<foreignObject|<image|\son[a-z]+=|javascript:|href=/i);
  expect(svg).not.toMatch(/@[0-9a-fA-F]{6}/); // emissive markers are always resolved
  expect(svg).not.toMatch(/NaN|undefined|Infinity/);
}

const boxSane = (b: { x: number; y: number; w: number; h: number }) => {
  expect(b.w).toBeGreaterThan(0);
  expect(b.h).toBeGreaterThan(0);
  expect(b.x).toBeGreaterThanOrEqual(BLEED.x0);
  expect(b.y).toBeGreaterThanOrEqual(BLEED.y0);
  expect(b.x + b.w).toBeLessThanOrEqual(BLEED.x1);
  expect(b.y + b.h).toBeLessThanOrEqual(BLEED.y1);
};

describe("piece catalog", () => {
  it("covers every piece kind exactly once", () => {
    expect(PIECE_CATALOG.map((p) => p.kind).sort()).toEqual([...ALL_KINDS].sort());
    for (const p of PIECE_CATALOG) {
      expect(p.label.length).toBeGreaterThan(0);
      expect(p.description.length).toBeGreaterThan(10);
      expect(p.planes.length).toBeGreaterThan(0);
      expect(p.width).toBeGreaterThan(0);
      expect(p.height).toBeGreaterThan(0);
    }
  });

  for (const info of PIECE_CATALOG)
    for (const plane of info.planes)
      it(`${info.kind} draws on ${plane}`, () => {
        for (const time of ["day", "night"] as const) {
          const piece: SetPiece = { id: `${info.kind}-t`, kind: info.kind, label: info.label, plane, x: 900, y: 300, scale: 1.2, color: "#7A9A5A", accent: "#D9624F" };
          if (info.kind === "drawn") Object.assign(piece, { svg: DRAWN_SVG, width: 200, height: 140 });
          const out = drawPiece(piece, { time, interior: plane !== "mid" });
          expect(out.svg.length).toBeGreaterThan(80);
          expect(out.svg).toContain("<g transform=");
          assertSafe(out.svg);
          boxSane(out.box);
        }
      });

  it("sanitises a hostile drawn piece", () => {
    const out = drawPiece({ id: "x", kind: "drawn", label: "x", plane: "floor", x: 900, width: 100, height: 100, svg: '<script>alert(1)</script><rect x="0" y="0" width="50" height="50" onclick="evil()" fill="#ff0000"/><image href="http://x"/>' });
    assertSafe(out.svg);
    expect(out.svg).toContain("<rect");
    expect(out.svg).toContain('paint-order="stroke"');
  });
});

describe("buildPlace", () => {
  const ids = Object.keys(SAMPLE_PLACES);

  it("has at least seven composed samples", () => {
    for (const id of ["studio", "office", "home", "cafe", "street", "park", "rooftop"]) expect(ids).toContain(id);
    for (const id of ids) {
      const n = SAMPLE_PLACES[id].pieces.length;
      expect(n).toBeGreaterThanOrEqual(4);
      expect(n).toBeLessThanOrEqual(9);
    }
  });

  for (const id of ids)
    for (const time of TIMES)
      it(`${id} builds at ${time}`, () => {
        const spec = SAMPLE_PLACES[id];
        const { layers, look } = buildPlace(spec, { time });
        const planes = layers.map((l) => l.plane);
        const interior = spec.kind === "interior";
        expect(planes).toEqual(["sky", "far", interior ? "wall" : "mid", "floor", "front", "light", "light"]);
        expect(layers.map((l) => l.label)).toEqual(["Sky", expect.any(String), interior ? "Wall" : "Street", "Floor", "Foreground", "Light", "Light wash"]);
        // depth order and flags
        const d = Object.fromEntries(layers.map((l) => [l.id.split("-").pop(), l]));
        expect(d.sky.depth).toBe(0);
        expect(d.far.depth).toBe(0.3);
        expect((d.wall ?? d.mid).depth).toBe(interior ? 0.92 : 0.6);
        expect(d.floor.depth).toBe(1);
        expect(d.front.depth).toBe(1.35);
        expect(d.front.front).toBe(true);
        expect(d.front.blur).toBeCloseTo(2.2);
        expect(d.light.front).toBe(true);
        expect(d.light.blend).toBe("screen");
        expect(d.wash.screen).toBe(true);
        expect(d.wash.opacity).toBeGreaterThan(0);
        for (const l of layers.slice(0, 4)) expect(l.front).toBeFalsy();
        // bleed: the backdrop planes cover 600 px past the stage
        for (const l of [d.sky, d.floor, d.wash]) expect(l.svg).toMatch(new RegExp(`x="${BLEED.x0}"`));
        for (const l of layers) {
          assertSafe(l.svg);
          for (const p of l.pieces ?? []) boxSane(p);
        }
        // every piece is listed once
        const listed = layers.flatMap((l) => l.pieces ?? []).map((p) => p.id);
        expect(new Set(listed).size).toBe(spec.pieces.length);
        expect(look).toMatchObject({ grain: 0.34, vignette: 0.4 });
        expect([1, -1]).toContain(look.light);
        expect(look.rim).toMatch(/^#[0-9A-Fa-f]{6}$/);
      });

  it("is deterministic", () => {
    for (const id of ids) expect(JSON.stringify(buildPlace(SAMPLE_PLACES[id]))).toBe(JSON.stringify(buildPlace(SAMPLE_PLACES[id])));
  });

  it("opts.time overrides spec.time", () => {
    const a = buildPlace(SAMPLE_PLACES.studio, { time: "night" });
    const b = buildPlace({ ...SAMPLE_PLACES.studio, time: "night" });
    expect(a.layers.map((l) => l.svg.length)).toEqual(b.layers.map((l) => l.svg.length));
    expect(buildPlace(SAMPLE_PLACES.studio).layers[0].svg).not.toBe(a.layers[0].svg);
  });

  it("ids never collide between places or times in one document", () => {
    const all: string[] = [];
    for (const id of ids)
      for (const time of TIMES)
        for (const l of buildPlace(SAMPLE_PLACES[id], { time }).layers) {
          all.push(l.id);
          for (const m of l.svg.matchAll(/\sid="([^"]+)"/g)) all.push(m[1]);
        }
    expect(new Set(all).size).toBe(all.length);
  });

  it("cuts a hole in the wall for every window", () => {
    const { layers } = buildPlace(SAMPLE_PLACES.studio);
    const wall = layers.find((l) => l.plane === "wall")!;
    expect(wall.svg).toMatch(/clip-rule="evenodd" d="M[^"]+Z M[^"]+Z"/);
  });

  it("lights the lamps at dusk and night only", () => {
    const glows = (time: (typeof TIMES)[number]) => (buildPlace(SAMPLE_PLACES.street, { time }).layers.find((l) => l.label === "Light")!.svg.match(/<circle/g) ?? []).length;
    expect(glows("day")).toBe(0);
    expect(glows("night")).toBeGreaterThan(2);
    expect(glows("dusk")).toBeGreaterThan(2);
  });

  it("takes the light side from the first window indoors", () => {
    expect(buildPlace(SAMPLE_PLACES.studio).look.light).toBe(-1);
    expect(buildPlace(SAMPLE_PLACES.office).look.light).toBe(1);
  });

  it("survives a sloppy model spec", () => {
    const bad = {
      kind: "interior",
      time: "teatime",
      wall: { color: "red", pattern: "plain", accent: "#000000" },
      ground: { color: "#888888", pattern: "boards" },
      view: "moon",
      pieces: [
        { id: "a", kind: "tree", label: "t", plane: "wall", x: 99999, scale: 9 },
        { id: "a", kind: "nope", label: "n", plane: "floor", x: 10 },
        { id: "b", kind: "building", label: "b", plane: "mid", x: 400 },
        { id: "c", kind: "drawn", label: "d", plane: "front", x: 400 },
      ],
    } as unknown as PlaceSpec;
    const { layers } = buildPlace(bad);
    expect(layers.length).toBe(7);
    for (const l of layers) {
      assertSafe(l.svg);
      for (const p of l.pieces ?? []) boxSane(p);
    }
  });
});

describe("piece groups", () => {
  it("wraps every placed piece in an untransformed <g data-piece> group", () => {
    for (const spec of Object.values(SAMPLE_PLACES)) {
      for (const l of buildPlace(spec).layers) {
        for (const p of l.pieces ?? []) {
          const id = String(p.id).replace(/[^A-Za-z0-9_.:-]/g, "-");
          expect(l.svg, `${l.id} ${p.id}`).toContain(`<g data-piece="${id}"><g transform=`);
        }
      }
    }
  });
});
