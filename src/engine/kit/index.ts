/**
 * The house-style kit: a CharacterSpec becomes a front-facing Rig (character.ts, film look v5),
 * a PropSpec a Prop and a SetSpec the old flat stage layers (places use sets/). Signatures are
 * frozen (see spec.ts); new parameters are optional.
 */
import { shade } from "../rigs/reference";
import type { PropSpec, SetSpec } from "../spec";
import type { Prop, SceneLayer } from "../types";
import { STAGE } from "../types";
import { FLOOR_Y, GROUND_Y } from "./house";
import { inkWrap } from "./character";
import { sanitizeSvg } from "./sanitize";

export { sanitizeSvg } from "./sanitize";
export { KIT_SCALE, STAGE_UNIT_SCALE, GROUND_Y, FLOOR_Y, houseGeometry, NOMINAL_GEOMETRY, DEFAULT_BUILD, type HouseGeometry } from "./house";
export { memberSpec, memberIndex, memberRigId } from "./members";
export { buildRig, inkWrap, HAND_SHAPES, handChannel, stowChannel, type HandShape, type RigLight } from "./character";

export const INK = "#1C1B19";
export const PAPER = "#FFFDF8";

const n = (v: number) => Math.round(v * 100) / 100;
const HEX = /^#[0-9a-fA-F]{6}$/;
const hex = (v: unknown, d: string) => {
  if (typeof v !== "string") return d;
  if (HEX.test(v)) return v;
  if (/^#[0-9a-fA-F]{3}$/.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  return d;
};

const circle = (cx: number, cy: number, r: number, fill: string) =>
  `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${fill}"/>`;
const rect = (x: number, y: number, w: number, h: number, rx: number, fill: string) =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(rx)}" fill="${fill}"/>`;

/* ------------------------------------------------------------------ */
/* buildProp                                                           */
/* ------------------------------------------------------------------ */

/**
 * A prop from a spec: the drawing is sanitised and moved so its origin is the grip point
 * (when it has one) or the bottom centre (things that stand on the floor).
 */
export function buildProp(id: string, name: string, spec: PropSpec, opts?: { outline?: boolean }): Prop {
  const w = Math.min(240, Math.max(1, Number(spec?.width) || 100));
  const h = Math.min(240, Math.max(1, Number(spec?.height) || 100));
  const svg = sanitizeSvg(typeof spec?.svg === "string" ? spec.svg : "");
  const grip =
    spec?.grip && Number.isFinite(spec.grip.x) && Number.isFinite(spec.grip.y)
      ? { x: spec.grip.x, y: spec.grip.y }
      : null;
  const ox = grip ? grip.x : w / 2;
  const oy = grip ? grip.y : h;
  const scale = Number.isFinite(spec?.scale) && (spec.scale as number) > 0 ? Math.min(4, spec.scale as number) : 1;
  return {
    id,
    name,
    svg: `<g transform="translate(${n(-ox)} ${n(-oy)})">${opts?.outline ? inkWrap(svg, 2.4) : svg}</g>`,
    bounds: { x: n(-ox), y: n(-oy), w, h },
    grip: !!grip,
    scale,
  };
}

/* ------------------------------------------------------------------ */
/* buildSet                                                            */
/* ------------------------------------------------------------------ */

/** Floor line of the house set, in stage units. */
export const SET_FLOOR_Y = FLOOR_Y;
/** Where feet stand by default on the house set. */
export const SET_GROUND_Y = GROUND_Y;

/** A flat studio set: wall, one pale geometric shape and a floor band. */
/** Visible part of the wall layer over a scene (from setWindow): the shape is fitted and placed inside it. */
export interface SetWindow {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Set layers: a flat wall with one soft shape, and the floor band. Without a window the shape
 * sits at `shapeX` at its full size; with one (compose passes the framed view) it is scaled to
 * the visible wall and `shapeX` is a hint, clamped so the frame never cuts the shape.
 */
export function buildSet(set: SetSpec, win?: SetWindow): SceneLayer[] {
  const wall = hex(set?.wall, "#EFE9DC");
  const floor = hex(set?.floor, "#E3DAC8");
  const sc = hex(set?.shapeColor, "#E6DCCB");
  const hint = Number.isFinite(set?.shapeX) ? set.shapeX : STAGE.width / 2;
  const F = SET_FLOOR_Y;
  // Nominal shapes around a local origin: bottom centre (on the floor) or centre (floating).
  let body = "";
  let w = 0;
  let h = 0;
  let floating = false;
  switch (set?.shape) {
    case "arch":
      body = `<path d="M-300 0V-296a300 300 0 0 1 600 0V0z" fill="${sc}"/>`;
      w = 600;
      h = 596;
      break;
    case "disc":
      body = circle(0, 0, 330, sc);
      w = 660;
      h = 660;
      floating = true;
      break;
    case "panel":
      body = rect(-300, -566, 600, 606, 28, sc);
      w = 600;
      h = 566;
      break;
    case "window":
      body =
        rect(-230, -201, 460, 380, 18, sc) +
        rect(-7, -201, 14, 380, 0, wall) +
        rect(-230, -18, 460, 14, 0, wall) +
        rect(-260, 179, 520, 22, 8, shade(sc, 0.06));
      w = 520;
      h = 402;
      floating = true;
      break;
    default:
      body = "";
  }
  let shape = "";
  if (body) {
    let k = 1;
    let cx = Math.min(1720, Math.max(200, hint));
    let cy = floating ? (set?.shape === "disc" ? 472 : 390) : F;
    if (win) {
      const room = F - win.top;
      const across = win.right - win.left;
      k = Math.max(0.35, Math.min(1.15, (0.74 * room) / h, (0.42 * across) / w));
      const m = 0.05 * across + (w * k) / 2;
      cx = win.left + m <= win.right - m ? Math.min(win.right - m, Math.max(win.left + m, hint)) : (win.left + win.right) / 2;
      if (floating) cy = win.top + 0.12 * room + (h * k) / 2;
    }
    shape = `<g transform="translate(${n(cx)} ${n(cy)}) scale(${n(k)})">${body}</g>`;
  }
  // The shape is its own layer (same depth as the wall) so a scene can settle it in.
  return [
    { id: "set.wall", depth: 0.85, svg: rect(-1200, -1200, 4320, 3400, 0, wall) },
    ...(shape ? [{ id: "set.shape", depth: 0.85, svg: shape }] : []),
    { id: "set.floor", depth: 1, svg: rect(-1200, F, 4320, 1600, 0, floor) },
  ];
}
