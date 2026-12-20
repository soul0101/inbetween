/**
 * The planes behind and around the pieces: sky, far view, wall, ground, light and wash.
 * Every plane covers BLEED (600+ px past the stage on every side).
 */
import { dark, lite, mix, n, SET_LINE, SHADE, WARM } from "../look/ink";
import type { PlaceSpec } from "../spec";
import type { Glow } from "./draw";
import type { TimeLook } from "./palette";
import { LIT_WINDOW } from "./palette";
import { BH, BLEED, BW, E, r4 } from "./util";

const { x0: X0, y0: Y0, x1: X1, y1: Y1 } = BLEED;
const FULL = r4(X0, Y0, BW, BH);
const so = (w = 3.5): string => `stroke="${SET_LINE}" stroke-width="${w}" stroke-linejoin="round"`;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/* ------------------------------------------------------------------ sky */

function cloud(x: number, y: number, s: number, c: string, sh: string, op: number): string {
  return (
    `<g transform="translate(${n(x)},${n(y)}) scale(${n(s)})" opacity="${op}"><path d="M-70,0 a26,26 0 0 1 30,-30 a34,34 0 0 1 62,-10 a26,26 0 0 1 44,26 a16,16 0 0 1 -6,14 Z" fill="${c}"/>` +
    `<path d="M-70,0 H60 a16,16 0 0 0 6,-8 H-66 Z" fill="${sh}" opacity=".55"/></g>`
  );
}

export function skyPlane(o: { uid: string; tl: TimeLook; horizon: number; sun: { x: number; y: number }; rnd: () => number; clouds: number[] }): string {
  const { uid, tl, horizon, sun, rnd } = o;
  const g = `${uid}-skyg`;
  const sg = `${uid}-sung`;
  let s =
    `<defs><linearGradient id="${g}" gradientUnits="userSpaceOnUse" x1="0" y1="-120" x2="0" y2="${horizon + 40}">${tl.sky.map(([k, c]) => `<stop offset="${k}" stop-color="${c}"/>`).join("")}</linearGradient>` +
    `<radialGradient id="${sg}"><stop offset="0" stop-color="${tl.sunGlow}" stop-opacity=".85"/><stop offset=".35" stop-color="${tl.sunGlow}" stop-opacity=".32"/><stop offset="1" stop-color="${tl.sunGlow}" stop-opacity="0"/></radialGradient></defs>` +
    `<rect ${FULL} fill="url(#${g})"/>`;
  if (tl.stars) {
    const count = tl.moon ? 120 : 60;
    for (let i = 0; i < count; i++) {
      const x = X0 + rnd() * BW;
      const y = Y0 + rnd() * (horizon - 160 - Y0) * (tl.moon ? 1 : 0.7);
      const r = 1 + rnd() * 1.8;
      const op = n((tl.moon ? 0.45 : 0.25) + rnd() * 0.5);
      s += `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="#FFF6D8" opacity="${op}"/>`;
      if (r > 2.5 && tl.moon) s += `<path d="M${n(x - 7)},${n(y)} H${n(x + 7)} M${n(x)},${n(y - 7)} V${n(y + 7)}" stroke="#FFF6D8" stroke-width="1.4" opacity="${op}"/>`;
    }
  }
  const R = tl.sunR;
  s += `<circle cx="${n(sun.x)}" cy="${n(sun.y)}" r="${n(R * 4)}" fill="url(#${sg})"/>`;
  if (tl.moon) {
    s += `<circle cx="${n(sun.x)}" cy="${n(sun.y)}" r="${R}" fill="${tl.sunDisc}"/>`;
    s += `<circle cx="${n(sun.x - R * 0.3)}" cy="${n(sun.y - R * 0.2)}" r="${n(R * 0.22)}" fill="#D8D4C0" opacity=".8"/><circle cx="${n(sun.x + R * 0.35)}" cy="${n(sun.y + R * 0.3)}" r="${n(R * 0.15)}" fill="#D8D4C0" opacity=".8"/><circle cx="${n(sun.x + R * 0.1)}" cy="${n(sun.y - R * 0.5)}" r="${n(R * 0.1)}" fill="#D8D4C0" opacity=".8"/>`;
  } else s += `<circle cx="${n(sun.x)}" cy="${n(sun.y)}" r="${R}" fill="${tl.sunDisc}"/>`;
  // clouds: a few spread over the bleed, plus any requested positions (behind windows)
  const xs = [-420, 260, 980, 1640, 2300, ...o.clouds];
  xs.forEach((cx, i) => {
    const x = cx + (rnd() - 0.5) * 160;
    const y = i >= 5 ? horizon - 330 + rnd() * 70 : 80 + rnd() * 220;
    const k = 0.8 + rnd() * 0.8;
    s += cloud(x, y, k, tl.cloud[0], tl.cloud[1], tl.cloudOpacity);
  });
  return s;
}

/* ------------------------------------------------------------------ far */

const VIEW_BASE: Record<PlaceSpec["view"], [string, string]> = {
  city: ["#6A7FA8", "#4E6290"],
  hills: ["#7FA872", "#5E8E5A"],
  sea: ["#3F86A8", "#2F6E92"],
  trees: ["#5E8E62", "#45744E"],
  sky: ["#A8B8D0", "#8FA2C0"],
};

export const VIEW_LABEL: Record<PlaceSpec["view"], string> = { city: "City", hills: "Hills", sea: "Sea", trees: "Trees", sky: "Clouds" };

function wave(y: number, amp: number, len: number, ph: number, bottom: number): string {
  let d = `M${X0},${bottom} V${n(y)}`;
  for (let x = X0; x <= X1; x += 40) {
    const v = y - Math.sin((x / len) * Math.PI * 2 + ph) * amp - Math.sin((x / (len * 0.43)) * Math.PI * 2 + ph * 1.7) * amp * 0.35;
    d += ` L${x},${n(v)}`;
  }
  return d + ` V${bottom} Z`;
}

function skyline(base: number, c: string, rnd: () => number, minH: number, maxH: number, lit: { share: number; color: string; day: string } | null): string {
  let s = "";
  let x = X0;
  while (x < X1) {
    const w = 50 + rnd() * 80;
    const h = minH + rnd() * (maxH - minH);
    s += `<rect ${r4(x, base - h, w, h + 400)} fill="${c}"/>`;
    if (rnd() < 0.25) s += `<rect ${r4(x + w * 0.4, base - h - 26, 4, 26)} fill="${c}"/>`;
    else if (rnd() < 0.3) s += `<rect ${r4(x + 8, base - h - 12, w - 16, 12)} fill="${c}"/>`;
    if (lit)
      for (let yy = base - h + 16; yy < base - 14; yy += 22)
        for (let xx = x + 8; xx < x + w - 12; xx += 16) {
          const on = rnd() < lit.share;
          if (on) s += `<rect ${r4(xx, yy, 7, 10)} fill="${E(lit.color)}" opacity=".9"/>`;
          else if (rnd() < 0.35) s += `<rect ${r4(xx, yy, 7, 10)} fill="${lit.day}" opacity=".5"/>`;
        }
    x += w + 2 + rnd() * 10;
  }
  return s;
}

export function farPlane(o: { view: PlaceSpec["view"]; tl: TimeLook; horizon: number; sun: { x: number; y: number }; rnd: () => number }): string {
  const { view, tl, horizon: H, rnd } = o;
  const [b0, b1] = VIEW_BASE[view];
  const back = mix(b0, tl.haze, tl.hazeK[0]);
  const front = mix(b1, tl.haze, tl.hazeK[1]);
  const bottom = Y1;
  let s = "";
  const night = tl.litShare > 0.3;
  if (view === "city") {
    s += `<path d="${wave(H - 120, 50, 1400, 1.2, bottom)}" fill="${mix(back, tl.haze, 0.35)}"/>`;
    s += skyline(H, back, rnd, 60, 230, night ? { share: tl.litShare * 0.6, color: LIT_WINDOW, day: lite(back, 0.2) } : null);
    s += skyline(H + 40, front, rnd, 40, 170, { share: tl.litShare, color: LIT_WINDOW, day: lite(front, 0.25) });
    s += `<rect ${r4(X0, H + 36, BW, bottom - H)} fill="${front}"/>`;
  } else if (view === "hills") {
    s += `<path d="${wave(H - 110, 60, 1300, 0.4, bottom)}" fill="${back}"/>`;
    s += `<path d="${wave(H - 40, 46, 900, 2.1, bottom)}" fill="${mix(back, front, 0.5)}"/>`;
    s += `<path d="${wave(H + 20, 30, 700, 4.2, bottom)}" fill="${front}"/>`;
    for (let i = 0; i < 26; i++) {
      const x = X0 + rnd() * BW;
      const y = H + 8 + rnd() * 30;
      const r = 10 + rnd() * 10;
      s += `<rect ${r4(x - 2, y, 4, r)} fill="${dark(front, 0.3)}"/><circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${dark(front, 0.12)}"/>`;
    }
  } else if (view === "sea") {
    s += `<path d="M${X0},${H} L${X0},${H - 60} Q-200,${H - 130} 160,${H - 70} Q340,${H - 40} 520,${H} Z" fill="${back}"/>`;
    s += `<path d="M1500,${H} Q1700,${H - 90} 1960,${H - 60} Q2300,${H - 100} ${X1},${H - 40} V${H} Z" fill="${mix(back, front, 0.3)}"/>`;
    const sea = mix(b1, tl.sky[tl.sky.length - 1][1], 0.35);
    s += `<rect ${r4(X0, H, BW, bottom - H)} fill="${sea}"/>`;
    for (let i = 0; i < 9; i++) {
      const y = H + 10 + i * i * 6 + i * 12;
      for (let j = 0; j < 7; j++) {
        const x = X0 + rnd() * BW;
        s += `<path d="M${n(x)},${n(y)} h${n(40 + rnd() * 120)}" stroke="${lite(sea, 0.35)}" stroke-width="${n(2 + i * 0.5)}" stroke-linecap="round" opacity=".6"/>`;
      }
    }
    // glitter under the sun or moon
    for (let i = 0; i < 12; i++) {
      const y = H + 8 + i * 16;
      const w = 30 + rnd() * 70;
      s += `<path d="M${n(o.sun.x - w / 2 + (rnd() - 0.5) * 60)},${y} h${n(w)}" stroke="${tl.sunDisc}" stroke-width="4" stroke-linecap="round" opacity="${n(0.75 - i * 0.05)}"/>`;
    }
    s += `<path d="M${X0},${H} H${X1}" stroke="${lite(sea, 0.4)}" stroke-width="3" opacity=".7"/>`;
  } else if (view === "trees") {
    for (const [row, c, y0, rr] of [
      [0, back, H - 50, 46],
      [1, front, H, 58],
    ] as const) {
      let x = X0;
      while (x < X1) {
        const r = rr * (0.75 + rnd() * 0.5);
        const cy = y0 - rnd() * 30;
        s += `<circle cx="${n(x)}" cy="${n(cy)}" r="${n(r)}" fill="${c}"/>`;
        if (row === 1) s += `<path d="M${n(x - r * 0.5)},${n(cy - r * 0.3)} a${n(r * 0.6)},${n(r * 0.6)} 0 0 1 ${n(r * 0.6)},${n(-r * 0.45)}" stroke="${lite(c, 0.25)}" stroke-width="5" fill="none" stroke-linecap="round" opacity=".6"/>`;
        x += r * 1.2;
      }
      s += `<rect ${r4(X0, y0, BW, bottom - y0)} fill="${c}"/>`;
    }
  } else {
    // open sky: a low cloud bank at the horizon
    s += `<path d="${wave(H - 30, 26, 520, 0.8, bottom)}" fill="${mix(tl.cloud[0], tl.haze, 0.3)}" opacity=".9"/>`;
    s += `<path d="${wave(H + 20, 20, 380, 2.4, bottom)}" fill="${mix(tl.cloud[1], tl.haze, 0.3)}"/>`;
  }
  return s;
}

/* ------------------------------------------------------------------ wall */

export function wallPlane(o: {
  uid: string;
  wall: NonNullable<PlaceSpec["wall"]>;
  holes: Rect[];
  floorY: number;
  light: 1 | -1;
  rnd: () => number;
}): string {
  const { uid, wall, holes, floorY: F, light, rnd } = o;
  const c = wall.color;
  const a = wall.accent;
  const cid = `${uid}-wallclip`;
  const gh = `${uid}-wallh`;
  const gv = `${uid}-wallv`;
  const hole = holes.map((h) => `M${n(h.x)},${n(h.y)} h${n(h.w)} v${n(h.h)} h${n(-h.w)} Z`).join(" ");
  const lx = light < 0 ? 0 : 1;
  let s =
    `<defs><clipPath id="${cid}"><path clip-rule="evenodd" d="M${X0},${Y0} H${X1} V${F} H${X0} Z ${hole}"/></clipPath>` +
    `<linearGradient id="${gh}" gradientUnits="userSpaceOnUse" x1="${lx ? 1920 : 0}" y1="0" x2="${lx ? 0 : 1920}" y2="0"><stop offset="0" stop-color="${WARM}" stop-opacity=".18"/><stop offset=".45" stop-color="${WARM}" stop-opacity="0"/><stop offset="1" stop-color="${SHADE}" stop-opacity=".26"/></linearGradient>` +
    `<linearGradient id="${gv}" gradientUnits="userSpaceOnUse" x1="0" y1="-200" x2="0" y2="${F}"><stop offset="0" stop-color="${SHADE}" stop-opacity=".38"/><stop offset=".55" stop-color="${SHADE}" stop-opacity="0"/><stop offset=".92" stop-color="${SHADE}" stop-opacity="0"/><stop offset="1" stop-color="${SHADE}" stop-opacity=".14"/></linearGradient></defs>` +
    `<g clip-path="url(#${cid})"><rect ${r4(X0, Y0, BW, F - Y0)} fill="${c}"/>`;
  const top = wall.wainscot ? F - 178 : F;
  if (wall.pattern === "stripes") {
    for (let x = X0 + 10; x < X1; x += 96) {
      s += `<rect ${r4(x, Y0, 30, top - Y0)} fill="${a}" opacity=".5"/>`;
      s += `<rect ${r4(x + 58, Y0, 4, top - Y0)} fill="${a}" opacity=".35"/>`;
    }
  } else if (wall.pattern === "panels") {
    const pw = 236;
    const y0 = 40;
    const ph = Math.min(top - 90, 560) - y0;
    for (let x = X0 + 30; x < X1; x += pw + 40) {
      s += `<rect ${r4(x, y0, pw, ph)} rx="4" fill="${mix(c, a, 0.18)}"/>`;
      s += `<path d="M${x},${y0 + ph} V${y0} H${x + pw}" stroke="${dark(c, 0.22)}" stroke-width="6" fill="none"/><path d="M${x + pw},${y0} V${y0 + ph} H${x}" stroke="${lite(c, 0.22)}" stroke-width="6" fill="none"/>`;
    }
    s += `<rect ${r4(X0, -40, BW, 24)} fill="${lite(c, 0.12)}"/><path d="M${X0},-16 H${X1}" stroke="${dark(c, 0.25)}" stroke-width="4"/>`;
  } else if (wall.pattern === "brick") {
    const bh = 44;
    let row = 0;
    for (let y = top - bh; y > Y0 - bh; y -= bh, row++) {
      const off = (row % 2) * 64;
      for (let x = X0 - off; x < X1; x += 128) {
        const v = rnd();
        const bc = v < 0.25 ? mix(c, a, 0.35) : v < 0.4 ? dark(c, 0.08) : v > 0.9 ? lite(c, 0.12) : null;
        if (bc) s += `<rect ${r4(x + 3, y + 3, 122, bh - 6)} fill="${bc}"/>`;
      }
      s += `<path d="M${X0},${y} H${X1}" stroke="${dark(c, 0.28)}" stroke-width="4"/>`;
      let d = "";
      for (let x = X0 - off; x < X1; x += 128) d += `M${x},${y} v${bh} `;
      s += `<path d="${d}" stroke="${dark(c, 0.28)}" stroke-width="4"/>`;
      // light top edge on each course
      s += `<path d="M${X0},${y + 5} H${X1}" stroke="${lite(c, 0.25)}" stroke-width="2" opacity=".5"/>`;
    }
  } else if (wall.pattern === "tiles") {
    const t = 78;
    for (let y = top; y > Y0 - t; y -= t) s += `<path d="M${X0},${y} H${X1}" stroke="${dark(c, 0.16)}" stroke-width="3"/>`;
    for (let x = X0; x < X1; x += t) s += `<path d="M${x},${Y0} V${top}" stroke="${dark(c, 0.16)}" stroke-width="3"/>`;
    for (let y = top - t * 3; y > top - t * 4 - 1; y -= t) s += `<rect ${r4(X0, y, BW, t)} fill="${a}" opacity=".55"/>`;
    for (let x = X0; x < X1; x += t) s += `<path d="M${x + 6},${top - 6} V${Y0}" stroke="${lite(c, 0.3)}" stroke-width="2" opacity=".35"/>`;
  } else {
    // plain: a faint cloudy wash so a large field never reads as dead flat
    for (let i = 0; i < 9; i++) {
      const x = X0 + rnd() * BW;
      const y = rnd() * (top - 100);
      s += `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(200 + rnd() * 260)}" ry="${n(120 + rnd() * 160)}" fill="${rnd() < 0.5 ? lite(c, 0.12) : dark(c, 0.08)}" opacity=".35"/>`;
    }
  }
  s += `<rect ${r4(X0, Y0, BW, F - Y0)} fill="url(#${gh})"/><rect ${r4(X0, Y0, BW, F - Y0)} fill="url(#${gv})"/></g>`;
  if (wall.wainscot) {
    const w = wall.wainscot;
    s += `<rect ${r4(X0, F - 164, BW, 164)} fill="${w}"/>`;
    for (let x = X0 + 20; x < X1; x += 168) s += `<rect ${r4(x, F - 134, 132, 100)} rx="5" fill="${dark(w, 0.08)}" stroke="${lite(w, 0.2)}" stroke-width="5"/><path d="M${x + 4},${F - 34} H${x + 132} V${F - 130}" stroke="${dark(w, 0.22)}" stroke-width="3" fill="none" opacity=".7"/>`;
    s += `<rect ${r4(X0, F - 164, BW, 164)} fill="url(#${gh})"/>`;
    s += `<rect ${r4(X0, F - 178, BW, 22)} fill="${lite(w, 0.28)}" ${so()}/><path d="M${X0},${F - 172} H${X1}" stroke="${lite(w, 0.55)}" stroke-width="3" opacity=".6"/>`;
  } else {
    s += `<rect ${r4(X0, F - 30, BW, 30)} fill="${dark(c, 0.3)}" ${so()}/><path d="M${X0},${F - 24} H${X1}" stroke="${lite(dark(c, 0.3), 0.35)}" stroke-width="3" opacity=".6"/>`;
  }
  if (wall.wainscot) s += `<rect ${r4(X0, F - 18, BW, 18)} fill="${dark(wall.wainscot, 0.24)}"/>`;
  // reveal of each window hole: the hole itself is cut, the window piece draws the frame
  return s;
}

/* ------------------------------------------------------------------ ground */

const VP = { x: 960, y: -900 };
const fan = (x: number, y0: number, y1: number): string => {
  const k = (y1 - VP.y) / (y0 - VP.y);
  return `M${n(x)},${y0} L${n(VP.x + (x - VP.x) * k)},${y1}`;
};

export function groundPlane(o: { uid: string; ground: PlaceSpec["ground"]; interior: boolean; floorY: number; rnd: () => number; light: 1 | -1 }): string {
  const { uid, ground, interior, floorY: F, rnd } = o;
  const c = ground.color;
  const pat = ground.pattern;
  const sid = `${uid}-gsh`;
  const dk = dark(c, 0.3);
  let s =
    `<defs><linearGradient id="${sid}" gradientUnits="userSpaceOnUse" x1="0" y1="${F}" x2="0" y2="${F + 140}"><stop offset="0" stop-color="${SHADE}" stop-opacity=".26"/><stop offset="1" stop-color="${SHADE}" stop-opacity="0"/></linearGradient></defs>` +
    `<rect ${r4(X0, F, BW, Y1 - F)} fill="${c}"/>`;
  // rows that widen toward the viewer
  const rows: number[] = [];
  for (let i = 0, y = F, step = 30; y < Y1; i++) {
    rows.push(y);
    y += step;
    step *= 1.32;
  }
  if (pat === "boards") {
    for (let i = 1; i < rows.length; i++) {
      const y0 = rows[i - 1];
      const y1 = rows[i];
      if (i % 2 === 0) s += `<rect ${r4(X0, y0, BW, y1 - y0)} fill="${dark(c, 0.06)}"/>`;
      s += `<path d="M${X0},${y1} H${X1}" stroke="${dk}" stroke-width="${n(2 + i * 0.6)}"/>`;
      const step = 300 + i * 40;
      for (let x = X0 + ((i * 137) % step); x < X1; x += step) s += `<path d="${fan(x, y0, y1)}" stroke="${dk}" stroke-width="2.5" opacity=".75"/>`;
      // a light edge on the top of each board
      s += `<path d="M${X0},${n(y0 + 3 + i * 0.4)} H${X1}" stroke="${lite(c, 0.3)}" stroke-width="${n(1.5 + i * 0.3)}" opacity=".4"/>`;
    }
  } else if (pat === "tiles" || pat === "pavement") {
    const lc = pat === "tiles" ? dark(c, 0.22) : dark(c, 0.2);
    const tileRows = rows.filter((_, i) => i % 2 === 0);
    tileRows.forEach((y, i) => {
      if (i > 0) s += `<path d="M${X0},${y} H${X1}" stroke="${lc}" stroke-width="${n(2.5 + i * 0.6)}" opacity=".8"/>`;
    });
    const step = pat === "tiles" ? 120 : 220;
    for (let x = X0 - 2000; x < X1 + 2000; x += step) s += `<path d="${fan(x, F, Y1)}" stroke="${lc}" stroke-width="3" opacity=".7"/>`;
    if (pat === "tiles")
      tileRows.forEach((y, i) => {
        const y1 = tileRows[i + 1] ?? Y1;
        for (let x = X0 - 2000 + (i % 2) * step; x < X1 + 2000; x += step * 2) {
          const k0 = (y - VP.y) / (F - VP.y);
          const k1 = (y1 - VP.y) / (F - VP.y);
          const a = (xx: number, k: number) => n(VP.x + (xx - VP.x) * k);
          s += `<path d="M${a(x, k0)},${y} L${a(x + step, k0)},${y} L${a(x + step, k1)},${n(y1)} L${a(x, k1)},${n(y1)} Z" fill="${dark(c, 0.07)}"/>`;
        }
      });
  } else if (pat === "carpet") {
    for (let i = 0; i < 260; i++) {
      const y = F + Math.pow(rnd(), 1.4) * (Y1 - F);
      const x = X0 + rnd() * BW;
      const k = 1 + (y - F) / 260;
      s += `<path d="M${n(x)},${n(y)} h${n(6 * k)}" stroke="${rnd() < 0.5 ? dark(c, 0.14) : lite(c, 0.14)}" stroke-width="${n(2 * k)}" stroke-linecap="round" opacity=".7"/>`;
    }
  } else if (pat === "grass") {
    for (let i = 0; i < 280; i++) {
      const y = F + 20 + Math.pow(rnd(), 1.3) * (Y1 - F);
      const x = X0 + rnd() * BW;
      const k = 0.6 + (y - F) / 200;
      const cc = rnd() < 0.6 ? dark(c, 0.2) : lite(c, 0.22);
      s += `<path d="M${n(x - 6 * k)},${n(y)} l${n(4 * k)},${n(-12 * k)} M${n(x)},${n(y)} l0,${n(-16 * k)} M${n(x + 6 * k)},${n(y)} l${n(-3 * k)},${n(-11 * k)}" stroke="${cc}" stroke-width="${n(2 * Math.min(k, 2.4))}" stroke-linecap="round" fill="none"/>`;
      if (rnd() < 0.04) s += `<circle cx="${n(x)}" cy="${n(y - 16 * k)}" r="${n(3.5 * Math.min(k, 2))}" fill="${rnd() < 0.5 ? "#FFF2C8" : "#F2A6B2"}" stroke="${SET_LINE}" stroke-width="1.5"/>`;
    }
  } else if (pat === "sand") {
    for (let i = 0; i < 40; i++) {
      const y = F + 30 + Math.pow(rnd(), 1.3) * (Y1 - F);
      const x = X0 + rnd() * BW;
      const w = 60 + rnd() * 140 * (1 + (y - F) / 300);
      s += `<path d="M${n(x)},${n(y)} q${n(w / 2)},-10 ${n(w)},0" stroke="${rnd() < 0.5 ? dark(c, 0.14) : lite(c, 0.3)}" stroke-width="3" fill="none" stroke-linecap="round" opacity=".8"/>`;
    }
    for (let i = 0; i < 18; i++) {
      const y = F + 60 + rnd() * 600;
      const x = X0 + rnd() * BW;
      s += `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(6 + rnd() * 6)}" ry="${n(4 + rnd() * 3)}" fill="${rnd() < 0.5 ? "#F3E7CF" : dark(c, 0.2)}" stroke="${SET_LINE}" stroke-width="2"/>`;
    }
  } else {
    // plain: a soft sheen band and a few scuffs
    s += `<rect ${r4(X0, F + 60, BW, 120)} fill="${lite(c, 0.12)}" opacity=".5"/>`;
  }
  if (interior) {
    s += `<rect ${r4(X0, F, BW, 140)} fill="url(#${sid})"/>`;
    s += `<path d="M${X0},${F + 2} H${X1}" ${so()}/><path d="M${X0},${F + 7} H${X1}" stroke="${lite(c, 0.35)}" stroke-width="4" opacity=".7"/>`;
  } else if (pat === "grass") {
    // a tufted edge where the lawn meets the middle distance
    let d = `M${X0},${F + 14}`;
    for (let x = X0; x < X1; x += 36) d += ` q9,-16 18,-4 q9,-12 18,4`;
    s += `<path d="${d} V${F + 30} H${X0} Z" fill="${dark(c, 0.12)}" ${so()}/>`;
    s += `<rect ${r4(X0, F + 26, BW, 60)} fill="url(#${sid})"/>`;
  } else if (pat === "sand") {
    s += `<path d="M${X0},${F + 4} H${X1}" stroke="${lite(c, 0.4)}" stroke-width="6" opacity=".8"/><path d="M${X0},${F} H${X1}" ${so()}/>`;
  } else {
    // kerb
    const k = lite(c, 0.28);
    s += `<rect ${r4(X0, F, BW, 26)} fill="${k}" ${so()}/><path d="M${X0},${F + 6} H${X1}" stroke="${lite(k, 0.4)}" stroke-width="3" opacity=".7"/>`;
    for (let x = X0; x < X1; x += 180) s += `<path d="M${x},${F + 2} v22" stroke="${dark(k, 0.2)}" stroke-width="2.5"/>`;
    s += `<rect ${r4(X0, F + 26, BW, 16)} fill="${SHADE}" opacity=".12"/>`;
  }
  return s;
}

/* ------------------------------------------------------------------ light */

export function lightPlane(o: {
  uid: string;
  tl: TimeLook;
  windows: Rect[];
  light: 1 | -1;
  glows: Glow[];
  floorY: number;
  rnd: () => number;
  motes: boolean;
}): string {
  const { uid, tl, windows, light, glows, rnd } = o;
  const [sc, sk, lean0] = tl.shaft;
  const lean = Math.min(lean0, 1.5);
  const dir = -light;
  let defs = "";
  let s = "";
  const fade = `${uid}-shf`;
  defs += `<linearGradient id="${fade}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sc}" stop-opacity="1"/><stop offset="1" stop-color="${sc}" stop-opacity=".25"/></linearGradient>`;
  for (const w of windows) {
    const yb = Y1;
    const dy = yb - w.y;
    const near = w.x + (dir > 0 ? 0 : w.w);
    const far = w.x + (dir > 0 ? w.w : 0);
    const a = near + dir * dy * lean * 0.28;
    const b = far + dir * dy * lean * 0.62;
    s += `<path d="M${n(near)},${n(w.y)} L${n(far)},${n(w.y)} L${n(b)},${yb} L${n(a)},${yb} Z" fill="url(#${fade})" opacity="${n(sk)}"/>`;
    if (o.motes)
      for (let i = 0; i < 9; i++) {
        const t = 0.15 + rnd() * 0.5;
        const y = w.y + dy * t * 0.6;
        const xa = w.x + dir * (y - w.y) * lean * 0.4;
        const x = xa + rnd() * w.w;
        s += `<circle cx="${n(x)}" cy="${n(y)}" r="${n(2.5 + rnd() * 2)}" fill="${sc}" opacity="${n(0.45 + rnd() * 0.35)}"/>`;
      }
  }
  const byColor = new Map<string, string>();
  for (const g of glows) {
    let id = byColor.get(g.color);
    if (!id) {
      id = `${uid}-glow${byColor.size}`;
      byColor.set(g.color, id);
      defs += `<radialGradient id="${id}"><stop offset="0" stop-color="${g.color}" stop-opacity="1"/><stop offset=".4" stop-color="${g.color}" stop-opacity=".35"/><stop offset="1" stop-color="${g.color}" stop-opacity="0"/></radialGradient>`;
    }
    s += `<circle cx="${n(g.x)}" cy="${n(g.y)}" r="${n(g.r)}" fill="url(#${id})" opacity="${n(Math.min(1, g.k))}"/>`;
  }
  return `<defs>${defs}</defs>${s}`;
}

export const washPlane = (color: string): string => `<rect ${FULL} fill="${color}"/>`;

/** Patches of window light on the floor (drawn on the floor plane, under the cast). */
export function floorPatches(o: { tl: TimeLook; windows: Rect[]; light: 1 | -1; floorY: number }): string {
  const [sc, sk, lean0] = o.tl.shaft;
  const lean = Math.min(lean0, 1.5);
  const dir = -o.light;
  const F = o.floorY;
  let s = "";
  for (const w of o.windows) {
    const near = w.x + (dir > 0 ? 0 : w.w);
    const far = w.x + (dir > 0 ? w.w : 0);
    const fy0 = F + 8;
    const fy1 = F + 8 + w.h * 0.6;
    const at = (x0: number, k: number, y: number) => x0 + dir * (y - w.y) * k;
    const a0 = at(near, lean * 0.28, fy0);
    const b0 = at(far, lean * 0.62, fy0);
    const a1 = at(near, lean * 0.28, fy1) + dir * 60 * lean;
    const b1 = at(far, lean * 0.62, fy1) + dir * 120 * lean;
    // split by the window's centre bar
    const m0 = (a0 + b0) / 2;
    const m1 = (a1 + b1) / 2;
    const g = 7;
    const quad = (x0: number, x1: number, x2: number, x3: number) => `M${n(x0)},${fy0} L${n(x1)},${fy0} L${n(x2)},${n(fy1)} L${n(x3)},${n(fy1)} Z`;
    const op = n(Math.min(0.42, sk * 2.4));
    s += `<path d="${quad(a0, m0 - g * dir, m1 - g * 1.6 * dir, a1)} ${quad(m0 + g * dir, b0, b1, m1 + g * 1.6 * dir)}" fill="${sc}" opacity="${op}"/>`;
  }
  return s;
}
