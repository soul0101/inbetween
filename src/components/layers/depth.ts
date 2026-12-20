/**
 * Geometry of the depth view: where each plane stands along z (spaced by depth, not evenly), the
 * tilt, and the 2D fit that keeps the whole projected stack inside the card with even margins.
 * Units are px of the stage box; the origin is the box centre (the perspective origin).
 */

/** Place of each plane along z, in units of DEPTH_UNIT x box width (back = 0). */
const Z: Record<string, number> = {
  sky: 0,
  far: 0.7,
  mid: 2.0,
  wall: 2.3,
  floor: 3.1,
  cast: 3.6,
  front: 5.2,
  light: 5.8,
  captions: 6.6,
  finish: 6.6,
};
const DEPTH_UNIT = 0.085;
/** Gentle tilt: turned to the side and a little from above. */
export const TILT = { x: -7, y: -26 };
const PERSPECTIVE = 2.8;
const LIFT = 0.05;
/** The row of name tabs above the stack. */
export const TAB_H = 24;
const TAB_GAP = 6;

export interface DepthLayout {
  /** translateZ of each plane, px. */
  z: Record<string, number>;
  lift: number;
  perspective: number;
  /** 2D fit of the projected stack: translate then scale about the box centre. */
  fit: { tx: number; ty: number; k: number };
  /** Name tabs in one row along the top, and the plane corner each one points to (box px from top left). */
  tabs: { id: string; x: number; w: number; ax: number; ay: number }[];
  /** Where each tab's hairline meets its plane's top edge (box px). */
  tabY: number;
}

const rad = (d: number) => (d * Math.PI) / 180;

/** A point of the rig after rotateX(TILT.x) rotateY(TILT.y) and the perspective, relative to the centre. */
function project(x: number, y: number, z: number, p: number): [number, number] {
  const cy = Math.cos(rad(TILT.y));
  const sy = Math.sin(rad(TILT.y));
  const cx = Math.cos(rad(TILT.x));
  const sx = Math.sin(rad(TILT.x));
  const x1 = x * cy + z * sy;
  const z1 = -x * sy + z * cy;
  const y2 = y * cx - z1 * sx;
  const z2 = y * sx + z1 * cx;
  const f = p / (p - z2);
  return [x1 * f, y2 * f];
}

/** Estimated tab width for a label (13 px semibold, 9 px padding). */
const tabWidth = (label: string) => Math.round(label.length * 7.4 + 18);

export function depthLayout(planes: { id: string; label: string }[], w: number, h: number, hover?: string | null): DepthLayout {
  const unit = DEPTH_UNIT * w;
  const ids = planes.map((p) => p.id);
  const zs = ids.map((id) => Z[id] ?? 3);
  const mid = (Math.min(...zs) + Math.max(...zs)) / 2;
  const z: Record<string, number> = {};
  ids.forEach((id, i) => (z[id] = (zs[i] - mid) * unit));
  const lift = LIFT * w;
  const p = PERSPECTIVE * w;

  // Bounds of every plane's rectangle (the hovered one lifted).
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  const corner: Record<string, [number, number, number, number]> = {};
  for (const id of ids) {
    const up = hover === id ? lift : 0;
    for (const [cx, cy] of [
      [-w / 2, -h / 2],
      [w / 2, -h / 2],
      [-w / 2, h / 2],
      [w / 2, h / 2],
    ]) {
      const [px, py] = project(cx, cy - up / 2, z[id] + up, p);
      x0 = Math.min(x0, px);
      x1 = Math.max(x1, px);
      y0 = Math.min(y0, py);
      y1 = Math.max(y1, py);
    }
    corner[id] = [...project(-w / 2, -h / 2 - up / 2, z[id] + up, p), ...project(w / 2, -h / 2 - up / 2, z[id] + up, p)];
  }

  // Fit below the tab row with even margins.
  const m = Math.max(14, Math.round(Math.min(w, h) * 0.05));
  const top = m + TAB_H + 14;
  const k = Math.min((w - 2 * m) / (x1 - x0), (h - top - m) / (y1 - y0));
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const tx = -cx * k;
  const ty = (top - m) / 2 - cy * k;

  // Tabs over their planes' top edges, the front plane's at its left corner and each one further
  // back a little further along its edge, then pushed apart to one tidy row.
  const n = planes.length;
  const tabs = planes
    .map((pl, i) => {
      const [lx, , rx] = corner[pl.id];
      const along = n > 1 ? ((n - 1 - i) / (n - 1)) * 0.8 : 0;
      const tw = tabWidth(pl.label);
      const X = w / 2 + tx + (lx + (rx - lx) * along) * k - tw / 2;
      return { id: pl.id, w: tw, ax: X, ay: 0, x: X };
    })
    .sort((a, b) => a.ax - b.ax);
  for (let i = 1; i < tabs.length; i++) tabs[i].x = Math.max(tabs[i].x, tabs[i - 1].x + tabs[i - 1].w + TAB_GAP);
  const over = tabs.length ? tabs[tabs.length - 1].x + tabs[tabs.length - 1].w - (w - m) : 0;
  if (over > 0) for (const t of tabs) t.x -= over;
  const under = tabs.length ? m - tabs[0].x : 0;
  if (under > 0) for (const t of tabs) t.x += under;
  // Each hairline drops straight down from its tab to the plane's top edge.
  for (const t of tabs) {
    const [lx, ly, rx, ry] = corner[t.id];
    const L = w / 2 + tx + lx * k;
    const R = w / 2 + tx + rx * k;
    const at = Math.min(Math.max(t.x + t.w / 2, L + 6), R - 6);
    const f = (at - L) / (R - L || 1);
    t.ax = at;
    t.ay = h / 2 + ty + (ly + (ry - ly) * f) * k;
  }

  return { z, lift, perspective: p, fit: { tx, ty, k }, tabs, tabY: m };
}
