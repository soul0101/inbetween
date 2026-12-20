/**
 * Set library, film look v5. A place is built as a stack of planes, back to front:
 * sky, far (the view), wall (interiors) or mid (exteriors), floor, [cast], front, light.
 * Pure and deterministic: ids derive from the place and the time, so several places can
 * share one SVG document.
 */
import { FLOOR_Y, GROUND_Y } from "../kit/house";
import { dark, n } from "../look/ink";
import type { PieceKind, PlaceSpec, SetPiece, TimeOfDay } from "../spec";
import type { SceneLayer, SceneLook } from "../types";
import { outline, type Glow, type Pen } from "./draw";
import { TIME_LOOK, TIMES } from "./palette";
import { KINDS, WINDOW_GLASS, type Drawn } from "./pieces";
import { farPlane, floorPatches, groundPlane, lightPlane, skyPlane, VIEW_LABEL, wallPlane, washPlane, type Rect } from "./planes";
import { clamp, finishColors, hash, isHex, num, rng } from "./util";

export { PIECE_CATALOG, type PieceInfo } from "./pieces";
export { SAMPLE_PLACES } from "./samples";
export { TIMES } from "./palette";

const HORIZON = { interior: 600, exterior: 756 };
/** How much larger a piece is drawn on the front plane. */
const FRONT_SCALE = 1.7;

type Plane = SetPiece["plane"];
type LayerPiece = NonNullable<SceneLayer["pieces"]>[number];

interface Placed {
  piece: SetPiece;
  plane: Plane;
  k: number;
  tx: number;
  ty: number;
  /** Sort key on the floor plane. */
  z: number;
}

const KIND_SET = new Set(Object.keys(KINDS));

/** Coerce a model-written piece list into something drawable. */
function normalise(spec: PlaceSpec): SetPiece[] {
  const interior = spec.kind === "interior";
  const seen = new Set<string>();
  const out: SetPiece[] = [];
  for (const raw of Array.isArray(spec.pieces) ? spec.pieces.slice(0, 14) : []) {
    if (!raw || !KIND_SET.has(raw.kind)) continue;
    const def = KINDS[raw.kind as PieceKind];
    let plane: Plane = (["wall", "floor", "mid", "front"] as const).includes(raw.plane) ? raw.plane : def.info.planes[0];
    if (!def.info.planes.includes(plane) && plane !== "front") plane = def.info.planes[0];
    if (plane === "front" && !def.info.planes.includes("front") && def.origin === "centre") plane = def.info.planes[0];
    if (interior && plane === "mid") plane = def.info.planes.includes("floor") ? "floor" : "wall";
    if (!interior && plane === "wall") plane = "mid";
    let id = String(raw.id || raw.kind).replace(/[^a-zA-Z0-9-]/g, "-").slice(0, 40) || raw.kind;
    while (seen.has(id)) id += "-2";
    seen.add(id);
    out.push({ ...raw, id, plane, x: plane === "front" ? clamp(num(raw.x, 960), 0, 1920) : clamp(num(raw.x, 960), -200, 2120) });
  }
  return out;
}

/** Where a piece goes on stage and at what size. */
function place(piece: SetPiece, interior: boolean, order: number): Placed {
  const def = KINDS[piece.kind];
  const k = clamp(num(piece.scale, 1), 0.6, 1.6);
  const x = piece.x;
  const plane = piece.plane;
  if (plane === "front") {
    const kk = k * FRONT_SCALE;
    const h = piece.kind === "drawn" ? clamp(num(piece.height, 200), 10, 400) : def.info.height;
    // low, so the bottom of the frame crops it
    return { piece, plane, k: kk, tx: x, ty: 1080 + h * kk * 0.3, z: 9999 + order };
  }
  if (plane === "wall") {
    if (piece.kind === "door") return { piece, plane, k, tx: x, ty: FLOOR_Y, z: order };
    const y = clamp(num(piece.y, def.y ?? 300), 120, 600);
    if (piece.kind === "drawn") return { piece, plane, k, tx: x, ty: y + (clamp(num(piece.height, 200), 10, 400) * k) / 2, z: order };
    if (piece.kind === "sign") return { piece, plane, k, tx: x, ty: y, z: order };
    return { piece, plane, k, tx: x, ty: piece.kind === "pendant" ? clamp(num(piece.y, def.y ?? 110), -200, 600) : y, z: order };
  }
  if (plane === "mid") return { piece, plane, k, tx: x, ty: FLOOR_Y + 2, z: order };
  // floor
  let base = def.base ?? FLOOR_Y + 20;
  if (!interior && (piece.kind === "tree" || piece.kind === "bush" || piece.kind === "fence")) base = FLOOR_Y + 30;
  if (piece.kind === "rug") base = interior ? GROUND_Y + 22 : GROUND_Y + 30;
  return { piece, plane, k, tx: x, ty: base, z: def.under ? -1000 + order : base * 10 + order };
}

interface Ctx {
  uid: string;
  time: TimeOfDay;
  interior: boolean;
  light: 1 | -1;
  glows: Glow[];
}

function drawPlaced(pl: Placed, c: Ctx): { svg: string; box: LayerPiece } {
  const { piece, k, tx, ty } = pl;
  const def = KINDS[piece.kind];
  const tl = TIME_LOOK[c.time];
  const lw = (pl.plane === "front" ? 3.5 * 1.25 : 3.5) / k;
  let count = 0;
  const pen: Pen = {
    id: (stem) => `${c.uid}-${piece.id}-${stem}${count++}`,
    lw,
    so: outline(lw),
    light: c.light,
    lamp: c.interior ? tl.lamps.int : tl.lamps.ext,
    lit: tl.litShare,
    night: c.time === "night",
    interior: c.interior,
    rnd: rng(`${c.uid}:${piece.id}`),
    glow: (x, y, r, color, kk) => c.glows.push({ x: tx + x * k, y: ty + y * k, r: r * k, color, k: kk }),
    color: isHex(piece.color) ? piece.color : def.color,
    accent: isHex(piece.accent) ? piece.accent : isHex(piece.color) && def.accent === def.color ? piece.color : def.accent,
  };
  if (!def.lamp && piece.kind !== "building" && piece.kind !== "shopfront" && piece.kind !== "screen" && piece.kind !== "server") pen.lamp = 0;
  const d: Drawn = def.draw(pen, piece);
  const [bx, by, bw, bh] = d.box;
  // Outer group without a transform, so the interface can animate each piece arriving on its own.
  const pid = String(piece.id).replace(/[^A-Za-z0-9_.:-]/g, "-");
  const svg = d.svg ? `<g data-piece="${pid}"><g transform="translate(${n(tx)},${n(ty)}) scale(${n(k)})">${d.svg}</g></g>` : "";
  return { svg, box: { id: piece.id, label: piece.label || def.info.label, x: n(tx + bx * k), y: n(ty + by * k), w: n(bw * k), h: n(bh * k) } };
}

/** Stage rectangle of a window's glass (the hole in the wall). */
function glassRect(p: Placed): Rect {
  return { x: p.tx - (WINDOW_GLASS.w / 2) * p.k, y: p.ty - (WINDOW_GLASS.h / 2) * p.k, w: WINDOW_GLASS.w * p.k, h: WINDOW_GLASS.h * p.k };
}

function sunAt(time: TimeOfDay, interior: boolean, win: Rect | null): { x: number; y: number } {
  if (interior && win) {
    const cx = win.x + win.w / 2;
    const off = cx < 960 ? 1 : -1;
    switch (time) {
      case "morning":
        return { x: cx + off * win.w * 0.22, y: win.y + win.h * 0.28 };
      case "day":
        return { x: cx + off * win.w * 0.3, y: win.y + win.h * 0.08 };
      case "golden":
        return { x: cx - off * win.w * 0.12, y: win.y + win.h * 0.55 };
      case "dusk":
        return { x: cx, y: HORIZON.interior + 20 };
      default:
        return { x: cx + off * win.w * 0.2, y: win.y + win.h * 0.24 };
    }
  }
  const H = interior ? HORIZON.interior : HORIZON.exterior;
  switch (time) {
    case "morning":
      return { x: 420, y: 300 };
    case "day":
      return { x: 1400, y: 140 };
    case "golden":
      return { x: 1460, y: 540 };
    case "dusk":
      return { x: 1540, y: H - 30 };
    default:
      return { x: 1480, y: 210 };
  }
}

const DEFAULT_WALL: NonNullable<PlaceSpec["wall"]> = { color: "#7FA3A8", pattern: "plain", accent: "#6A8E94" };

/**
 * Build a place as scene layers in draw order. `opts.time` overrides `spec.time`.
 * Layers: sky, far, wall | mid, floor, front, light, wash (the last two are both plane "light").
 */
export function buildPlace(spec: PlaceSpec, opts?: { time?: TimeOfDay }): { layers: SceneLayer[]; look: SceneLook } {
  const time: TimeOfDay = TIMES.includes(opts?.time as TimeOfDay) ? (opts!.time as TimeOfDay) : TIMES.includes(spec.time) ? spec.time : "day";
  const interior = spec.kind === "interior";
  const tl = TIME_LOOK[time];
  const uid = "pl" + hash(JSON.stringify({ ...spec, time: undefined }) + "|" + time);
  const pieces = normalise(spec);
  const placed = pieces.map((p, i) => place(p, interior, i));

  const windows = interior ? placed.filter((p) => p.plane === "wall" && p.piece.kind === "window") : [];
  const glass = windows.map(glassRect);
  const firstWin = glass[0] ?? null;
  const sun = sunAt(time, interior, firstWin);
  const light: 1 | -1 = interior ? (firstWin ? (firstWin.x + firstWin.w / 2 < 960 ? -1 : 1) : -1) : sun.x < 960 ? -1 : 1;
  const ctx: Ctx = { uid, time, interior, light, glows: [] };
  const H = interior ? HORIZON.interior : HORIZON.exterior;
  const [tint, tintK] = interior ? tl.tint.int : tl.tint.ext;
  const fin = (svg: string) => finishColors(svg, tint, tintK);

  const drawSet = (list: Placed[]) => {
    const out = list.map((p) => drawPlaced(p, ctx));
    return { svg: out.map((o) => o.svg).join(""), pieces: out.map((o) => o.box) };
  };

  const layers: SceneLayer[] = [];
  layers.push({
    id: `${uid}-sky`,
    plane: "sky",
    label: "Sky",
    depth: 0,
    svg: finishColors(skyPlane({ uid, tl, horizon: H, sun, rnd: rng(uid + "sky"), clouds: glass.map((g) => g.x + g.w * 0.3) }), null, 0),
  });
  layers.push({ id: `${uid}-far`, plane: "far", label: VIEW_LABEL[spec.view] ?? "View", depth: 0.3, svg: finishColors(farPlane({ view: VIEW_LABEL[spec.view] ? spec.view : "sky", tl, horizon: H, sun, rnd: rng(uid + "far") }), null, 0) });

  const byPlane = (pl: Plane) => placed.filter((p) => p.plane === pl);
  if (interior) {
    const wall = spec.wall && isHex(spec.wall.color) ? { ...DEFAULT_WALL, ...spec.wall, accent: isHex(spec.wall.accent) ? spec.wall.accent : dark(spec.wall.color, 0.12) } : DEFAULT_WALL;
    const set = drawSet(byPlane("wall"));
    layers.push({
      id: `${uid}-wall`,
      plane: "wall",
      label: "Wall",
      depth: 0.92,
      svg: fin(wallPlane({ uid, wall, holes: glass, floorY: FLOOR_Y, light, rnd: rng(uid + "wall") }) + set.svg),
      pieces: set.pieces,
    });
  } else {
    const set = drawSet(byPlane("mid"));
    layers.push({ id: `${uid}-mid`, plane: "mid", label: "Street", depth: 0.6, svg: fin(set.svg), pieces: set.pieces });
  }
  const floorList = byPlane("floor").sort((a, b) => a.z - b.z);
  // things lying on the floor (rugs) go under the window light; standing pieces over it
  const lying = drawSet(floorList.filter((p) => KINDS[p.piece.kind].under));
  const standing = drawSet(floorList.filter((p) => !KINDS[p.piece.kind].under));
  const floorSet = { svg: "", pieces: [...lying.pieces, ...standing.pieces] };
  layers.push({
    id: `${uid}-floor`,
    plane: "floor",
    label: "Floor",
    depth: 1,
    svg: fin(groundPlane({ uid, ground: spec.ground, interior, floorY: FLOOR_Y, rnd: rng(uid + "ground"), light })) + fin(lying.svg) + floorPatches({ tl, windows: glass, light, floorY: FLOOR_Y }) + fin(standing.svg),
    pieces: floorSet.pieces,
  });
  const frontSet = drawSet(byPlane("front"));
  layers.push({
    id: `${uid}-front`,
    plane: "front",
    label: "Foreground",
    depth: 1.35,
    front: true,
    blur: 2.2,
    svg: finishColors(frontSet.svg, tint, Math.min(0.6, tintK + 0.12)),
    pieces: frontSet.pieces,
  });
  layers.push({
    id: `${uid}-light`,
    plane: "light",
    label: "Light",
    depth: 1,
    front: true,
    blend: "screen",
    svg: lightPlane({ uid, tl, windows: glass, light, glows: ctx.glows, floorY: FLOOR_Y, rnd: rng(uid + "light"), motes: interior && tl.shaft[1] > 0.08 }),
  });
  const [wash, washK, mode] = interior ? tl.wash.int : tl.wash.ext;
  layers.push({ id: `${uid}-wash`, plane: "light", label: "Light wash", depth: 0, screen: true, front: true, blend: mode, opacity: washK, svg: washPlane(wash) });

  return { layers, look: { light, rim: interior ? tl.rim.int : tl.rim.ext, grain: 0.34, vignette: 0.4 } };
}

/** Draw one piece on its own (tests, previews). Box is in stage space. */
export function drawPiece(piece: SetPiece, opts?: { time?: TimeOfDay; interior?: boolean; light?: 1 | -1 }): { svg: string; box: LayerPiece } {
  const interior = opts?.interior ?? true;
  const time = opts?.time ?? "day";
  const pl = place({ ...piece, x: clamp(num(piece.x, 960), -200, 2120) }, interior, 0);
  const ctx: Ctx = { uid: "pc" + hash(JSON.stringify(piece) + time), time, interior, light: opts?.light ?? -1, glows: [] };
  const out = drawPlaced(pl, ctx);
  return { svg: finishColors(out.svg, null, 0), box: out.box };
}
