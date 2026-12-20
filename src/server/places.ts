/**
 * Set dressing by code (film look v5). Any model may design a place; this module guarantees the
 * result: legal fields, a wall of middle value whose hue stands apart from every costume, a clear
 * middle third for the cast, wall pieces above head height, no overlaps on a plane, the pieces an
 * interior or exterior needs, foreground pieces in the bottom corners, and a default place when the
 * answer is unusable.
 */
import { svgBox } from "@/engine";
import { PIECE_CATALOG, drawPiece } from "@/engine/sets";
import type { Hex, PieceKind, PlaceSpec, SetPiece, TimeOfDay } from "@/engine/spec";
import type { CastItem } from "@/studio/contract";
import { deltaE, lightness, normaliseHex, rgb } from "./color";
import { issueLines, placeSpecSchema } from "./schemas";
import { safeSvg, drawsSomething } from "./svg";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r2 = (v: number) => Math.round(v * 100) / 100;

/* ------------------------------- numbers ------------------------------- */

export const STAGE_W = 1920;
/** The middle third of the stage stays clear at floor level for the cast. */
export const CLEAR = { from: 560, to: 1360 } as const;
/** A floor piece whose top edge (its drawn box, at its scale) is at or below this stands low enough for the middle third. */
export const LOW_TOP = 560;
/** Pieces the director counts as low furniture although a monitor or machine on top reaches higher. */
const LOW_NAMED = new Set<string>(["desk", "counter"]);
/** At most this many low pieces stand in the middle third (rugs not counted). */
export const CLEAR_LOW_MAX = 1;
/** A wall piece in the middle third hangs above head height: its centre higher than this. */
export const HEAD_Y = 330;
/** Wall pieces: centre y range (spec). */
export const WALL_Y = { min: 120, max: 600 } as const;
/** Foreground pieces sit in the bottom corners: centre within this distance of an edge. */
export const CORNER = 300;
/** A foreground piece reaches no further into the stage than this from its edge (it may run off the edge). */
export const FRONT_REACH = 340;
/** One foreground piece per place, in one corner: the other corner stays free for fore-row watchers. */
export const FRONT_MAX = 1;
/** Boxes in the foreground read as an opaque wall: only this small there. */
export const FRONT_BOXES_MAX = 0.7;
/** A drawn piece is at most this scale (its box is at most DRAWN_BOX), so it cannot dominate the frame. */
export const DRAWN_SCALE_MAX = 1;
export const PIECES = { min: 4, max: 9 } as const;
export const DRAWN_MAX = 2;
export const DRAWN_BOX = 400;
export const PIECE_SCALE = { min: 0.6, max: 1.6 } as const;
/** Gap kept between pieces on one plane. */
export const PIECE_GAP = 16;
/** Wall: HSL lightness of a middle value, and the most saturation it may carry. */
export const WALL_L = { min: 0.42, max: 0.66 } as const;
export const WALL_SAT_MAX = 0.42;
/** The wall must differ from every costume by this much (CIE76 delta E) and in hue by this many degrees. */
export const WALL_COSTUME_DE = 22;
export const WALL_COSTUME_HUE = 30;
/** Ground: lightness range, and how far it must stand from the wall. */
export const GROUND_L = { min: 0.28, max: 0.62 } as const;
export const GROUND_WALL_DE = 14;
/** Piece colours: lightness and saturation bounds, and the least distance from the wall. */
export const PIECE_L = { min: 0.18, max: 0.86 } as const;
export const PIECE_SAT_MAX = 0.42;
export const PIECE_WALL_DE = 10;

export const TIMES: TimeOfDay[] = ["morning", "day", "golden", "dusk", "night"];
const WALL_PATTERNS = ["plain", "stripes", "panels", "brick", "tiles"] as const;
const GROUND_PATTERNS = ["boards", "plain", "tiles", "carpet", "pavement", "grass", "sand"] as const;
const VIEWS = ["city", "hills", "sea", "trees", "sky"] as const;

/* ----------------------------- piece library ----------------------------- */

export interface PieceRule {
  kind: PieceKind;
  label: string;
  planes: SetPiece["plane"][];
  width: number;
  height: number;
  /** Interior, exterior or both. */
  where: "in" | "out" | "both";
}

/** Fallback sizes (stage px at scale 1) for kinds the library does not list yet. */
const FALLBACK: PieceRule[] = [
  { kind: "window", label: "window", planes: ["wall"], width: 540, height: 540, where: "in" },
  { kind: "door", label: "door", planes: ["wall"], width: 300, height: 620, where: "both" },
  { kind: "frame", label: "picture", planes: ["wall"], width: 172, height: 140, where: "in" },
  { kind: "clock", label: "clock", planes: ["wall"], width: 104, height: 104, where: "in" },
  { kind: "shelf", label: "shelf", planes: ["wall"], width: 340, height: 160, where: "in" },
  { kind: "whiteboard", label: "whiteboard", planes: ["wall"], width: 520, height: 320, where: "in" },
  { kind: "screen", label: "screen", planes: ["wall"], width: 440, height: 280, where: "in" },
  { kind: "poster", label: "poster", planes: ["wall"], width: 220, height: 300, where: "in" },
  { kind: "pendant", label: "pendant lamp", planes: ["wall"], width: 160, height: 110, where: "in" },
  { kind: "sconce", label: "wall lamp", planes: ["wall"], width: 72, height: 114, where: "in" },
  { kind: "bookcase", label: "bookcase", planes: ["floor", "front"], width: 360, height: 540, where: "in" },
  { kind: "desk", label: "desk", planes: ["floor", "front"], width: 440, height: 380, where: "in" },
  { kind: "table", label: "table", planes: ["floor", "front"], width: 250, height: 290, where: "in" },
  { kind: "chair", label: "chair", planes: ["floor", "front"], width: 148, height: 330, where: "in" },
  { kind: "sofa", label: "sofa", planes: ["floor", "front"], width: 560, height: 250, where: "in" },
  { kind: "counter", label: "counter", planes: ["floor", "front"], width: 660, height: 410, where: "in" },
  { kind: "plant", label: "plant", planes: ["floor", "mid", "front"], width: 380, height: 400, where: "both" },
  { kind: "floor-lamp", label: "floor lamp", planes: ["floor", "front"], width: 152, height: 542, where: "in" },
  { kind: "easel", label: "easel", planes: ["floor", "front"], width: 300, height: 500, where: "in" },
  { kind: "rug", label: "rug", planes: ["floor"], width: 960, height: 132, where: "in" },
  { kind: "boxes", label: "boxes", planes: ["floor", "mid", "front"], width: 320, height: 270, where: "both" },
  { kind: "server", label: "server rack", planes: ["floor", "front"], width: 230, height: 560, where: "in" },
  { kind: "tree", label: "tree", planes: ["mid", "floor", "front"], width: 480, height: 640, where: "out" },
  { kind: "bush", label: "bush", planes: ["mid", "floor", "front"], width: 350, height: 200, where: "out" },
  { kind: "building", label: "building", planes: ["mid"], width: 472, height: 930, where: "out" },
  { kind: "shopfront", label: "shopfront", planes: ["mid"], width: 600, height: 664, where: "out" },
  { kind: "bench", label: "bench", planes: ["floor", "mid", "front"], width: 320, height: 256, where: "out" },
  { kind: "streetlamp", label: "street lamp", planes: ["floor", "mid", "front"], width: 96, height: 610, where: "out" },
  { kind: "fence", label: "fence", planes: ["mid", "floor", "front"], width: 640, height: 176, where: "out" },
  { kind: "sign", label: "sign", planes: ["wall", "floor", "mid", "front"], width: 220, height: 380, where: "both" },
];

const OUTDOOR = new Set<PieceKind>(["tree", "bush", "building", "shopfront", "bench", "streetlamp", "fence", "sign"]);

/** The library's own entry when it lists the kind, else the fallback. Read at call time: the library grows. */
export function pieceRule(kind: PieceKind): PieceRule | undefined {
  const lib = PIECE_CATALOG.find((p) => p.kind === kind);
  const fb = FALLBACK.find((p) => p.kind === kind);
  if (lib) return { kind, label: lib.label, planes: lib.planes, width: lib.width, height: lib.height, where: fb?.where ?? (OUTDOOR.has(kind) ? "out" : "in") };
  return fb;
}

/** Every kind a model may use (the library's list, else the fallback list). */
export function pieceKinds(): PieceKind[] {
  const kinds = new Set<PieceKind>([...PIECE_CATALOG.map((p) => p.kind), ...FALLBACK.map((p) => p.kind)]);
  kinds.delete("drawn");
  return [...kinds];
}

const KIND_SYN: Record<string, PieceKind> = {
  board: "whiteboard", "white-board": "whiteboard", blackboard: "whiteboard", chalkboard: "whiteboard",
  monitor: "screen", tv: "screen", television: "screen", computer: "screen", display: "screen",
  lamp: "floor-lamp", "standing-lamp": "floor-lamp", light: "pendant", "ceiling-lamp": "pendant", "hanging-lamp": "pendant",
  painting: "frame", picture: "frame", photo: "frame", artwork: "frame", "picture-frame": "frame",
  bookshelf: "bookcase", books: "bookcase", "book-shelf": "bookcase", shelves: "shelf", "wall-shelf": "shelf",
  "potted-plant": "plant", pot: "plant", flowers: "plant", couch: "sofa", stool: "chair", armchair: "chair",
  crate: "boxes", box: "boxes", crates: "boxes", "server-rack": "server", rack: "server",
  "drawing-desk": "desk", workbench: "desk", bar: "counter", kiosk: "counter",
  house: "building", tower: "building", shop: "shopfront", store: "shopfront", cafe: "shopfront",
  hedge: "bush", shrub: "bush", lamppost: "streetlamp", "street-light": "streetlamp", signpost: "sign",
  carpet: "rug", mat: "rug", "wall-clock": "clock",
};

function kindOf(v: unknown): PieceKind | undefined {
  const s = str(v).toLowerCase().replace(/[\s_]+/g, "-");
  if (s === "drawn") return "drawn";
  if (pieceKinds().includes(s as PieceKind)) return s as PieceKind;
  return KIND_SYN[s] ?? KIND_SYN[s.replace(/s$/, "")] ?? (pieceKinds().includes(s.replace(/s$/, "") as PieceKind) ? (s.replace(/s$/, "") as PieceKind) : undefined);
}

/* -------------------------------- colour -------------------------------- */

function toHsl(hex: string): [number, number, number] {
  const [r, g, b] = rgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function fromHsl(h: number, s: number, l: number): string {
  const hh = (((h % 360) + 360) % 360) / 360;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const ch = (t: number) => {
    const u = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    return u < 1 / 6 ? p + (q - p) * 6 * u : u < 1 / 2 ? q : u < 2 / 3 ? p + (q - p) * (2 / 3 - u) * 6 : p;
  };
  return `#${[ch(hh + 1 / 3), ch(hh), ch(hh - 1 / 3)].map((v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

const hueGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/** How far a wall colour stands from a costume: enough delta E, and (when both carry colour) enough hue. */
function standsApart(wall: string, top: string): boolean {
  if (deltaE(wall, top) < WALL_COSTUME_DE) return false;
  const [hw, sw] = toHsl(wall);
  const [ht, st] = toHsl(top);
  return sw < 0.12 || st < 0.12 || hueGap(hw, ht) >= WALL_COSTUME_HUE;
}

/** Wall of middle value, muted, apart from every costume (hue turned in 20° steps when needed). */
export function settleWall(raw: string | null, tops: string[]): { color: string; fixed: string[] } {
  const fixed: string[] = [];
  const [h0, s0, l0] = toHsl(raw ?? "#7FA3A8");
  if (!raw) fixed.push("wall colour missing");
  const s = Math.min(s0, WALL_SAT_MAX);
  const l = clamp(l0, WALL_L.min, WALL_L.max);
  if (raw && (s !== s0 || l !== l0)) fixed.push("wall brought to a muted middle value");
  const score = (c: string) => (tops.length ? Math.min(...tops.map((t) => deltaE(c, t) + (standsApart(c, t) ? 100 : 0))) : 100);
  let best = fromHsl(h0, Math.max(s, 0.12), l);
  if (tops.every((t) => standsApart(best, t))) return { color: best, fixed };
  for (let step = 1; step < 18; step++) {
    for (const dir of [1, -1]) {
      const c = fromHsl(h0 + dir * step * 20, Math.max(s, 0.18), l);
      if (tops.every((t) => standsApart(c, t))) {
        fixed.push("wall hue moved away from the costumes");
        return { color: c, fixed };
      }
      if (score(c) > score(best)) best = c;
    }
  }
  // No hue clears every costume: a neutral wall of middle value does.
  const grey = fromHsl(h0, 0.06, l < 0.54 ? WALL_L.max : WALL_L.min);
  fixed.push("wall made neutral to stand apart from the costumes");
  return { color: score(grey) >= score(best) ? grey : best, fixed };
}

const shade = (hex: string, dl: number) => {
  const [h, s, l] = toHsl(hex);
  return fromHsl(h, s, clamp(l + dl, 0.05, 0.95));
};

/** A piece colour that sits with the set: not loud, not lost against the wall. */
function harmonise(hex: string | null, wall: string, fallback: string): string {
  const c = hex ?? fallback;
  const [h, s, l] = toHsl(c);
  let out = fromHsl(h, Math.min(s, PIECE_SAT_MAX), clamp(l, PIECE_L.min, PIECE_L.max));
  if (deltaE(out, wall) < PIECE_WALL_DE) out = shade(out, lightness(wall) > 0.5 ? -0.18 : 0.18);
  return out;
}

/* ------------------------------ geometry ------------------------------ */

const size = (p: SetPiece) => {
  const rule = pieceRule(p.kind);
  const s = p.scale ?? 1;
  return { w: (p.kind === "drawn" ? (p.width ?? 200) : (rule?.width ?? 200)) * s, h: (p.kind === "drawn" ? (p.height ?? 200) : (rule?.height ?? 200)) * s };
};
const span = (p: SetPiece) => {
  const { w } = size(p);
  return [p.x - w / 2, p.x + w / 2] as const;
};
/** Low furniture (sofa, desk, table, bench, counter, boxes): may stand in the middle third, behind the cast. */
export function isLow(p: SetPiece): boolean {
  if (p.kind === "rug" || LOW_NAMED.has(p.kind)) return true;
  if (p.plane !== "floor") return false;
  const key = `${p.kind}:${p.scale ?? 1}:${p.kind === "drawn" ? `${p.width}x${p.height}` : ""}`;
  let low = lowCache.get(key);
  if (low === undefined) {
    try {
      low = drawPiece({ ...p, x: 960 }).box.y >= LOW_TOP - 1;
    } catch {
      low = 840 - size(p).h >= LOW_TOP;
    }
    lowCache.set(key, low);
  }
  return low;
}
const lowCache = new Map<string, boolean>();
/** A floor piece standing in the middle third that is not allowed there given what is already placed. */
const clutters = (p: SetPiece, others: SetPiece[]) =>
  p.plane === "floor" && p.kind !== "rug" && inClear(p) && (!isLow(p) || others.filter((o) => o !== p && o.plane === "floor" && o.kind !== "rug" && inClear(o)).length >= CLEAR_LOW_MAX);
const inClear = (p: SetPiece) => {
  const [a, b] = span(p);
  return b > CLEAR.from && a < CLEAR.to;
};
function overlaps(a: SetPiece, b: SetPiece): boolean {
  // A rug lies under everything on the floor.
  if (a.plane !== b.plane || a.kind === "rug" || b.kind === "rug") return false;
  const [a0, a1] = span(a);
  const [b0, b1] = span(b);
  if (a1 + PIECE_GAP <= b0 || b1 + PIECE_GAP <= a0) return false;
  if (a.plane !== "wall") return true;
  const ha = size(a).h / 2;
  const hb = size(b).h / 2;
  return !((a.y ?? 300) + ha + PIECE_GAP <= (b.y ?? 300) - hb || (b.y ?? 300) + hb + PIECE_GAP <= (a.y ?? 300) - ha);
}

/** Places a piece where it is allowed and free, or returns false (the piece is then left out). */
function seat(p: SetPiece, placed: SetPiece[]): boolean {
  // A floor or mid piece wider than a side of the stage is scaled down to fit there (not below the minimum).
  const room = CLEAR.from - 2 * PIECE_GAP;
  if (p.plane === "floor" && p.kind !== "rug" && !isLow(p) && size(p).w > room) {
    const base = size(p).w / (p.scale ?? 1);
    p.scale = r2(Math.max(PIECE_SCALE.min, Math.floor((room / base) * 100) / 100));
  }
  const { w } = size(p);
  const fits = (x: number) => {
    const q = { ...p, x };
    const [a, b] = span(q);
    const inside = p.plane === "front" ? x >= 0 && x <= STAGE_W : a >= 0 && b <= STAGE_W;
    // In the middle third the floor takes one low piece at most; tall ones go to the sides. Mid pieces
    // (behind the ground line) may stand behind the cast.
    const clear = !clutters(q, placed);
    // A foreground piece hugs its corner: its inner edge stays within FRONT_REACH of the stage edge.
    const corner = p.plane !== "front" || x + w / 2 <= FRONT_REACH || x - w / 2 >= STAGE_W - FRONT_REACH;
    return inside && clear && corner && placed.every((o) => !overlaps(q, o));
  };
  if (p.plane === "wall" && inClear(p) && (p.y ?? 300) >= HEAD_Y) {
    // Above head height when it fits vertically, else out of the middle third.
    const hy = Math.max(WALL_Y.min, size(p).h / 2 + 40);
    if (hy < HEAD_Y) p.y = Math.round(Math.min(p.y ?? 300, HEAD_Y - 10, Math.max(hy, 220)));
  }
  const wantWall = (x: number) => p.plane !== "wall" || !inClear({ ...p, x }) || (p.y ?? 300) < HEAD_Y;
  const candidates: number[] = [p.x];
  for (let d = 20; d <= STAGE_W; d += 20) candidates.push(p.x + d, p.x - d);
  for (const x of candidates) {
    if (fits(x) && wantWall(x)) {
      p.x = Math.round(x);
      return true;
    }
  }
  void w;
  return false;
}

/* ------------------------------ defaults ------------------------------ */

const EXTERIOR_WORDS = /\b(street|park|outside|outdoors?|garden|city|beach|road|square|plaza|market|field|yard|forest|town|rooftop|launch ?pad|harbou?r|campus)\b/i;

export function inferTime(text: string): TimeOfDay | undefined {
  const t = text.toLowerCase();
  if (/\b(night|midnight|stars?|moon|late at night)\b/.test(t)) return "night";
  if (/\b(dusk|evening|twilight)\b/.test(t)) return "dusk";
  if (/\b(sunset|golden hour|late afternoon)\b/.test(t)) return "golden";
  if (/\b(morning|dawn|sunrise|breakfast)\b/.test(t)) return "morning";
  if (/\b(noon|midday|afternoon|daytime)\b/.test(t)) return "day";
  return undefined;
}

const piece = (kind: PieceKind, plane: SetPiece["plane"], x: number, y?: number, id: string = kind): SetPiece => ({ id, kind, label: pieceRule(kind)?.label ?? kind, plane, x, ...(y !== undefined ? { y } : {}) });

/** Floor pieces with a top a small prop can sit on (see surfaces.ts). */
export const SURFACE_KINDS = new Set<string>(["desk", "table", "counter", "boxes", "bench"]);

/** The pieces added when a place lacks them, in order of need. */
const NEEDS = {
  in: {
    window: [piece("window", "wall", 330, 380), piece("window", "wall", 1590, 380, "window-2")],
    wall: [piece("frame", "wall", 1640, 300), piece("clock", "wall", 960, 220), piece("poster", "wall", 280, 300), piece("shelf", "wall", 1600, 250)],
    side: [piece("plant", "floor", 200), piece("bookcase", "floor", 1700), piece("floor-lamp", "floor", 460)],
    front: [piece("plant", "front", 90, undefined, "front-plant"), piece("chair", "front", 1830, undefined, "front-chair")],
    surface: [piece("table", "floor", 1560), piece("desk", "floor", 330), piece("table", "floor", 420, undefined, "table-2")],
  },
  out: {
    window: [],
    wall: [],
    side: [piece("tree", "mid", 260), piece("building", "mid", 1640), piece("streetlamp", "mid", 470)],
    front: [piece("bush", "front", 100, undefined, "front-bush"), piece("bush", "front", 1820, undefined, "front-bush-2")],
    surface: [piece("bench", "floor", 1540), piece("boxes", "floor", 380)],
    /** Ground life near each side, clear of the centre: a planter, a sign, a bench. */
    ground: [piece("plant", "floor", 240, undefined, "planter"), piece("sign", "floor", 440), piece("bench", "floor", 1600), piece("sign", "floor", 1500, undefined, "sign-2")],
  },
};

/** A place that always works: used when the model's answer is unusable. */
export function defaultPlace(item: Pick<CastItem, "name" | "features">, tops: string[] = [], time?: TimeOfDay): PlaceSpec {
  const text = `${item.name} ${item.features.join(" ")}`;
  const exterior = EXTERIOR_WORDS.test(text);
  const raw: PlaceSpec = exterior
    ? { kind: "exterior", time: time ?? inferTime(text) ?? "day", ground: { color: "#8E9A6A", pattern: "pavement" }, view: "city", pieces: [] }
    : { kind: "interior", time: time ?? inferTime(text) ?? "morning", wall: { color: "#7FA3A8", pattern: "plain", accent: "#5E8288" }, ground: { color: "#A8784E", pattern: "boards" }, view: "city", pieces: [] };
  return dressPlace(raw, { tops }).spec;
}

/* ------------------------------ dressing ------------------------------ */

export interface DressContext {
  /** Top colours of every character in the film. */
  tops: string[];
  /** Time implied by the script, used when the model gives none. */
  time?: TimeOfDay;
  /** The film has small props: the place needs a surface (desk, table, counter, boxes, bench) for them. */
  needsSurface?: boolean;
  /** The script's words allow a dark place (dusk or night); otherwise the light stays morning, day or golden. */
  darkAllowed?: boolean;
  /** The wall colour was asked for in a note: keep its hue (only lightness and saturation are clamped). */
  keepWallHue?: boolean;
  /** Words naming the film's props ("oven"): a set piece that is one of them would double the prop. */
  avoid?: string[];
}

const PROP_STOP = new Set(["old", "new", "big", "small", "little", "the", "a", "an", "of", "and", "her", "his", "their", "broken", "shiny"]);
/** The naming words of the film's props: "Old oven" -> ["oven"]. */
export function propWords(names: string[]): string[] {
  return [...new Set(names.flatMap((n) => n.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3 && !PROP_STOP.has(w))))];
}

/** Repairs and dresses a model's place. `errors` only when nothing usable came back. */
export function dressPlace(raw: unknown, ctx: DressContext): { spec: PlaceSpec; fixes: string[]; errors: string[] } {
  const o = obj(raw);
  const fixes: string[] = [];
  const errors: string[] = [];
  const kind: PlaceSpec["kind"] = str(o.kind) === "exterior" || str(o.kind) === "outdoor" ? "exterior" : "interior";
  if (!["interior", "exterior"].includes(str(o.kind))) fixes.push(`kind "${str(o.kind)}" read as ${kind}`);
  let time = (TIMES as string[]).includes(str(o.time)) ? (str(o.time) as TimeOfDay) : (ctx.time ?? (kind === "interior" ? "morning" : "day"));
  // Dusk and night only when the script's words call for them: a dark room reads murky.
  if (ctx.darkAllowed === false && (time === "dusk" || time === "night")) {
    // Day, not golden: the payoff scene may turn golden (the colour script), so it must differ.
    fixes.push(`time ${time} changed to ${time === "dusk" ? "day" : "morning"}: the script does not call for the dark`);
    time = time === "dusk" ? "day" : "morning";
  }
  const view = (VIEWS as readonly string[]).includes(str(o.view)) ? (str(o.view) as PlaceSpec["view"]) : kind === "interior" ? "city" : "hills";

  /* colours */
  const w = obj(o.wall);
  let wall: PlaceSpec["wall"];
  let wallColor = "#7FA3A8";
  if (kind === "interior") {
    const settled = settleWall(normaliseHex(w.color ?? o.wallColor), ctx.keepWallHue ? [] : ctx.tops);
    fixes.push(...settled.fixed);
    wallColor = settled.color;
    const pattern = (WALL_PATTERNS as readonly string[]).includes(str(w.pattern)) ? (str(w.pattern) as NonNullable<PlaceSpec["wall"]>["pattern"]) : "plain";
    const accentRaw = normaliseHex(w.accent);
    const accent = accentRaw && deltaE(accentRaw, wallColor) >= 6 && deltaE(accentRaw, wallColor) <= 40 ? harmonise(accentRaw, wallColor, shade(wallColor, -0.12)) : shade(wallColor, -0.12);
    const wainscot = normaliseHex(w.wainscot);
    wall = { color: wallColor, pattern, accent, ...(wainscot ? { wainscot: harmonise(wainscot, wallColor, shade(wallColor, -0.08)) } : {}) };
  } else {
    // Exteriors have no wall; pieces are harmonised against the sky-ish middle.
    wallColor = "#9FBFCF";
  }
  const g = obj(o.ground ?? o.floor);
  const groundPattern = (GROUND_PATTERNS as readonly string[]).includes(str(g.pattern)) ? (str(g.pattern) as PlaceSpec["ground"]["pattern"]) : kind === "interior" ? "boards" : "pavement";
  let ground = normaliseHex(g.color) ?? (kind === "interior" ? "#A8784E" : "#8E9A6A");
  {
    const [h, s, l] = toHsl(ground);
    ground = fromHsl(h, Math.min(s, 0.5), clamp(l, GROUND_L.min, GROUND_L.max));
    if (deltaE(ground, wallColor) < GROUND_WALL_DE) ground = shade(ground, lightness(wallColor) > 0.45 ? -0.16 : 0.16);
  }

  /* pieces: legal fields first */
  const taken = new Set<string>();
  const uid = (base: string) => {
    let id = base.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "piece";
    for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
    taken.add(id);
    return id;
  };
  const given: SetPiece[] = [];
  let drawn = 0;
  for (const [i, rp] of arr(o.pieces).entries()) {
    const r = obj(rp);
    const k = kindOf(r.kind ?? r.type);
    if (!k) {
      fixes.push(`piece ${i}: kind "${str(r.kind)}" is not in the library: dropped`);
      continue;
    }
    if (k !== "drawn") {
      const rule = pieceRule(k)!;
      if (kind === "interior" && rule.where === "out") {
        fixes.push(`piece ${i}: ${k} is an outdoor piece: dropped`);
        continue;
      }
      if (kind === "exterior" && rule.where === "in" && !rule.planes.some((pl) => pl !== "wall")) {
        fixes.push(`piece ${i}: ${k} hangs on a wall and an exterior has none: dropped`);
        continue;
      }
    }
    const planeRaw = str(r.plane) as SetPiece["plane"];
    // A drawn piece never stands in the foreground (it would cover the frame): floor or mid instead.
    const allowed: SetPiece["plane"][] = k === "drawn" ? ["floor", "mid", "wall"] : pieceRule(k)!.planes;
    let plane = allowed.includes(planeRaw) ? planeRaw : allowed[0];
    if (kind === "exterior" && plane === "wall") plane = allowed.find((pl) => pl !== "wall") ?? "mid";
    if (kind === "interior" && plane === "mid") plane = allowed.find((pl) => pl === "floor") ?? "floor";
    if (plane !== planeRaw && planeRaw) fixes.push(`piece ${i}: plane "${planeRaw}" changed to ${plane}`);
    const x = clamp(num(r.x) ?? 960, 0, STAGE_W);
    const p: SetPiece = { id: uid(str(r.id) || k), kind: k, label: str(r.label).slice(0, 40) || (pieceRule(k)?.label ?? k), plane, x: Math.round(x) };
    if (plane === "wall") p.y = Math.round(clamp(num(r.y) ?? 300, WALL_Y.min, WALL_Y.max));
    const color = normaliseHex(r.color);
    const accent = normaliseHex(r.accent);
    if (color) p.color = color;
    if (accent) p.accent = accent;
    const sc = num(r.scale);
    if (sc !== undefined && sc !== 1) p.scale = r2(clamp(sc, PIECE_SCALE.min, k === "drawn" ? DRAWN_SCALE_MAX : PIECE_SCALE.max));
    if (plane === "front" && k === "boxes" && (p.scale ?? 1) > FRONT_BOXES_MAX) {
      p.scale = FRONT_BOXES_MAX;
      fixes.push(`piece ${i}: boxes in front made small (${FRONT_BOXES_MAX})`);
    }
    if (k === "drawn") {
      if (drawn >= DRAWN_MAX) {
        fixes.push(`piece ${i}: at most ${DRAWN_MAX} drawn pieces: dropped`);
        continue;
      }
      const svg = safeSvg(str(r.svg));
      if (!drawsSomething(svg)) {
        fixes.push(`piece ${i}: drawn piece draws nothing: dropped`);
        continue;
      }
      const b = svgBox(svg);
      const tol = DRAWN_BOX * 0.1;
      if (b.minX < -tol || b.minY < -tol || b.maxX > DRAWN_BOX + tol || b.maxY > DRAWN_BOX + tol) {
        fixes.push(`piece ${i}: drawn piece spills outside its ${DRAWN_BOX} box: dropped`);
        continue;
      }
      p.svg = svg;
      p.width = Math.round(clamp(Math.max(num(r.width) ?? 0, b.maxX), 8, DRAWN_BOX));
      p.height = Math.round(clamp(Math.max(num(r.height) ?? 0, b.maxY), 8, DRAWN_BOX));
      drawn++;
    }
    const named = `${p.id} ${p.label}`.toLowerCase().split(/[^a-z]+/);
    const twin = (ctx.avoid ?? []).find((w) => named.some((q) => q === w || q === `${w}s`));
    if (twin) {
      fixes.push(`piece ${i}: "${p.label}" is a prop of the film (${twin}): dropped`);
      continue;
    }
    given.push(p);
  }

  /* seat the model's pieces in its order (foreground last); at most PIECES.max, two in front */
  const placed: SetPiece[] = [];
  const fromModel = new Set<SetPiece>();
  const fronts = () => placed.filter((p) => p.plane === "front").length;
  const trySeat = (p: SetPiece): boolean => {
    if (p.plane === "front") {
      const half = size(p).w / 2;
      p.x = p.x < STAGE_W / 2 ? clamp(p.x, 0, Math.max(0, FRONT_REACH - half)) : clamp(p.x, Math.min(STAGE_W, STAGE_W - FRONT_REACH + half), STAGE_W);
    }
    return seat(p, placed);
  };
  for (const p of [...given.filter((q) => q.plane !== "front"), ...given.filter((q) => q.plane === "front")]) {
    if (placed.length >= PIECES.max) {
      fixes.push(`${p.id}: more than ${PIECES.max} pieces: left out`);
      continue;
    }
    if (p.plane === "front" && fronts() >= FRONT_MAX) {
      fixes.push(`${p.id}: one foreground piece only (the other corner is for watchers): left out`);
      continue;
    }
    const before = { x: p.x, y: p.y };
    if (trySeat(p)) {
      if (p.x !== before.x || p.y !== before.y) fixes.push(`${p.id} moved to x ${p.x}${p.y !== undefined ? ` y ${p.y}` : ""}`);
      placed.push(p);
      fromModel.add(p);
    } else fixes.push(`${p.id}: no free place for it: left out`);
  }

  /* what the place needs: added after the model's pieces, making room by leaving out its last ones if needed */
  const need = NEEDS[kind === "interior" ? "in" : "out"];
  const require = (cands: SetPiece[], ok: () => boolean, why: string, evict = true) => {
    const add = (p: SetPiece) => {
      placed.push(p);
      fixes.push(why.replace("$", p.label));
    };
    for (const c of cands) {
      if (ok()) return;
      const fresh = () => ({ ...c, id: uid(c.id) });
      const p = fresh();
      if (placed.length < PIECES.max && (p.plane !== "front" || fronts() < FRONT_MAX) && trySeat(p)) {
        add(p);
        continue;
      }
      if (!evict) continue;
      // Make room: the model piece whose removal lets this one in, least missed first: a second of
      // its kind, then the smallest (a rug only when the count is full: it blocks nothing).
      const full = placed.length >= PIECES.max;
      const area = (q: SetPiece) => size(q).w * size(q).h;
      const count = (q: SetPiece) => placed.filter((o) => o.kind === q.kind).length;
      const victims = placed
        .filter((q) => fromModel.has(q) && q.kind !== "drawn" && (q.plane === c.plane || full) && (full || q.kind !== "rug"))
        .sort((a, b) => count(b) - count(a) || Number(b.plane === c.plane) - Number(a.plane === c.plane) || area(a) - area(b));
      for (const v of victims) {
        const at = placed.indexOf(v);
        placed.splice(at, 1);
        const q = fresh();
        if ((q.plane !== "front" || fronts() < FRONT_MAX) && trySeat(q)) {
          fromModel.delete(v);
          fixes.push(`${v.id}: left out to make room for a ${q.label}`);
          add(q);
          break;
        }
        placed.splice(at, 0, v);
      }
    }
  };
  const isSide = (left: boolean) => () => placed.some((q) => (q.plane === "floor" || q.plane === "mid") && q.kind !== "rug" && (left ? q.x < CLEAR.from : q.x > CLEAR.to));
  if (kind === "interior") {
    require(need.window, () => placed.some((q) => q.kind === "window"), "added a $");
    require(need.wall, () => placed.filter((q) => q.plane === "wall").length >= 3, "added a $ on the wall");
  }
  require(need.side.filter((p) => p.x < CLEAR.from), isSide(true), "added a $ at the left");
  require(need.side.filter((p) => p.x > CLEAR.to), isSide(false), "added a $ at the right");
  require(need.front, () => fronts() >= 1, "added a $ in the foreground");
  if (ctx.needsSurface) require(need.surface, () => placed.some((q) => q.plane === "floor" && SURFACE_KINDS.has(q.kind)), "added a $ for the props to sit on");
  if (kind === "exterior") {
    // The street's ground has some life at both sides (the shopfronts behind do not count).
    const ground = (left: boolean) => () => placed.some((q) => q.plane === "floor" && q.kind !== "rug" && (left ? q.x < CLEAR.from : q.x > CLEAR.to));
    require(NEEDS.out.ground.filter((p) => p.x < CLEAR.from), ground(true), "added a $ at the left of the street", false);
    require(NEEDS.out.ground.filter((p) => p.x > CLEAR.to), ground(false), "added a $ at the right of the street", false);
  }
  require([...need.side, ...need.wall, ...need.front], () => placed.length >= PIECES.min, "added a $ to reach the minimum", false);

  /* colours of the pieces, around the wall */
  let wallN = 0;
  const pieceDefault = (p: SetPiece) =>
    p.plane === "wall" ? (p.kind === "window" ? "#E6DECB" : wallN++ % 2 ? "#D9CBB0" : shade(wallColor, -0.22)) : p.kind === "plant" || p.kind === "tree" || p.kind === "bush" ? "#5F8A5A" : "#8A6A4E";
  for (const p of placed) {
    if (p.kind === "drawn" && !p.color) continue;
    p.color = harmonise(p.color ? normaliseHex(p.color) : null, wallColor, pieceDefault(p));
    if (p.accent) p.accent = harmonise(normaliseHex(p.accent), wallColor, shade(p.color, -0.15));
  }
  placed.sort((a, b) => (a.plane === b.plane ? a.x - b.x : ["wall", "mid", "floor", "front"].indexOf(a.plane) - ["wall", "mid", "floor", "front"].indexOf(b.plane)));

  const spec: PlaceSpec = { kind, time, ...(wall ? { wall } : {}), ground: { color: ground, pattern: groundPattern }, view, pieces: placed };
  if (arr(o.pieces).length === 0 && !w.color) errors.push("place: no pieces and no wall: describe the place");
  return { spec, fixes, errors };
}

/** Problems a dressed place still has (for tests and checks): empty when the rules hold. */
export function placeProblems(spec: PlaceSpec, tops: string[] = []): string[] {
  const out: string[] = [];
  const n = spec.pieces.length;
  if (n < PIECES.min || n > PIECES.max) out.push(`pieces: ${n}, want ${PIECES.min} to ${PIECES.max}`);
  if (spec.kind === "interior") {
    if (!spec.wall) out.push("wall: an interior needs one");
    else {
      const l = lightness(spec.wall.color);
      if (l < WALL_L.min - 0.01 || l > WALL_L.max + 0.01) out.push(`wall: lightness ${l.toFixed(2)} is not a middle value`);
      for (const t of tops) if (!standsApart(spec.wall.color, t)) out.push(`wall: too close to costume ${t}`);
    }
    if (!spec.pieces.some((p) => p.kind === "window")) out.push("pieces: an interior needs a window");
    if (spec.pieces.filter((p) => p.plane === "wall").length < 3) out.push("pieces: an interior needs three wall pieces");
  }
  for (const p of spec.pieces) {
    const [a, b] = span(p);
    if (p.plane !== "front" && (a < -1 || b > STAGE_W + 1)) out.push(`${p.id}: outside the stage`);
    if (p.plane === "floor" && p.kind !== "rug" && inClear(p) && !isLow(p)) out.push(`${p.id}: a tall piece in the middle third`);
    if (p.plane === "wall" && inClear(p) && (p.y ?? 300) >= HEAD_Y) out.push(`${p.id}: hangs at head height in the middle third`);
    if (p.plane === "front" && span(p)[1] > FRONT_REACH + 1 && span(p)[0] < STAGE_W - FRONT_REACH - 1) out.push(`${p.id}: foreground piece reaches into the stage`);
  }
  const lowMid = spec.pieces.filter((p) => p.plane === "floor" && p.kind !== "rug" && inClear(p) && isLow(p));
  if (lowMid.length > CLEAR_LOW_MAX) out.push(`pieces: ${lowMid.length} low pieces in the middle third, at most ${CLEAR_LOW_MAX}`);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (overlaps(spec.pieces[i], spec.pieces[j])) out.push(`${spec.pieces[i].id} overlaps ${spec.pieces[j].id}`);
  const sideL = spec.pieces.some((p) => (p.plane === "floor" || p.plane === "mid") && p.x < CLEAR.from);
  const sideR = spec.pieces.some((p) => (p.plane === "floor" || p.plane === "mid") && p.x > CLEAR.to);
  if (!sideL || !sideR) out.push("pieces: needs a floor or mid piece on each side");
  const fronts = spec.pieces.filter((p) => p.plane === "front").length;
  if (fronts !== FRONT_MAX) out.push(`pieces: ${fronts} foreground pieces, want ${FRONT_MAX}`);
  return out;
}

/** Every character's top colour (the wall must stand apart from them). */
export const costumeTops = (cast: CastItem[]): Hex[] => cast.flatMap((c) => (c.kind === "character" && c.spec ? [c.spec.top.color] : []));

/** Strict check of a stored place (notes): the contract shape and the dressing rules. */
export function checkPlaceSpec(spec: unknown, tops: string[] = []): string[] {
  const parsed = placeSpecSchema.safeParse(spec);
  if (!parsed.success) return issueLines(parsed.error);
  return placeProblems(parsed.data, tops);
}
