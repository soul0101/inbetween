/**
 * Conservative bounding boxes for simple SVG markup, without a DOM.
 * Supports circle, ellipse, rect, line, polygon, polyline and path (all commands),
 * plus transform attributes on elements and on enclosing <g> groups.
 * Bezier control points are included, so boxes may be slightly larger than the ink.
 */
import { IDENTITY, apply, multiply, rotateAbout, scale, translate, type Mat } from "./fk";
import type { Bounds, Vec2 } from "./types";

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const emptyBox = (): Box => ({ minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
export const isEmpty = (b: Box) => !(b.minX <= b.maxX && b.minY <= b.maxY);

export function addPoint(b: Box, p: Vec2) {
  if (p.x < b.minX) b.minX = p.x;
  if (p.y < b.minY) b.minY = p.y;
  if (p.x > b.maxX) b.maxX = p.x;
  if (p.y > b.maxY) b.maxY = p.y;
}

export function unionBox(a: Box, b: Box): Box {
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

/** Transform a box (its four corners) and return the axis-aligned result. */
export function transformBox(m: Mat, b: Box): Box {
  const out = emptyBox();
  if (isEmpty(b)) return out;
  for (const p of [
    { x: b.minX, y: b.minY },
    { x: b.maxX, y: b.minY },
    { x: b.maxX, y: b.maxY },
    { x: b.minX, y: b.maxY },
  ])
    addPoint(out, apply(m, p));
  return out;
}

export const boxToBounds = (b: Box): Bounds => ({ x: b.minX, y: b.minY, w: b.maxX - b.minX, h: b.maxY - b.minY });

/** Distance from a point to a box (0 when inside). */
export function distanceToBox(b: Box, p: Vec2): number {
  const dx = Math.max(b.minX - p.x, 0, p.x - b.maxX);
  const dy = Math.max(b.minY - p.y, 0, p.y - b.maxY);
  return Math.hypot(dx, dy);
}

const NUM_RE = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
const nums = (s: string | undefined) => (s ? (s.match(NUM_RE) ?? []).map(Number) : []);

export function parseTransform(s: string | undefined): Mat {
  let m: Mat = IDENTITY;
  if (!s) return m;
  const re = /(matrix|translate|scale|rotate)\s*\(([^)]*)\)/g;
  let r: RegExpExecArray | null;
  while ((r = re.exec(s))) {
    const a = nums(r[2]);
    let t: Mat = IDENTITY;
    if (r[1] === "matrix" && a.length >= 6) t = [a[0], a[1], a[2], a[3], a[4], a[5]];
    else if (r[1] === "translate") t = translate(a[0] ?? 0, a[1] ?? 0);
    else if (r[1] === "scale") t = scale(a[0] ?? 1, a[1] ?? a[0] ?? 1);
    else if (r[1] === "rotate") t = rotateAbout(a[0] ?? 0, { x: a[1] ?? 0, y: a[2] ?? 0 });
    m = multiply(m, t);
  }
  return m;
}

function attrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let r: RegExpExecArray | null;
  while ((r = re.exec(s))) out[r[1]] = r[3] ?? r[4] ?? "";
  return out;
}

function arcBox(b: Box, p0: Vec2, rx: number, ry: number, phiDeg: number, large: number, sweep: number, p1: Vec2) {
  addPoint(b, p1);
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (rx === 0 || ry === 0) return;
  const phi = (phiDeg * Math.PI) / 180;
  const cp = Math.cos(phi);
  const sp = Math.sin(phi);
  const dx = (p0.x - p1.x) / 2;
  const dy = (p0.y - p1.y) / 2;
  const x1 = cp * dx + sp * dy;
  const y1 = -sp * dx + cp * dy;
  const lam = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lam > 1) {
    rx *= Math.sqrt(lam);
    ry *= Math.sqrt(lam);
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  let co = Math.sqrt(Math.max(0, num / den));
  if (large === sweep) co = -co;
  const cxp = (co * rx * y1) / ry;
  const cyp = (-co * ry * x1) / rx;
  const cx = cp * cxp - sp * cyp + (p0.x + p1.x) / 2;
  const cy = sp * cxp + cp * cyp + (p0.y + p1.y) / 2;
  // Conservative: the whole ellipse's box.
  const hx = Math.sqrt(rx * rx * cp * cp + ry * ry * sp * sp);
  const hy = Math.sqrt(rx * rx * sp * sp + ry * ry * cp * cp);
  addPoint(b, { x: cx - hx, y: cy - hy });
  addPoint(b, { x: cx + hx, y: cy + hy });
}

export function pathBox(d: string): Box {
  const b = emptyBox();
  const tokens = d.match(/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  let i = 0;
  let cmd = "";
  let cur = { x: 0, y: 0 };
  let start = { x: 0, y: 0 };
  const isCmd = (s: string) => /^[A-Za-z]$/.test(s);
  const n = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (isCmd(tokens[i])) cmd = tokens[i++];
    if (!cmd) break;
    const rel = cmd === cmd.toLowerCase();
    const o = rel ? cur : { x: 0, y: 0 };
    const pt = () => {
      const x = n();
      const y = n();
      return { x: o.x + x, y: o.y + y };
    };
    switch (cmd.toUpperCase()) {
      case "M":
        cur = pt();
        start = cur;
        addPoint(b, cur);
        cmd = rel ? "l" : "L";
        break;
      case "L":
        cur = pt();
        addPoint(b, cur);
        break;
      case "H":
        cur = { x: (rel ? cur.x : 0) + n(), y: cur.y };
        addPoint(b, cur);
        break;
      case "V":
        cur = { x: cur.x, y: (rel ? cur.y : 0) + n() };
        addPoint(b, cur);
        break;
      case "C": {
        const c1 = pt();
        const c2 = pt();
        const e = pt();
        addPoint(b, c1);
        addPoint(b, c2);
        addPoint(b, e);
        cur = e;
        break;
      }
      case "S":
      case "Q": {
        const c = pt();
        const e = pt();
        addPoint(b, c);
        addPoint(b, e);
        cur = e;
        break;
      }
      case "T":
        cur = pt();
        addPoint(b, cur);
        break;
      case "A": {
        const rx = n();
        const ry = n();
        const phi = n();
        const large = n();
        const sweep = n();
        const e = pt();
        arcBox(b, cur, rx, ry, phi, large, sweep, e);
        cur = e;
        break;
      }
      case "Z":
        cur = start;
        break;
      default:
        i++;
    }
    if (Number.isNaN(cur.x) || Number.isNaN(cur.y)) break;
  }
  return b;
}

function shapeBox(tag: string, a: Record<string, string>): Box {
  const b = emptyBox();
  const f = (k: string, d = 0) => (a[k] !== undefined ? Number(a[k]) : d);
  switch (tag) {
    case "circle": {
      const r = f("r");
      addPoint(b, { x: f("cx") - r, y: f("cy") - r });
      addPoint(b, { x: f("cx") + r, y: f("cy") + r });
      break;
    }
    case "ellipse":
      addPoint(b, { x: f("cx") - f("rx"), y: f("cy") - f("ry") });
      addPoint(b, { x: f("cx") + f("rx"), y: f("cy") + f("ry") });
      break;
    case "rect":
      addPoint(b, { x: f("x"), y: f("y") });
      addPoint(b, { x: f("x") + f("width"), y: f("y") + f("height") });
      break;
    case "line":
      addPoint(b, { x: f("x1"), y: f("y1") });
      addPoint(b, { x: f("x2"), y: f("y2") });
      break;
    case "polygon":
    case "polyline": {
      const v = nums(a.points);
      for (let i = 0; i + 1 < v.length; i += 2) addPoint(b, { x: v[i], y: v[i + 1] });
      break;
    }
    case "path":
      return pathBox(a.d ?? "");
  }
  return b;
}

const cache = new Map<string, Box>();

/** Bounding box of SVG markup in its own coordinate space. */
export function svgBox(svg: string): Box {
  const hit = cache.get(svg);
  if (hit) return { ...hit };
  let box = emptyBox();
  const stack: Mat[] = [IDENTITY];
  const re = /<(\/?)([a-zA-Z]+)([^>]*?)(\/?)>/g;
  let r: RegExpExecArray | null;
  while ((r = re.exec(svg))) {
    const [, closing, tag, rest, selfClose] = r;
    const top = stack[stack.length - 1];
    if (closing) {
      if (tag === "g" && stack.length > 1) stack.pop();
      continue;
    }
    const a = attrs(rest);
    const m = multiply(top, parseTransform(a.transform));
    if (tag === "g") {
      if (!selfClose) stack.push(m);
      continue;
    }
    const local = shapeBox(tag, a);
    if (!isEmpty(local)) box = unionBox(box, transformBox(m, local));
  }
  cache.set(svg, box);
  return { ...box };
}
