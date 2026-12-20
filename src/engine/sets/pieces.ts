/**
 * The house set pieces. Each draws in local stage px at scale 1:
 * - wall pieces (and pendant) around their centre (the pendant from the top of its shade),
 * - standing pieces from the middle of their base (origin on the floor),
 * - the rug around its centre on the floor.
 * Sizes are judged against a 541 px character (head top near y 383, feet on 924).
 */
import { FLOOR_Y as F, GROUND_Y as G } from "../kit/house";
import { sanitizeSvg } from "../kit/sanitize";
import { dark, lite, mix, n, SET_LINE, SHADE } from "../look/ink";
import type { PieceKind, SetPiece } from "../spec";
import { blobD, bx, cp, floorShadow, leaf, ln, outline, pa, rc, rectD, rod, roundD, wallShadow, type Pen } from "./draw";
import { LAMP, LAMP_CORE, LIT_WINDOW } from "./palette";
import { clamp, E, num, r4 } from "./util";

export type Origin = "centre" | "base";
export interface Drawn {
  svg: string;
  /** Local bounding box [x, y, w, h]. */
  box: [number, number, number, number];
}
type Drawer = (p: Pen, piece: SetPiece) => Drawn;

export interface PieceInfo {
  kind: PieceKind;
  label: string;
  /** One line for the model that designs sets. */
  description: string;
  planes: SetPiece["plane"][];
  /** Default size in stage px at scale 1. */
  width: number;
  height: number;
}

const PAPER = "#F7EEDC";
const BOOKS = ["#D9624F", "#E8B84A", "#F3E7CF", "#33415C", "#5E9C7A", "#8C6BB1", "#C9624F", "#3F7CAC"];

/* ------------------------------------------------------------------ wall */

/** Glass size of a window at scale 1 (the wall gets a hole this size). */
export const WINDOW_GLASS = { w: 340, h: 400 };

const windowPiece: Drawer = (p) => {
  const { w, h } = WINDOW_GLASS;
  const x = -w / 2;
  const y = -h / 2;
  const frame = p.color;
  const curtain = p.accent;
  const gid = p.id("glass");
  let s = `<defs><clipPath id="${gid}"><rect ${r4(x, y, w, h)}/></clipPath></defs>`;
  // glare on the glass (the sky and far planes show through the wall's hole)
  s += `<g clip-path="url(#${gid})" opacity="${p.night ? 0.07 : 0.2}" fill="#FFFFFF"><path d="M${n(x + w * 0.1)},${n(y + h)} L${n(x + w * 0.55)},${n(y)} h${n(w * 0.16)} L${n(x + w * 0.26)},${n(y + h)} Z M${n(x + w * 0.42)},${n(y + h)} L${n(x + w * 0.87)},${n(y)} h${n(w * 0.06)} L${n(x + w * 0.48)},${n(y + h)} Z"/></g>`;
  // inner reveal: a shadowed jamb on the side away from the light
  const jx = p.light < 0 ? x + w - 16 : x;
  s += `<rect ${r4(jx, y, 16, h)} fill="${SHADE}" opacity=".18"/><rect ${r4(x, y, w, 12)} fill="${SHADE}" opacity=".16"/>`;
  s += `<rect ${r4(x - 9, y - 9, w + 18, h + 18)} rx="6" fill="none" stroke="${SET_LINE}" stroke-width="${n(18 + p.lw * 2)}"/><rect ${r4(x - 9, y - 9, w + 18, h + 18)} rx="6" fill="none" stroke="${frame}" stroke-width="18"/>`;
  s += ln(`M0,${y} V${y + h} M${x},${n(y + h * 0.42)} H${x + w}`, SET_LINE, 8 + p.lw * 2) + ln(`M0,${y - 2} V${y + h + 2} M${x - 2},${n(y + h * 0.42)} H${x + w + 2}`, frame, 8);
  s += ln(`M${x - 4},${y + 4} V${y + h} M${x + 4},${y - 4} H${x + w}`, dark(frame, 0.3), 4, 0.55);
  s += bx(p, x - 34, y + h + 16, w + 68, 22, frame, 5) + rc(p, x - 26, y + h + 38, w + 52, 10, dark(frame, 0.3));
  for (const sd of [-1, 1]) {
    const e = sd < 0 ? x - 46 : x + w + 46;
    const i = sd < 0 ? x + w * 0.2 : x + w * 0.8;
    const t = y - 40;
    const b = y + h + 70;
    const m = y + h * 0.56;
    const lit = sd === p.light;
    const cc = lit ? curtain : dark(curtain, 0.1);
    s += pa(p, `M${n(e)},${n(t)} L${n(i)},${n(t)} C${n(i - sd * 10)},${n(t + (m - t) * 0.5)} ${n(e + sd * 62)},${n(m - 40)} ${n(e + sd * 34)},${n(m)} C${n(e + sd * 60)},${n(m + 50)} ${n(e + sd * 66)},${n(b - 40)} ${n(e + sd * 78)},${n(b)} L${n(e)},${n(b)} Z`, cc);
    s += ln(`M${n(e + sd * 26)},${n(t + 10)} C${n(e + sd * 20)},${n(t + 120)} ${n(e + sd * 34)},${n(m - 60)} ${n(e + sd * 22)},${n(m - 6)} M${n(e + sd * 56)},${n(t + 10)} C${n(e + sd * 56)},${n(t + 90)} ${n(e + sd * 52)},${n(m - 70)} ${n(e + sd * 34)},${n(m - 8)} M${n(e + sd * 22)},${n(m + 16)} L${n(e + sd * 30)},${n(b - 6)} M${n(e + sd * 44)},${n(m + 22)} L${n(e + sd * 56)},${n(b - 6)}`, dark(curtain, 0.28), 4, 0.8);
    s += ln(`M${n(e + sd * 8)},${n(t + 8)} V${n(b - 8)}`, lite(curtain, 0.3), 5, lit ? 0.7 : 0.35);
    s += `<rect ${r4(Math.min(e, e + sd * 44), m - 9, 44, 18)} rx="9" fill="${lite(curtain, 0.45)}" ${p.so}/>`;
  }
  const rodC = "#6B3F2E";
  s += `<rect ${r4(x - 86, y - 58, w + 172, 18)} rx="9" fill="${rodC}" ${p.so}/><circle cx="${x - 86}" cy="${y - 49}" r="13" fill="${rodC}" ${p.so}/><circle cx="${x + w + 86}" cy="${y - 49}" r="13" fill="${rodC}" ${p.so}/>`;
  s += ln(`M${x - 76},${y - 53} H${x + w + 76}`, lite(rodC, 0.4), 3, 0.7);
  return { svg: s, box: [x - 100, y - 64, w + 200, h + 140] };
};

const door: Drawer = (p) => {
  // origin at the middle of the threshold
  const W = 250;
  const H = 590;
  const c = p.color;
  const trim = p.accent;
  let s = wallShadow(p, rectD(-W / 2 - 24, -H - 24, W + 48, H + 24), 0.2);
  s += bx(p, -W / 2 - 24, -H - 24, W + 48, H + 24, trim, 3, 0.16);
  s += bx(p, -W / 2, -H, W, H, c, 2, 0.18);
  const pw = (W - 66) / 2;
  for (const [yy, hh] of [
    [-H + 36, 230],
    [-H + 300, 250],
  ] as const) {
    for (const xx of [-W / 2 + 22, 11]) {
      s += `<rect ${r4(xx, yy, pw, hh)} rx="4" fill="${dark(c, 0.08)}" stroke="${lite(c, 0.25)}" stroke-width="5"/>`;
      s += `<rect ${r4(xx, yy, pw, hh)} rx="4" fill="none" stroke="${SET_LINE}" stroke-width="${n(p.lw * 0.6)}" opacity=".6"/>`;
      s += `<rect ${r4(p.light < 0 ? xx + pw - 12 : xx, yy + 4, 12, hh - 8)} fill="${dark(c, 0.18)}" opacity=".7"/>`;
    }
  }
  const kx = p.light < 0 ? W / 2 - 34 : -W / 2 + 34;
  s += `<rect ${r4(kx - 8, -320, 16, 54)} rx="6" fill="${dark("#D9A441", 0.1)}" ${p.so}/><circle cx="${kx}" cy="-300" r="12" fill="#E8B84A" ${p.so}/><circle cx="${n(kx - 3)}" cy="-304" r="4" fill="${lite("#E8B84A", 0.6)}"/>`;
  const hx = p.light < 0 ? -W / 2 + 2 : W / 2 - 10;
  s += rc(p, hx, -H + 60, 8, 34, "#B88A3E") + rc(p, hx, -110, 8, 34, "#B88A3E");
  return { svg: s, box: [-W / 2 - 24, -H - 24, W + 48, H + 24] };
};

const frame: Drawer = (p) => {
  const w = 172;
  const h = 140;
  const x = -w / 2;
  const y = -h / 2;
  const id = p.id("art");
  const art = [mix(PAPER, p.accent, 0.12), p.accent, "#5E9C9A", "#3E6F7A"];
  let s = wallShadow(p, rectD(x, y, w, h));
  s += bx(p, x, y, w, h, p.color, 2, 0.24);
  s += `<defs><clipPath id="${id}"><rect ${r4(x + 16, y + 16, w - 32, h - 32)}/></clipPath></defs><rect ${r4(x + 16, y + 16, w - 32, h - 32)} fill="${art[0]}" stroke="${SET_LINE}" stroke-width="2.5"/>`;
  s += `<g clip-path="url(#${id})"><circle cx="${n(x + w * 0.66)}" cy="${n(y + h * 0.42)}" r="${n(h * 0.14)}" fill="${art[1]}"/><path d="M${x},${n(y + h * 0.78)} Q${n(x + w * 0.3)},${n(y + h * 0.4)} ${n(x + w * 0.56)},${n(y + h * 0.72)} T${x + w},${n(y + h * 0.6)} V${y + h} H${x} Z" fill="${art[2]}"/><path d="M${x},${n(y + h * 0.86)} Q${n(x + w * 0.4)},${n(y + h * 0.62)} ${x + w},${n(y + h * 0.84)} V${y + h} H${x} Z" fill="${art[3]}"/></g>`;
  return { svg: s, box: [x, y, w, h] };
};

const clock: Drawer = (p) => {
  const r = 52;
  let s = `<circle cx="${n(-p.light * 6)}" cy="10" r="${r}" fill="${SHADE}" opacity=".22"/>`;
  s += `<circle cx="0" cy="0" r="${r}" fill="${p.color}" ${p.so}/><circle cx="0" cy="0" r="${r - 11}" fill="${p.accent}" stroke="${SET_LINE}" stroke-width="2.5"/>`;
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    const r1 = r - 17;
    const r2 = r - (i % 3 ? 22 : 26);
    s += ln(`M${n(Math.sin(a) * r1)},${n(-Math.cos(a) * r1)} L${n(Math.sin(a) * r2)},${n(-Math.cos(a) * r2)}`, SET_LINE, i % 3 ? 2 : 3.5);
  }
  s += ln(`M0,0 L${n(-r * 0.3)},${n(-r * 0.28)} M0,0 L${n(r * 0.12)},${n(-r * 0.52)}`, SET_LINE, 4.5);
  s += `<circle cx="0" cy="0" r="4.5" fill="#D9624F" stroke="${SET_LINE}" stroke-width="2"/>`;
  s += ln(`M${n(-r * 0.62)},${n(-r * 0.62)} A${n(r * 0.88)},${n(r * 0.88)} 0 0 1 ${n(r * 0.2)},${n(-r * 0.86)}`, lite(p.color, 0.4), 4, 0.7);
  return { svg: s, box: [-r, -r, 2 * r, 2 * r] };
};

function books(p: Pen, x0: number, y: number, x1: number, seed: number, tall = 1): string {
  let s = "";
  let x = x0;
  let i = seed;
  while (x < x1 - 18) {
    const bw = 18 + ((i * 7) % 3) * 6;
    if (x + bw > x1) break;
    const bh = (64 + ((i * 5) % 4) * 11) * tall;
    const c = i % 4 === 1 ? p.accent : BOOKS[(i * 3) % BOOKS.length];
    const lean = i % 7 === 5 ? -10 : 0;
    s += `<g${lean ? ` transform="rotate(${lean} ${n(x + bw)} ${n(y)})"` : ""}><rect ${r4(x, y - bh, bw, bh)} rx="2" fill="${c}" ${p.so}/><rect ${r4(x + 4, y - bh + 12, bw - 8, 6)} fill="${dark(c, 0.3)}" opacity=".8"/><rect ${r4(x + 2.5, y - bh + 3, 4, bh - 6)} fill="${lite(c, 0.4)}" opacity=".55"/></g>`;
    x += bw + (i % 5 === 4 ? 16 : 3);
    i++;
  }
  return s;
}

function pottedSprig(p: Pen, x: number, y: number, k: number, pot = "#C96F4A"): string {
  return (
    `<g transform="translate(${n(x)},${n(y)}) scale(${k})">` +
    leaf(p, -40, 70, 18, dark("#4E8F68", 0.1)) +
    leaf(p, 36, 64, 17, "#4E8F68") +
    leaf(p, -4, 84, 20, lite("#4E8F68", 0.1)) +
    pa(p, "M-24,-2 h48 l-7,44 h-34 Z", pot) +
    ln("M-16,4 l5,32", lite(pot, 0.4), 4, 0.7) +
    `</g>`
  );
}

const shelf: Drawer = (p) => {
  // origin on the top of the board
  const w = 340;
  const x = -w / 2;
  const wood = p.color;
  let s = `<rect ${r4(x - p.light * 8, 16, w, 12)} fill="${SHADE}" opacity=".2"/>`;
  s += books(p, x + 22, 0, x + w - 110, 0);
  s += pottedSprig(p, x + w - 58, -44, 1);
  s += bx(p, x, 0, w, 16, wood, 3);
  const br = `M${x + 36},16 v26 l26,-26 M${x + w - 36},16 v26 l-26,-26`;
  s += rod(p, br, dark(wood, 0.2), 3);
  return { svg: s, box: [x, -120, w, 160] };
};

const whiteboard: Drawer = (p) => {
  const w = 520;
  const h = 310;
  const x = -w / 2;
  const y = -h / 2;
  const board = mix("#F4F6F2", p.color, 0.15);
  let s = wallShadow(p, rectD(x, y, w, h));
  s += bx(p, x, y, w, h, "#9AA3B2", 6, 0.25);
  s += `<rect ${r4(x + 14, y + 14, w - 28, h - 28)} rx="2" fill="${board}" stroke="${SET_LINE}" stroke-width="2.5"/>`;
  s += `<path d="M${x + 30},${y + h - 30} L${x + 200},${y + 30} h40 L${x + 70},${y + h - 30} Z" fill="#FFFFFF" opacity=".45"/>`;
  // a hand-drawn chart and notes
  const a = p.accent;
  s += ln(`M${x + 50},${y + 60} V${y + 230} H${x + 250}`, "#3A4460", 4);
  [70, 110, 90, 140].forEach((bh, i) => {
    s += `<rect ${r4(x + 70 + i * 44, y + 228 - bh, 28, bh)} fill="${i === 3 ? a : mix(a, "#FFFFFF", 0.45)}" stroke="#3A4460" stroke-width="2.5"/>`;
  });
  s += ln(`M${x + 66},${y + 190} Q${x + 140},${y + 150} ${x + 180},${y + 160} T${x + 246},${y + 80}`, "#D9624F", 4);
  s += ln(`M${x + 300},${y + 64} h150 M${x + 300},${y + 98} h120 M${x + 300},${y + 132} h140`, "#3A4460", 4, 0.75);
  const notes = ["#FFE07A", "#F6A6B2", "#9FD8C2"];
  notes.forEach((c, i) => {
    const nx = x + 300 + i * 62;
    s += `<g transform="rotate(${[-4, 3, -2][i]} ${nx + 26} ${y + 196})"><rect ${r4(nx, y + 170, 52, 52)} fill="${c}" ${outline(2.5)}/>${ln(`M${nx + 10},${y + 186} h30 M${nx + 10},${y + 200} h22`, dark(c, 0.4), 3, 0.7)}</g>`;
  });
  // tray with markers
  s += rc(p, x + 60, y + h - 6, w - 120, 14, "#8A93A6", 4);
  s += rc(p, x + 120, y + h - 18, 46, 12, "#D9624F", 5) + rc(p, x + 176, y + h - 18, 46, 12, "#3F7CAC", 5);
  return { svg: s, box: [x, y, w, h + 10] };
};

const screen: Drawer = (p) => {
  const w = 440;
  const h = 256;
  const x = -w / 2;
  const y = -h / 2;
  const bezel = p.color;
  const a = p.accent;
  const id = p.id("scr");
  let s = wallShadow(p, roundD(x, y, w, h, 12));
  s += rc(p, -40, y + h - 4, 80, 26, dark(bezel, 0.1));
  s += bx(p, x, y, w, h, bezel, 12, 0.3);
  const gx = x + 16;
  const gy = y + 16;
  const gw = w - 32;
  const gh = h - 40;
  const base = E(mix(a, "#1C2240", 0.55));
  s += `<defs><clipPath id="${id}"><rect ${r4(gx, gy, gw, gh)}/></clipPath></defs><rect ${r4(gx, gy, gw, gh)} fill="${base}" stroke="${SET_LINE}" stroke-width="2.5"/>`;
  s += `<g clip-path="url(#${id})">`;
  s += `<circle cx="${gx + gw * 0.74}" cy="${gy + gh * 0.4}" r="${gh * 0.26}" fill="${E(lite(a, 0.3))}"/>`;
  s += `<path d="M${gx},${gy + gh} L${gx + gw * 0.3},${gy + gh * 0.55} L${gx + gw * 0.52},${gy + gh * 0.8} L${gx + gw * 0.72},${gy + gh * 0.6} L${gx + gw},${gy + gh * 0.9} V${gy + gh} Z" fill="${E(mix(a, "#FFFFFF", 0.55))}"/>`;
  s += `<rect ${r4(gx + 24, gy + 24, 120, 14)} rx="7" fill="${E("#FFF6E2")}" opacity=".9"/><rect ${r4(gx + 24, gy + 48, 80, 10)} rx="5" fill="${E("#FFF6E2")}" opacity=".6"/>`;
  s += `<path d="M${gx},${gy + gh} L${gx + gw * 0.45},${gy} h40 L${gx + 60},${gy + gh} Z" fill="#FFFFFF" opacity=".12"/></g>`;
  s += `<circle cx="${x + w - 26}" cy="${y + h - 12}" r="3.5" fill="${E("#7CF0A8")}"/>`;
  if (p.lamp > 0.3) p.glow(0, 0, 260, mix(a, "#FFFFFF", 0.5), 0.35 * p.lamp);
  return { svg: s, box: [x, y, w, h + 22] };
};

const poster: Drawer = (p) => {
  const w = 220;
  const h = 300;
  const x = -w / 2;
  const y = -h / 2;
  const paper = p.color;
  const a = p.accent;
  const id = p.id("pst");
  let s = `<g transform="rotate(-1.5)">` + wallShadow(p, rectD(x, y, w, h), 0.18);
  s += `<rect ${r4(x, y, w, h)} fill="${paper}" ${p.so}/>`;
  s += `<defs><clipPath id="${id}"><rect ${r4(x + 14, y + 14, w - 28, h - 80)}/></clipPath></defs><rect ${r4(x + 14, y + 14, w - 28, h - 80)} fill="${dark(paper, 0.06)}"/>`;
  s += `<g clip-path="url(#${id})"><circle cx="${x + w * 0.5}" cy="${y + h * 0.36}" r="${w * 0.34}" fill="${a}"/><circle cx="${x + w * 0.5}" cy="${y + h * 0.36}" r="${w * 0.18}" fill="${lite(a, 0.45)}"/><path d="M${x},${y + h * 0.62} L${x + w * 0.4},${y + h * 0.4} L${x + w},${y + h * 0.66} V${y + h} H${x} Z" fill="${dark(a, 0.35)}"/></g>`;
  s += `<rect ${r4(x + 14, y + 14, w - 28, h - 80)} fill="none" stroke="${SET_LINE}" stroke-width="2.5"/>`;
  s += `<rect ${r4(x + 24, y + h - 54, w - 48, 14)} rx="3" fill="${dark(a, 0.4)}"/><rect ${r4(x + 24, y + h - 32, w * 0.4, 9)} rx="3" fill="${dark(paper, 0.3)}"/>`;
  for (const [tx, ty, rot] of [
    [x - 8, y - 6, -30],
    [x + w - 30, y - 6, 30],
  ] as const)
    s += `<rect ${r4(tx, ty, 38, 16)} fill="#F3E2B0" opacity=".85" transform="rotate(${rot} ${tx + 19} ${ty + 8})"/>`;
  s += `</g>`;
  return { svg: s, box: [x - 10, y - 10, w + 20, h + 20] };
};

/** Pendant: origin at the top of the shade; the cord runs up past the top of the frame. */
const pendant: Drawer = (p, piece) => {
  const shade = p.color;
  const top = -(num(piece.y, 110) + 760) / Math.max(0.6, num(piece.scale, 1));
  let s = ln(`M0,${n(top)} V-6`, SET_LINE, 5);
  s += rc(p, -9, -6, 18, 20, "#4A3440", 4);
  const d = "M-22,14 H22 L78,82 H-78 Z";
  s += `<path d="${d}" fill="${shade}"/>`;
  s += `<path d="${p.light < 0 ? "M14,16 H22 L78,82 H44 Z" : "M-14,16 H-22 L-78,82 H-44 Z"}" fill="${dark(shade, 0.22)}"/>`;
  s += ln(p.light < 0 ? "M-16,20 L-60,76" : "M16,20 L60,76", lite(shade, 0.5), 6, 0.7);
  s += `<path d="${d}" fill="none" ${p.so}/>`;
  const on = p.lamp;
  s += `<ellipse cx="0" cy="86" rx="34" ry="12" fill="${on > 0.2 ? E(LAMP_CORE) : "#F4ECD8"}" ${p.so}/>`;
  if (on > 0) {
    p.glow(0, 120, 320, LAMP, 0.75 * on);
    p.glow(0, 96, 90, LAMP_CORE, 0.6 * on);
  }
  return { svg: s, box: [-80, -10, 160, 110] };
};

const sconce: Drawer = (p) => {
  const c = p.color;
  let s = wallShadow(p, "M-16,-40 h32 v80 h-32 Z", 0.2);
  s += bx(p, -16, -40, 32, 80, dark(c, 0.15), 8);
  s += rod(p, "M0,10 Q0,-6 0,-14", c, 6);
  s += pa(p, "M-34,-64 H34 L22,-14 H-22 Z", p.accent);
  s += `<path d="${p.light < 0 ? "M18,-62 H34 L22,-14 H12 Z" : "M-18,-62 H-34 L-22,-14 H-12 Z"}" fill="${dark(p.accent, 0.2)}"/><path d="M-34,-64 H34 L22,-14 H-22 Z" fill="none" ${p.so}/>`;
  s += `<ellipse cx="0" cy="-64" rx="34" ry="7" fill="${p.lamp > 0.2 ? E(LAMP_CORE) : lite(p.accent, 0.4)}" ${p.so}/>`;
  if (p.lamp > 0) {
    p.glow(0, -90, 220, LAMP, 0.6 * p.lamp);
    p.glow(0, -20, 120, LAMP, 0.4 * p.lamp);
  }
  return { svg: s, box: [-36, -72, 72, 114] };
};

/* ------------------------------------------------------------------ floor */

const bookcase: Drawer = (p) => {
  const w = 360;
  const h = 540;
  const x = -w / 2;
  const wood = p.color;
  let s = floorShadow(w);
  s += bx(p, x, -h, w, h, wood, 4, 0.2);
  s += `<rect ${r4(x + 18, -h + 22, w - 36, h - 60)} fill="${dark(wood, 0.42)}" stroke="${SET_LINE}" stroke-width="2.5"/>`;
  const rows = 4;
  const rh = (h - 60) / rows;
  for (let i = 0; i < rows; i++) {
    const by = -h + 22 + rh * (i + 1);
    if (i === 1) {
      s += books(p, x + 26, by - 8, x + w - 120, i * 3 + 1, 1.05);
      s += pottedSprig(p, x + w - 70, by - 52, 0.9, p.accent);
    } else if (i === 3) {
      s += books(p, x + 26, by - 8, x + 170, i * 3 + 1, 1.05);
      s += bx(p, x + 196, by - 8 - 72, 120, 72, mix("#C9A27A", p.accent, 0.15), 3);
      s += ln(`M${x + 256},${by - 80} v20`, SET_LINE, 2.5);
    } else s += books(p, x + 26, by - 8, x + w - 26, i * 3 + 1, 1.05);
    s += bx(p, x + 12, by - 8, w - 24, 16, lite(wood, 0.08), 2);
  }
  s += rc(p, x + 6, -38, w - 12, 38, dark(wood, 0.1), 2);
  // shadow inside the case on the side away from the light
  s += `<rect ${r4(p.light < 0 ? x + w - 34 : x + 18, -h + 22, 16, h - 60)} fill="${SHADE}" opacity=".22"/>`;
  return { svg: s, box: [x, -h, w, h] };
};

function mug(p: Pen, x: number, y: number, c: string): string {
  return rc(p, x - 14, y - 30, 28, 30, c, 4) + `<path d="M${x + 14},${y - 22} q14,0 14,9 q0,9 -14,9" fill="none" ${p.so}/>`;
}

function deskLamp(p: Pen, x: number, y: number, c: string): string {
  const sd = p.light < 0 ? 1 : -1; // the head leans toward the middle of the desk
  let s = pa(p, `M${x - 34},${y} Q${x - 34},${y - 14} ${x},${y - 14} Q${x + 34},${y - 14} ${x + 34},${y} Z`, c);
  s += rod(p, `M${x},${y - 12} L${x - sd * 34},${y - 120} L${x + sd * 26},${y - 176}`, c, 7);
  s += `<circle cx="${x - sd * 34}" cy="${y - 120}" r="7" fill="${lite(c, 0.3)}" ${p.so}/>`;
  // conical shade opening down and toward the desk
  const hx = x + sd * 26;
  const hy = y - 176;
  s += `<g transform="translate(${hx},${hy}) rotate(${sd * 28})"><path d="M-12,-10 H12 L40,48 H-40 Z" fill="${c}" ${p.so}/><path d="${sd > 0 ? "M4,-10 H12 L40,48 H22 Z" : "M-4,-10 H-12 L-40,48 H-22 Z"}" fill="${dark(c, 0.25)}"/>`;
  s += `<ellipse cx="0" cy="48" rx="40" ry="8" fill="${p.lamp > 0.2 ? E(LAMP_CORE) : lite(c, 0.4)}" ${p.so}/></g>`;
  if (p.lamp > 0.2) p.glow(hx + sd * 40, hy + 80, 190, LAMP, 0.7 * p.lamp);
  return s;
}

const desk: Drawer = (p) => {
  // origin on the floor; the top sits 176 px above it (near y 640 against the wall)
  const w = 440;
  const top = -176;
  const x = -w / 2;
  const wood = p.color;
  let s = floorShadow(w);
  const legC = dark(wood, 0.24);
  s += bx(p, x + 22, top + 20, 22, -top - 20, legC, 0, 0.12) + bx(p, x + w - 44, top + 20, 22, -top - 20, legC, 0, 0.12);
  const dx = p.light < 0 ? x + w - 196 : x + 46;
  s += bx(p, dx, top + 20, 150, 78, dark(wood, 0.08), 0) + `<rect ${r4(dx + 58, top + 52, 34, 9)} rx="4.5" fill="${lite(wood, 0.4)}" stroke="${SET_LINE}" stroke-width="2.5"/>`;
  s += bx(p, x, top, w, 24, wood, 5);
  // monitor on a stand, mug, lamp
  const mx = p.light < 0 ? x + 150 : x + w - 150;
  s += rc(p, mx - 40, top - 10, 80, 10, "#3A3247", 3) + rc(p, mx - 9, top - 60, 18, 52, "#3A3247");
  s += bx(p, mx - 110, top - 200, 220, 140, "#3A3247", 8, 0.3);
  s += `<rect ${r4(mx - 98, top - 188, 196, 116)} rx="3" fill="${E(mix(p.accent, "#20263F", 0.5))}" stroke="${SET_LINE}" stroke-width="2.5"/>`;
  s += `<rect ${r4(mx - 84, top - 174, 80, 10)} rx="5" fill="${E(lite(p.accent, 0.5))}"/><rect ${r4(mx - 84, top - 156, 120, 8)} rx="4" fill="${E(mix(p.accent, "#FFFFFF", 0.3))}" opacity=".7"/><rect ${r4(mx - 84, top - 140, 100, 8)} rx="4" fill="${E(mix(p.accent, "#FFFFFF", 0.3))}" opacity=".7"/><rect ${r4(mx + 20, top - 124, 64, 40)} rx="4" fill="${E(lite(p.accent, 0.2))}"/>`;
  const ox = p.light < 0 ? x + w - 60 : x + 60;
  s += deskLamp(p, ox, top, "#33415C");
  s += mug(p, p.light < 0 ? x + w - 150 : x + 150, top, "#E8B84A");
  return { svg: s, box: [x, top - 200, w, -top + 200] };
};

const table: Drawer = (p) => {
  const w = 250;
  const top = -186;
  const c = p.color;
  let s = floorShadow(w * 0.8);
  s += pa(p, "M-46,0 Q0,-22 46,0 Z", dark(c, 0.2));
  s += bx(p, -10, top + 14, 20, -top - 22, dark(c, 0.15), 0, 0.15);
  s += `<ellipse cx="0" cy="${top + 14}" rx="${w / 2}" ry="14" fill="${dark(c, 0.22)}" ${p.so}/>`;
  s += `<ellipse cx="0" cy="${top + 6}" rx="${w / 2}" ry="16" fill="${c}" ${p.so}/>`;
  s += ln(`M${-w / 2 + 20},${top + 2} Q0,${top - 8} ${w / 2 - 20},${top + 2}`, lite(c, 0.45), 4, 0.7);
  // two cups and a bud vase
  s += mug(p, -60, top + 4, PAPER) + mug(p, 50, top + 6, p.accent);
  s += pa(p, `M-8,${top} q-6,-20 0,-40 h16 q6,20 0,40 Z`, "#5E9C9A");
  s += `<g transform="translate(0,${top - 40})">${leaf(p, -20, 46, 12, "#4E8F68")}${leaf(p, 24, 40, 11, lite("#4E8F68", 0.1))}<circle cx="0" cy="-48" r="9" fill="${p.accent}" ${p.so}/></g>`;
  return { svg: s, box: [-w / 2, top - 100, w, -top + 100] };
};

const chair: Drawer = (p) => {
  // a wooden cafe chair with an upholstered seat, seen from the front
  const wood = p.color;
  const seatC = p.accent;
  const seat = -150;
  let s = floorShadow(150);
  const back = dark(wood, 0.22);
  // back legs (further away, darker, shorter)
  s += bx(p, -48, seat, 12, -seat - 16, back, 0) + bx(p, 36, seat, 12, -seat - 16, back, 0);
  // uprights and rails of the back
  s += bx(p, -60, -340, 16, 200, wood, 6, 0.16) + bx(p, 44, -340, 16, 200, wood, 6, 0.16);
  s += bx(p, -60, -346, 120, 34, wood, 10, 0.18);
  s += bx(p, -48, -290, 96, 16, dark(wood, 0.08), 4) + bx(p, -48, -250, 96, 16, dark(wood, 0.08), 4);
  // front legs
  s += bx(p, -64, seat + 10, 16, -seat - 10, wood, 0, 0.14) + bx(p, 48, seat + 10, 16, -seat - 10, wood, 0, 0.14);
  s += rc(p, -50, -60, 100, 10, back);
  // seat: wooden frame with a cushion on top
  s += bx(p, -74, seat - 4, 148, 22, wood, 6);
  s += bx(p, -70, seat - 26, 140, 26, seatC, 12, 0.2);
  return { svg: s, box: [-74, -346, 148, 346] };
};

const sofa: Drawer = (p) => {
  const w = 560;
  const x = -w / 2;
  const c = p.color;
  let s = floorShadow(w);
  s += rc(p, x + 40, -26, 18, 26, "#4A3440") + rc(p, x + w - 58, -26, 18, 26, "#4A3440");
  s += bx(p, x + 30, -250, w - 60, 150, dark(c, 0.06), 30, 0.2);
  s += ln(`M0,-236 V-110`, dark(c, 0.3), 4, 0.7);
  s += bx(p, x + 40, -128, w - 80, 70, lite(c, 0.06), 18, 0.18);
  s += ln(`M0,-124 V-64`, dark(c, 0.3), 4, 0.7);
  s += bx(p, x + 20, -76, w - 40, 54, dark(c, 0.12), 10, 0.2);
  s += bx(p, x, -180, 70, 160, c, 28, 0.2) + bx(p, x + w - 70, -180, 70, 160, c, 28, 0.2);
  // a cushion and a throw
  const cx = p.light < 0 ? x + 80 : x + w - 190;
  s += `<g transform="rotate(${p.light < 0 ? -8 : 8} ${cx + 55} -150)">${bx(p, cx, -200, 110, 92, p.accent, 22, 0.2)}${ln(`M${cx + 20},-154 h70`, dark(p.accent, 0.3), 3, 0.6)}</g>`;
  return { svg: s, box: [x, -250, w, 250] };
};

const counter: Drawer = (p) => {
  const w = 640;
  const h = 236;
  const x = -w / 2;
  const c = p.color;
  const top = p.accent;
  let s = floorShadow(w);
  s += bx(p, x + 10, -h + 24, w - 20, h - 24, c, 2, 0.16);
  for (let i = 0; i < 4; i++) {
    const px = x + 34 + i * ((w - 68) / 4);
    s += `<rect ${r4(px, -h + 56, (w - 68) / 4 - 16, h - 90)} rx="3" fill="${dark(c, 0.06)}" stroke="${lite(c, 0.25)}" stroke-width="4"/><rect ${r4(px, -h + 56, (w - 68) / 4 - 16, h - 90)} rx="3" fill="none" stroke="${SET_LINE}" stroke-width="2" opacity=".5"/>`;
  }
  s += rc(p, x + 16, -20, w - 32, 20, dark(c, 0.3));
  s += bx(p, x - 10, -h, w + 20, 28, top, 4, 0.2);
  // an espresso machine, jars, cups, a till
  const m = p.light < 0 ? x + 120 : x + w - 120;
  s += bx(p, m - 80, -h - 170, 160, 170, "#C9CDD6", 10, 0.22);
  s += rc(p, m - 64, -h - 150, 128, 46, "#3A3247", 6) + `<circle cx="${m - 30}" cy="${-h - 127}" r="11" fill="#E8B84A" ${outline(2.5)}/><circle cx="${m + 12}" cy="${-h - 127}" r="11" fill="#D9624F" ${outline(2.5)}/>`;
  s += rc(p, m - 40, -h - 96, 16, 30, "#3A3247") + rc(p, m + 24, -h - 96, 16, 30, "#3A3247");
  s += mug(p, m - 28, -h, PAPER) + mug(p, m + 34, -h, PAPER);
  const jx = p.light < 0 ? x + 280 : x + w - 330;
  for (let i = 0; i < 3; i++) {
    const jy = -h;
    const jc = ["#E8B84A", "#8A5638", "#D9624F"][i];
    s += `<rect ${r4(jx + i * 54, jy - 76, 42, 76)} rx="10" fill="${lite("#DDEFF0", 0.3)}" ${p.so}/><rect ${r4(jx + i * 54 + 4, jy - 46, 34, 42)} rx="7" fill="${jc}"/><rect ${r4(jx + i * 54 + 2, jy - 88, 38, 14)} rx="4" fill="#3A3247" ${p.so}/>`;
  }
  const tx = p.light < 0 ? x + w - 110 : x + 110;
  s += bx(p, tx - 56, -h - 70, 112, 70, "#3A3247", 6, 0.3) + `<rect ${r4(tx - 40, -h - 112, 80, 48)} rx="4" fill="${E("#9FD8C2")}" ${p.so}/>`;
  return { svg: s, box: [x - 10, -h - 170, w + 20, h + 170] };
};

const plant: Drawer = (p) => {
  const g = p.color;
  const pot = p.accent;
  let s = floorShadow(140);
  s += `<g transform="translate(0,-104)">`;
  s += leaf(p, -62, 220, 56, dark(g, 0.16)) + leaf(p, 40, 210, 52, dark(g, 0.1)) + leaf(p, -26, 290, 66, g) + leaf(p, 8, 250, 60, lite(g, 0.12)) + leaf(p, -88, 170, 46, g) + leaf(p, 72, 160, 44, lite(g, 0.06));
  s += `</g>`;
  s += pa(p, "M-66,-110 H66 L52,0 H-52 Z", pot);
  s += `<path d="${p.light < 0 ? "M40,-108 H66 L52,0 H30 Z" : "M-40,-108 H-66 L-52,0 H-30 Z"}" fill="${dark(pot, 0.22)}"/>`;
  s += ln(p.light < 0 ? "M-48,-96 L-40,-14" : "M48,-96 L40,-14", lite(pot, 0.45), 6, 0.7);
  s += `<path d="M-66,-110 H66 L52,0 H-52 Z" fill="none" ${p.so}/>` + rc(p, -72, -122, 144, 20, lite(pot, 0.08), 5);
  return { svg: s, box: [-190, -400, 380, 400] };
};

const floorLamp: Drawer = (p) => {
  const c = p.color;
  let s = floorShadow(120);
  s += pa(p, "M-56,0 Q-56,-20 0,-22 Q56,-20 56,0 Z", c);
  s += rod(p, "M0,-20 V-430", c, 8);
  s += ln(p.light < 0 ? "M-2,-30 V-420" : "M2,-30 V-420", lite(c, 0.4), 2.5, 0.7);
  const sh = p.accent;
  s += `<path d="M-46,-540 H46 L74,-424 H-74 Z" fill="${sh}"/><path d="${p.light < 0 ? "M24,-540 H46 L74,-424 H42 Z" : "M-24,-540 H-46 L-74,-424 H-42 Z"}" fill="${dark(sh, 0.2)}"/>`;
  s += ln(p.light < 0 ? "M-36,-530 L-58,-434" : "M36,-530 L58,-434", lite(sh, 0.5), 6, 0.6);
  s += `<path d="M-46,-540 H46 L74,-424 H-74 Z" fill="none" ${p.so}/>`;
  if (p.lamp > 0) {
    s += `<ellipse cx="0" cy="-424" rx="70" ry="9" fill="${E(LAMP_CORE)}" ${p.so}/>`;
    p.glow(0, -470, 300, LAMP, 0.7 * p.lamp);
    p.glow(0, -380, 160, LAMP, 0.4 * p.lamp);
  } else s += `<ellipse cx="0" cy="-424" rx="70" ry="9" fill="${dark(sh, 0.3)}" ${p.so}/>`;
  return { svg: s, box: [-76, -542, 152, 542] };
};

const easel: Drawer = (p) => {
  const wood = p.color;
  const a = p.accent;
  let s = floorShadow(220);
  s += rod(p, "M0,-500 L0,-20", dark(wood, 0.2), 12);
  s += rod(p, "M-10,-480 L-110,0 M10,-480 L110,0", wood, 14);
  s += rod(p, "M-80,-150 H80", wood, 12);
  const id = p.id("cnv");
  const cx = -140;
  const cy = -470;
  const cw = 280;
  const ch = 220;
  s += bx(p, cx, cy, cw, ch, PAPER, 2, 0.12);
  s += `<defs><clipPath id="${id}"><rect ${r4(cx + 10, cy + 10, cw - 20, ch - 20)}/></clipPath></defs><g clip-path="url(#${id})">`;
  s += `<rect ${r4(cx, cy, cw, ch)} fill="${mix(a, PAPER, 0.75)}"/><circle cx="${cx + 190}" cy="${cy + 70}" r="34" fill="#F2A65A"/><path d="M${cx},${cy + 170} Q${cx + 80},${cy + 90} ${cx + 150},${cy + 150} T${cx + cw},${cy + 130} V${cy + ch} H${cx} Z" fill="${a}"/><path d="M${cx},${cy + 200} Q${cx + 120},${cy + 150} ${cx + cw},${cy + 196} V${cy + ch} H${cx} Z" fill="${dark(a, 0.3)}"/></g>`;
  s += `<rect ${r4(cx + 10, cy + 10, cw - 20, ch - 20)} fill="none" stroke="${SET_LINE}" stroke-width="2"/>`;
  s += bx(p, -150, -258, 300, 16, wood, 3);
  s += rc(p, 30, -274, 60, 14, "#E8B84A", 7) + rc(p, -70, -272, 50, 12, "#D9624F", 6);
  return { svg: s, box: [-150, -500, 300, 500] };
};

const rug: Drawer = (p) => {
  const rx = 480;
  const ry = 66;
  const c = p.color;
  const edge = p.accent;
  let s = `<ellipse cx="0" cy="0" rx="${rx}" ry="${ry}" fill="${c}" ${p.so}/>`;
  s += `<ellipse cx="${n(p.light * 40)}" cy="-8" rx="${rx - 120}" ry="${ry - 26}" fill="${lite(c, 0.18)}" opacity=".5"/>`;
  s += `<ellipse cx="0" cy="0" rx="${rx - 26}" ry="${ry - 9}" fill="none" stroke="${edge}" stroke-width="7"/>`;
  s += `<ellipse cx="0" cy="0" rx="${rx - 46}" ry="${ry - 16}" fill="none" stroke="${edge}" stroke-width="2.5" stroke-dasharray="14 12"/>`;
  return { svg: s, box: [-rx, -ry, 2 * rx, 2 * ry] };
};

const boxes: Drawer = (p) => {
  const c = p.color;
  const tape = p.accent;
  let s = floorShadow(320);
  const one = (x: number, y: number, w: number, h: number, cc: string): string =>
    bx(p, x, y, w, h, cc, 3, 0.2) +
    `<rect ${r4(x + w / 2 - 14, y, 28, h * 0.42)} fill="${tape}" opacity=".85"/>` +
    ln(`M${x + 6},${y + 16} H${x + w - 6}`, dark(cc, 0.25), 3, 0.7) +
    `<rect ${r4(x + 16, y + h - 46, 52, 30)} fill="${PAPER}" ${outline(2)}/>`;
  s += one(-160, -150, 190, 150, c) + one(30, -120, 130, 120, dark(c, 0.06)) + one(-120, -270, 150, 120, lite(c, 0.06));
  return { svg: s, box: [-160, -270, 320, 270] };
};

const server: Drawer = (p) => {
  const w = 230;
  const h = 560;
  const x = -w / 2;
  const c = p.color;
  let s = floorShadow(w);
  s += bx(p, x, -h, w, h, c, 6, 0.25);
  const r = p.rnd;
  for (let i = 0; i < 9; i++) {
    const y = -h + 28 + i * 56;
    s += `<rect ${r4(x + 18, y, w - 36, 44)} rx="3" fill="${dark(c, 0.3)}" stroke="${SET_LINE}" stroke-width="2.5"/>`;
    s += ln(`M${x + 70},${y + 14} h80 M${x + 70},${y + 24} h80 M${x + 70},${y + 34} h80`, dark(c, 0.5), 2.5, 0.8);
    for (let j = 0; j < 3; j++) {
      const led = r() < 0.15 ? "#FFB84A" : "#7CF0A8";
      s += `<circle cx="${x + 34 + j * 12}" cy="${y + 22}" r="3.5" fill="${E(led)}"/>`;
    }
  }
  s += ln(`M${x + 8},${-h + 10} V-10`, lite(c, 0.3), 3, 0.5);
  if (p.lamp > 0.5) p.glow(0, -h / 2, 220, "#7CF0A8", 0.16 * p.lamp);
  return { svg: s, box: [x, -h, w, h] };
};

/* ------------------------------------------------------------------ outdoors */

const tree: Drawer = (p) => {
  const g = p.color;
  const bark = p.accent;
  let s = floorShadow(300, 0.2);
  // trunk runs up into the crown, with two short limbs hidden by it
  s += rod(p, "M-4,-250 L-60,-340 M4,-270 L56,-350", bark, 12);
  s += pa(p, "M-24,0 C-18,-80 -16,-200 -12,-330 H12 C16,-200 18,-80 24,0 Z", bark);
  s += `<path d="${p.light < 0 ? "M4,-330 H12 C16,-200 18,-80 24,0 H10 C8,-100 6,-220 4,-330 Z" : "M-4,-330 H-12 C-16,-200 -18,-80 -24,0 H-10 C-8,-100 -6,-220 -4,-330 Z"}" fill="${dark(bark, 0.25)}"/>`;
  s += ln(p.light < 0 ? "M-12,-300 C-14,-200 -15,-90 -18,-8" : "M12,-300 C14,-200 15,-90 18,-8", lite(bark, 0.4), 5, 0.6);
  s += ln("M-6,-120 q6,-8 10,0 M2,-200 q5,-6 9,1", dark(bark, 0.35), 3, 0.8);
  const d = blobD(0, -440, 220, 200, 7, true, p.rnd);
  s += cp(p, d, g, 18);
  s += ln(p.light < 0 ? "M-160,-420 a110,110 0 0 1 70,-140 M-60,-600 a120,120 0 0 1 90,-30" : "M160,-420 a110,110 0 0 0 -70,-140 M60,-600 a120,120 0 0 0 -90,-30", lite(g, 0.42), 12, 0.6);
  s += ln(p.light < 0 ? "M60,-360 q50,-10 70,-60 M-20,-340 q30,-14 40,-44" : "M-60,-360 q-50,-10 -70,-60 M20,-340 q-30,-14 -40,-44", dark(g, 0.3), 6, 0.7);
  return { svg: s, box: [-240, -660, 480, 660] };
};

const bush: Drawer = (p) => {
  const g = p.color;
  let s = floorShadow(300, 0.2);
  const d = blobD(0, -70, 165, 120, 6, true, p.rnd);
  s += `<g transform="translate(0,-4)">${cp(p, d, g, 12)}</g>`;
  s += ln(p.light < 0 ? "M-110,-110 a70,70 0 0 1 70,-60" : "M110,-110 a70,70 0 0 0 -70,-60", lite(g, 0.42), 9, 0.6);
  if (p.accent !== g) for (const [fx, fy] of [[-70, -90], [20, -130], [90, -70], [-20, -60]]) s += `<circle cx="${fx}" cy="${fy}" r="9" fill="${p.accent}" ${outline(2.5)}/>`;
  return { svg: s, box: [-175, -200, 350, 200] };
};

function windowGrid(p: Pen, x: number, y: number, w: number, h: number, frameC: string, forceLit?: boolean): string {
  const lit = forceLit ?? (p.lit >= 0.15 && p.rnd() < p.lit);
  const glass = lit ? E(LIT_WINDOW) : p.night ? "#2E3A66" : "#9CCBE0";
  let s = `<rect ${r4(x, y, w, h)} fill="${glass}" ${p.so}/>`;
  if (!lit) s += `<path d="M${x + 6},${y + h - 6} L${x + w * 0.5},${y + 6} h${w * 0.2} L${x + w * 0.3},${y + h - 6} Z" fill="#FFFFFF" opacity="${p.night ? 0.08 : 0.35}"/>`;
  else s += `<rect ${r4(x + 4, y + h * 0.55, w - 8, h * 0.45 - 4)} fill="${E("#F0B060")}" opacity=".55"/>`;
  s += ln(`M${x + w / 2},${y} V${y + h}`, frameC, 5) + `<rect ${r4(x - 6, y + h - 2, w + 12, 10)} fill="${lite(frameC, 0.1)}" ${outline(2.5)}/>`;
  if (lit && p.lit > 0.3) p.glow(x + w / 2, y + h / 2, Math.max(w, h) * 1.1, LIT_WINDOW, 0.35);
  return s;
}

const building: Drawer = (p) => {
  const w = 440;
  const h = 900;
  const x = -w / 2;
  const c = p.color;
  const trim = p.accent;
  let s = bx(p, x, -h, w, h, c, 0, 0.22);
  // brick hint
  for (let i = 0; i < 14; i++) {
    const yy = -h + 80 + i * 58 + (i % 2) * 20;
    const xx = x + 30 + ((i * 97) % (w - 100));
    s += ln(`M${xx},${yy} h40 M${xx + 18},${yy + 14} h40`, dark(c, 0.18), 3, 0.7);
  }
  s += bx(p, x - 16, -h - 30, w + 32, 40, trim, 3, 0.22) + rc(p, x - 4, -h + 10, w + 8, 12, dark(trim, 0.15));
  const cols = 3;
  const ww = 78;
  const wh = 116;
  const gap = (w - cols * ww) / (cols + 1);
  for (let row = 0; row < 3; row++)
    for (let col = 0; col < cols; col++) {
      const wx = x + gap + col * (ww + gap);
      const wy = -h + 70 + row * 190;
      s += windowGrid(p, wx, wy, ww, wh, lite(trim, 0.2));
    }
  // ground floor: door and a canopy
  s += rc(p, x, -230, w, 14, trim);
  s += bx(p, -56, -200, 112, 200, dark(trim, 0.2), 4);
  s += `<rect ${r4(-40, -180, 80, 90)} fill="${p.lamp > 0.3 ? E(LIT_WINDOW) : "#9CCBE0"}" ${outline(2.5)}/>`;
  for (const sx of [x + 40, x + w - 40 - 100]) s += windowGrid(p, sx, -180, 100, 120, lite(trim, 0.2));
  s += rc(p, -24, -10, 48, 10, dark(c, 0.3));
  return { svg: s, box: [x - 16, -h - 30, w + 32, h + 30] };
};

const shopfront: Drawer = (p) => {
  const w = 560;
  const h = 640;
  const x = -w / 2;
  const c = p.color;
  const a = p.accent;
  let s = bx(p, x, -h, w, h, c, 0, 0.2);
  s += bx(p, x - 14, -h - 24, w + 28, 34, dark(c, 0.25), 2);
  // upper windows
  s += windowGrid(p, x + 70, -h + 50, 110, 130, lite(c, 0.4)) + windowGrid(p, x + w - 180, -h + 50, 110, 130, lite(c, 0.4));
  // sign band with a simple emblem (a cup) and lettering bars
  s += bx(p, x + 30, -h + 216, w - 60, 70, dark(a, 0.25), 6, 0.25);
  s += `<circle cx="${x + 84}" cy="${-h + 251}" r="22" fill="${PAPER}" ${outline(2.5)}/><path d="M${x + 72},${-h + 244} h22 v10 q0,10 -11,10 q-11,0 -11,-10 Z" fill="${a}" ${outline(2)}/>`;
  s += `<rect ${r4(x + 124, -h + 236, 220, 16)} rx="6" fill="${PAPER}"/><rect ${r4(x + 124, -h + 260, 140, 10)} rx="5" fill="${lite(a, 0.5)}"/>`;
  // display window and door
  const gy = -h + 330;
  const glass = p.lamp > 0.3 ? E(LIT_WINDOW) : p.night ? "#2E3A66" : "#A8D4E4";
  s += `<rect ${r4(x + 40, gy, 300, 250)} fill="${glass}" ${p.so}/>`;
  if (p.lamp > 0.3) p.glow(x + 190, gy + 140, 300, LIT_WINDOW, 0.5 * p.lamp);
  else s += `<path d="M${x + 60},${gy + 240} L${x + 200},${gy + 10} h50 L${x + 110},${gy + 240} Z" fill="#FFFFFF" opacity=".35"/>`;
  // goods on display: loaves and a cake stand
  s += `<rect ${r4(x + 40, gy + 190, 300, 14)} fill="${dark(c, 0.2)}" ${outline(2.5)}/>`;
  for (let i = 0; i < 3; i++) s += `<ellipse cx="${x + 90 + i * 60}" cy="${gy + 176}" rx="26" ry="16" fill="#D99A5A" ${outline(2.5)}/>`;
  s += rod(p, `M${x + 270},${gy + 190} v-40`, "#E9DCC0", 6) + `<ellipse cx="${x + 270}" cy="${gy + 140}" rx="34" ry="22" fill="#F6A6B2" ${outline(2.5)}/>`;
  s += bx(p, x + 370, gy, 140, h + gy * -1 - 0, dark(a, 0.15), 3, 0.2);
  s += `<rect ${r4(x + 390, gy + 20, 100, 140)} fill="${glass}" ${outline(2.5)}/><circle cx="${x + 488}" cy="${gy + 190}" r="7" fill="#E8B84A" ${outline(2)}/>`;
  // striped awning with a scalloped edge
  const ay = gy + 6;
  const aw = w + 40;
  const ax = x - 20;
  let stripes = "";
  for (let i = 0; i < 8; i++) stripes += `<path d="M${ax + (i * aw) / 8},${ay - 50} h${aw / 8} l6,70 h${-aw / 8} Z" fill="${i % 2 ? PAPER : a}"/>`;
  let scal = `M${ax},${ay + 20}`;
  for (let i = 0; i < 8; i++) scal += ` q${aw / 16},26 ${aw / 8},0`;
  s += stripes + `<path d="${scal} V${ay + 20} Z" fill="${a}"/>`;
  s += `<path d="M${ax},${ay - 50} H${ax + aw} V${ay + 20} H${ax} Z" fill="${SHADE}" opacity=".08"/>`;
  s += `<path d="${scal}" fill="none" ${p.so}/>` + ln(`M${ax},${ay - 50} H${ax + aw}`, SET_LINE, p.lw);
  s += ln(`M${ax},${ay - 50} V${ay + 20} M${ax + aw},${ay - 50} V${ay + 20}`, SET_LINE, p.lw);
  // step
  s += rc(p, x + 360, -14, 160, 14, dark(c, 0.25));
  return { svg: s, box: [x - 20, -h - 24, w + 40, h + 24] };
};

const bench: Drawer = (p) => {
  const w = 320;
  const x = -w / 2;
  const wood = p.color;
  const iron = p.accent;
  let s = floorShadow(w);
  s += bx(p, x + 22, -120, 16, 120, iron, 0, 0.1) + bx(p, x + w - 38, -120, 16, 120, iron, 0, 0.1);
  s += rod(p, `M${x + 30},-250 V-130 M${x + w - 30},-250 V-130`, iron, 7);
  s += bx(p, x + 6, -256, w - 12, 24, wood, 5) + bx(p, x + 6, -212, w - 12, 24, wood, 5);
  s += bx(p, x, -134, w, 26, wood, 5);
  s += rc(p, x + 10, -108, w - 20, 10, dark(wood, 0.3));
  return { svg: s, box: [x, -256, w, 256] };
};

const streetlamp: Drawer = (p) => {
  const pole = p.color;
  let s = floorShadow(60);
  s += bx(p, -10, -500, 20, 480, pole, 0, 0.25);
  s += rc(p, -24, -26, 48, 26, pole, 4) + rc(p, -16, -60, 32, 36, pole, 3);
  s += rc(p, -26, -510, 52, 14, pole, 4);
  const on = p.lamp > 0.05;
  s += `<path d="M-36,-510 h72 l-12,-62 h-48 Z" fill="${on ? E(LAMP_CORE) : "#F2EBD8"}" ${p.so}/>`;
  s += ln("M0,-512 V-570", SET_LINE, 2.5, 0.5);
  s += pa(p, "M-48,-572 h96 l-18,-24 h-60 Z", pole) + `<circle cx="0" cy="-602" r="8" fill="${pole}" ${p.so}/>`;
  if (on) {
    p.glow(0, -540, 260, LAMP, 0.85 * p.lamp);
    p.glow(0, -540, 70, LAMP_CORE, 0.8 * p.lamp);
    p.glow(0, -10, 200, LAMP, 0.3 * p.lamp);
  }
  return { svg: s, box: [-48, -610, 96, 610] };
};

const fence: Drawer = (p) => {
  const w = 640;
  const x = -w / 2;
  const c = p.color;
  let s = `<rect ${r4(x, -4, w, 10)} fill="${SHADE}" opacity=".18"/>`;
  s += bx(p, x, -130, w, 18, dark(c, 0.1), 3) + bx(p, x, -62, w, 18, dark(c, 0.1), 3);
  const k = 14;
  for (let i = 0; i < k; i++) {
    const px = x + 8 + i * ((w - 40) / (k - 1));
    s += pa(p, `M${px},0 V-150 L${px + 12},-170 L${px + 24},-150 V0 Z`, c);
    s += `<rect ${r4(p.light < 0 ? px + 17 : px, -150, 7, 150)} fill="${dark(c, 0.2)}"/>`;
    s += `<path d="M${px},0 V-150 L${px + 12},-170 L${px + 24},-150 V0 Z" fill="none" ${p.so}/>`;
  }
  return { svg: s, box: [x, -172, w, 176] };
};

const sign: Drawer = (p, piece) => {
  const c = p.color;
  const a = p.accent;
  const board = (y: number): string =>
    bx(p, -110, y, 220, 120, c, 10, 0.22) +
    `<rect ${r4(-94, y + 16, 188, 88)} rx="6" fill="${lite(c, 0.6)}" ${outline(2.5)}/>` +
    `<path d="M-60,${y + 60} h70 v-22 l44,32 l-44,32 v-22 h-70 Z" fill="${a}" ${outline(2.5)}/>`;
  if (piece.plane === "wall") {
    let s = rod(p, "M-80,-110 H90", "#3A3247", 6) + rod(p, "M-80,-112 V-80", "#3A3247", 6);
    s += ln("M-60,-106 V-60 M60,-106 V-60", SET_LINE, 3);
    s += board(-60);
    return { svg: s, box: [-110, -116, 220, 176] };
  }
  let s = floorShadow(100);
  s += bx(p, -10, -260, 20, 260, "#3A3247", 0, 0.2);
  s += board(-380);
  return { svg: s, box: [-110, -380, 220, 380] };
};

/** A model-drawn piece: sanitised, fitted into its box, outlined through an inherited stroke. */
const drawn: Drawer = (p, piece) => {
  const w = clamp(num(piece.width, 200), 10, 400);
  const h = clamp(num(piece.height, 200), 10, 400);
  const body = sanitizeSvg(piece.svg ?? "");
  const id = p.id("drw");
  const svg =
    `<defs><clipPath id="${id}"><rect x="-12" y="-12" width="${w + 24}" height="${h + 24}"/></clipPath></defs>` +
    `<g transform="translate(${n(-w / 2)},${n(-h)})" clip-path="url(#${id})"><g fill="${p.color}" stroke="${SET_LINE}" stroke-width="${n(p.lw * 2)}" stroke-linejoin="round" stroke-linecap="round" paint-order="stroke">${body}</g></g>`;
  return { svg: body ? svg : "", box: [-w / 2, -h, w, h] };
};

/* ------------------------------------------------------------------ registry */

interface KindDef {
  draw: Drawer;
  info: Omit<PieceInfo, "kind">;
  /** Wall pieces and the rug draw around their centre; the rest stand on their base. */
  origin: Origin;
  color: string;
  accent: string;
  /** Default wall centre y (wall pieces). */
  y?: number;
  /** Where the base stands on the floor plane (stage y). */
  base?: number;
  /** Draw before the other floor pieces (things lying on the floor). */
  under?: boolean;
  /** Emits light. */
  lamp?: boolean;
}


export const KINDS: Record<PieceKind, KindDef> = {
  window: { draw: windowPiece, origin: "centre", color: "#F6E7C8", accent: "#D9624F", y: 330, info: { label: "Window", description: "Window with curtains; the sky and the far view show through it, and it sets the light side indoors. color frame, accent curtains.", planes: ["wall"], width: 540, height: 540 } },
  door: { draw: door, origin: "base", color: "#8A5638", accent: "#F3E7CF", info: { label: "Door", description: "Panelled door standing on the floor line, 620 px tall. color door, accent trim.", planes: ["wall"], width: 300, height: 620 } },
  frame: { draw: frame, origin: "centre", color: "#D9A441", accent: "#F2A65A", y: 230, info: { label: "Picture", description: "Framed landscape picture. color frame, accent sun.", planes: ["wall"], width: 172, height: 140 } },
  clock: { draw: clock, origin: "centre", color: "#33415C", accent: "#F8EBD0", y: 220, info: { label: "Clock", description: "Round wall clock. color ring, accent face.", planes: ["wall"], width: 104, height: 104 } },
  shelf: { draw: shelf, origin: "centre", color: "#7A4A30", accent: "#5E9C7A", y: 330, info: { label: "Shelf", description: "Wall shelf with books and a small potted plant; y is the board. color wood, accent one book colour.", planes: ["wall"], width: 340, height: 160 } },
  whiteboard: { draw: whiteboard, origin: "centre", color: "#E9EEF0", accent: "#3F7CAC", y: 300, info: { label: "Whiteboard", description: "Whiteboard with a hand-drawn chart and sticky notes. accent chart colour.", planes: ["wall"], width: 520, height: 320 } },
  screen: { draw: screen, origin: "centre", color: "#2E2A3A", accent: "#3F7CAC", y: 300, info: { label: "Screen", description: "Wall-mounted screen showing a bright picture; glows at night. color bezel, accent picture.", planes: ["wall"], width: 440, height: 280 } },
  poster: { draw: poster, origin: "centre", color: "#F3E7CF", accent: "#D9624F", y: 280, info: { label: "Poster", description: "Taped poster with a bold sun graphic. color paper, accent graphic.", planes: ["wall"], width: 220, height: 300 } },
  pendant: { draw: pendant, origin: "centre", color: "#E8B84A", accent: "#E8B84A", y: 110, lamp: true, info: { label: "Pendant lamp", description: "Ceiling lamp on a cord; y is the top of the shade (keep it above 200). Lights up at dusk and night. color shade.", planes: ["wall"], width: 160, height: 110 } },
  sconce: { draw: sconce, origin: "centre", color: "#3A3247", accent: "#F2D08A", y: 380, lamp: true, info: { label: "Wall lamp", description: "Wall sconce throwing light up the wall; glows at dusk and night. color bracket, accent shade.", planes: ["wall"], width: 72, height: 114 } },
  bookcase: { draw: bookcase, origin: "base", color: "#7A4A30", accent: "#C96F4A", base: F + 12, info: { label: "Bookcase", description: "Tall bookcase full of books, 540 px tall, against the wall. color wood, accent plant pot.", planes: ["floor", "front"], width: 360, height: 540 } },
  desk: { draw: desk, origin: "base", color: "#9A6240", accent: "#3F7CAC", base: F + 12, lamp: true, info: { label: "Desk", description: "Desk with monitor, mug and desk lamp; top near y 640. color wood, accent screen.", planes: ["floor", "front"], width: 440, height: 380 } },
  table: { draw: table, origin: "base", color: "#C98A5A", accent: "#D9624F", base: F + 40, info: { label: "Table", description: "Small round table with cups and a bud vase. color top, accent cup and flower.", planes: ["floor", "front"], width: 250, height: 290 } },
  chair: { draw: chair, origin: "base", color: "#9A6240", accent: "#D9624F", base: F + 40, info: { label: "Chair", description: "Wooden chair with a cushioned seat 150 px high. color wood, accent cushion.", planes: ["floor", "front"], width: 148, height: 346 } },
  sofa: { draw: sofa, origin: "base", color: "#C9624F", accent: "#E8B84A", base: F + 20, info: { label: "Sofa", description: "Three-seat sofa with a cushion, against the wall. color upholstery, accent cushion.", planes: ["floor", "front"], width: 560, height: 250 } },
  counter: { draw: counter, origin: "base", color: "#5E8C7A", accent: "#E9DCC0", base: F + 14, info: { label: "Counter", description: "Shop or kitchen counter with an espresso machine, jars and a till. color front, accent worktop.", planes: ["floor", "front"], width: 660, height: 410 } },
  plant: { draw: plant, origin: "base", color: "#3F7D5C", accent: "#C96F4A", base: F + 30, info: { label: "Plant", description: "Big leafy plant in a pot; a good foreground piece. color leaves, accent pot.", planes: ["floor", "mid", "front"], width: 380, height: 400 } },
  "floor-lamp": { draw: floorLamp, origin: "base", color: "#3A3247", accent: "#F2C46A", base: F + 24, lamp: true, info: { label: "Floor lamp", description: "Standing lamp with a drum shade; glows at dusk and night. color stand, accent shade.", planes: ["floor", "front"], width: 152, height: 542 } },
  easel: { draw: easel, origin: "base", color: "#B07A4E", accent: "#5E9C9A", base: F + 40, info: { label: "Easel", description: "Easel holding a landscape painting. color wood, accent painting.", planes: ["floor", "front"], width: 300, height: 500 } },
  rug: { draw: rug, origin: "centre", color: "#E9D0A2", accent: "#C9624F", base: G + 22, under: true, info: { label: "Rug", description: "Oval rug on the floor under the cast. color field, accent border.", planes: ["floor"], width: 960, height: 132 } },
  boxes: { draw: boxes, origin: "base", color: "#C9955E", accent: "#E8D7A8", base: F + 30, info: { label: "Boxes", description: "Stack of cardboard boxes. color card, accent tape.", planes: ["floor", "mid", "front"], width: 320, height: 270 } },
  server: { draw: server, origin: "base", color: "#4A4E63", accent: "#7CF0A8", base: F + 12, info: { label: "Server rack", description: "Server rack with blinking lights. color case.", planes: ["floor", "front"], width: 230, height: 560 } },
  tree: { draw: tree, origin: "base", color: "#6C8A52", accent: "#7A4A3A", base: F + 4, info: { label: "Tree", description: "Round-crowned tree, 660 px tall. color leaves, accent trunk.", planes: ["mid", "floor", "front"], width: 480, height: 660 } },
  bush: { draw: bush, origin: "base", color: "#5E8A50", accent: "#5E8A50", base: F + 20, info: { label: "Bush", description: "Rounded bush; a good foreground piece. color leaves, accent flowers (same as color for none).", planes: ["mid", "floor", "front"], width: 350, height: 200 } },
  building: { draw: building, origin: "base", color: "#C98A6A", accent: "#F3E7CF", base: F, info: { label: "Building", description: "Three-storey building with windows that light up at dusk and night. color facade, accent trim.", planes: ["mid"], width: 472, height: 930 } },
  shopfront: { draw: shopfront, origin: "base", color: "#5E8C9A", accent: "#D9624F", base: F, info: { label: "Shopfront", description: "Shop with a striped awning, sign band, display window and door. color facade, accent awning and sign.", planes: ["mid"], width: 600, height: 664 } },
  bench: { draw: bench, origin: "base", color: "#B5683F", accent: "#3A3247", base: F + 24, info: { label: "Bench", description: "Park bench, seat 120 px high. color slats, accent ironwork.", planes: ["floor", "mid", "front"], width: 320, height: 256 } },
  streetlamp: { draw: streetlamp, origin: "base", color: "#3A3247", accent: "#3A3247", base: F + 20, lamp: true, info: { label: "Street lamp", description: "Lamp post, 610 px tall; glows at dusk and night. color post.", planes: ["floor", "mid", "front"], width: 96, height: 610 } },
  fence: { draw: fence, origin: "base", color: "#F3E7CF", accent: "#F3E7CF", base: F + 6, info: { label: "Fence", description: "Picket fence section, 640 px wide. color pickets.", planes: ["mid", "floor", "front"], width: 640, height: 176 } },
  sign: { draw: sign, origin: "base", color: "#2F5E6E", accent: "#E8B84A", base: F + 30, y: 260, info: { label: "Sign", description: "Sign board with an arrow: on a post (floor, mid, front) or hanging from a bracket (wall). color board, accent arrow.", planes: ["wall", "floor", "mid", "front"], width: 220, height: 380 } },
  drawn: { draw: drawn, origin: "base", color: "#D9A441", accent: "#D9A441", base: F + 30, y: 300, info: { label: "Drawn piece", description: "Anything else, drawn by you: svg in a box width x height (each at most 400), flat fills; the house outline is added. Standing pieces have their base at the bottom of the box.", planes: ["wall", "floor", "mid", "front"], width: 200, height: 200 } },
};

export const PIECE_CATALOG: PieceInfo[] = (Object.keys(KINDS) as PieceKind[]).map((kind) => ({ kind, ...KINDS[kind].info }));

/** Colours a piece is drawn in when the spec gives none. */
export const defaultColors = (kind: PieceKind): { color: string; accent: string } => ({ color: KINDS[kind].color, accent: KINDS[kind].accent });

