/**
 * The acting face (film look v5): drawn every frame from pose channels, a pure function.
 * From the film look v5 style frame (eyes, brows, nose, mouth, ears, glasses, beard).
 * Coordinates: the unit head, centre at 0,0, half-width 23; the part places it on the rig.
 */
import type { FaceSpec } from "../types";
import { mix, n } from "./ink";

/** Face channels and their resting values. Motions and scenes set these on the pose. */
export const FACE_DEFAULT = {
  /** Head yaw, -1 (looking screen-left) .. 1 (screen-right). */
  turn: 0,
  /** Gaze inside the eye, -1..1 each. */
  eyeX: 0,
  eyeY: 0,
  /** Upper lid, 0 open .. 1 closed. Awake is the default. */
  lids: 0.02,
  /** Eye size multiplier. */
  wide: 1,
  /** Pupil size multiplier. */
  pupil: 1,
  /** Brows up (units) and knitted in (units; negative = a determined slant). */
  browUp: 0,
  browIn: 0,
  /** Mouth: smile -1..1, open 0..1, round 0..1 (an "o"). */
  smile: 0.3,
  open: 0,
  round: 0,
  /** Cheek colour 0..1. */
  blush: 0.4,
} as const;
export type FaceChannel = keyof typeof FACE_DEFAULT;
export const FACE_CHANNELS = Object.keys(FACE_DEFAULT) as FaceChannel[];

const MOUTH_DARK = "#5E1B28";
const TEETH = "#FFF6EA";
const TONGUE = "#E0707D";
const EYE_WHITE = "#FFFBF4";
const PUPIL = "#170A10";

/** Channel value with its default (and the legacy blink / mouth / nod / brow channels folded in). */
function read(ch: Record<string, number>) {
  const v = (k: FaceChannel) => (Number.isFinite(ch[k]) ? ch[k] : FACE_DEFAULT[k]);
  return {
    turn: Math.max(-1, Math.min(1, v("turn"))),
    eyeX: v("eyeX"),
    eyeY: v("eyeY"),
    lids: Math.max(v("lids"), ch.blink ?? 0),
    wide: v("wide"),
    pupil: v("pupil"),
    browUp: v("browUp") + (ch.brow ?? 0) * 2,
    browIn: v("browIn"),
    smile: v("smile"),
    open: Math.max(v("open"), (ch.mouth ?? 0) * 0.45),
    round: v("round"),
    blush: v("blush"),
    nod: ch.nod ?? 0,
  };
}

/** Face markup for one frame. `uid` is fixed per actor (clip-path ids). */
export function faceSvg(f: FaceSpec, channels: Record<string, number>, uid: string): string {
  const ch = read(channels);
  const turn = ch.turn;
  const fx = turn * 7.5;
  const at = Math.abs(turn);
  const face = turn >= 0 ? 1 : -1;
  const line = f.line;
  const skin = f.skin;
  const skinLine = mix(skin, "#4A1B1E", 0.62);
  const wrap = (inner: string) => `<g transform="translate(${n(f.cx)},${n(f.cy)}) scale(${n(f.k)})">${inner}</g>`;

  if (f.layer === "ears") {
    const ears = [-1, 1]
      .map((sd) =>
        turn * sd < 0.45
          ? `<ellipse cx="${n(sd * 22.6 - turn * 5)}" cy="1.5" rx="4.4" ry="6" fill="${mix(skin, sd === f.light ? "#A0402A" : "#5A2030", sd === f.light ? 0.12 : 0.2)}" stroke="${skinLine}" stroke-width="1.2"/>`
          : "",
      )
      .join("");
    return wrap(ears);
  }

  const eyeY = -1.5 + ch.nod * 1.6;
  const eyeDX = 9.2;
  const browC = f.brows ? mix(f.hair, "#000000", 0.25) : mix(skin, "#3A1A1E", 0.45);
  // The lash line follows the top of the eye when open (no hooded corners) and the lid edge as it closes.
  const lash = (ex: number, w: number, h: number, lids: number, lidY: number) => {
    const ye = Math.max(eyeY - h * 0.12, lidY);
    const apex = Math.min(lidY - 0.5, ye);
    const c = 2 * apex - ye;
    return `<path d="M${n(ex - w * 1.02)},${n(ye)} Q${n(ex)},${n(c)} ${n(ex + w * 1.02)},${n(ye)}" stroke="${line}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
  };
  const eye = (sd: number) => {
    const far = sd === -face && at > 0.15;
    const w = 5.3 * ch.wide * (far ? 1 - at * 0.3 : 1);
    const h = 4.9 * ch.wide;
    const ex = fx + sd * eyeDX * (far ? 1 - at * 0.25 : 1);
    const ix = ex + ch.eyeX * w * 0.36 + turn * 0.8;
    const iy = eyeY + ch.eyeY * h * 0.34;
    const lids = Math.max(0, Math.min(1, ch.lids));
    const lidY = eyeY - h + 2 * h * lids;
    const id = `${uid}e${sd}`;
    const by = eyeY - h - 4.2 - ch.browUp;
    const ball =
      lids > 0.9
        ? `<path d="M${n(ex - w)},${n(eyeY + 0.4)} Q${n(ex)},${n(eyeY + (ch.smile > 0.4 ? -3.6 : 3.6))} ${n(ex + w)},${n(eyeY + 0.4)}" stroke="${line}" stroke-width="1.8" fill="none" stroke-linecap="round"/>`
        : `<clipPath id="${id}"><ellipse cx="${n(ex)}" cy="${n(eyeY)}" rx="${n(w)}" ry="${n(h)}"/></clipPath>` +
          `<ellipse cx="${n(ex)}" cy="${n(eyeY)}" rx="${n(w)}" ry="${n(h)}" fill="${EYE_WHITE}"/>` +
          `<g clip-path="url(#${id})"><circle cx="${n(ix)}" cy="${n(iy)}" r="${n(3.5 * (0.72 + 0.28 * ch.pupil))}" fill="${f.eye}"/>` +
          `<circle cx="${n(ix)}" cy="${n(iy)}" r="${n(1.9 * ch.pupil)}" fill="${PUPIL}"/><circle cx="${n(ix + 1.25)}" cy="${n(iy - 1.4)}" r="1.15" fill="#fff"/>` +
          `<rect x="${n(ex - w - 1)}" y="${n(eyeY - h - 2)}" width="${n(2 * w + 2)}" height="${n(Math.max(0, lidY - (eyeY - h) + 2))}" fill="${mix(skin, "#8A3B2A", 0.14)}"/></g>` +
          lash(ex, w, h, lids, lidY);
    const brow = `<path d="M${n(fx + sd * (eyeDX - 5.2) * (far ? 0.8 : 1))},${n(by - ch.browIn)} Q${n(ex)},${n(by - 2.8 - ch.browIn * 0.3)} ${n(ex + sd * 5.8)},${n(by + ch.browIn * 0.35)}" stroke="${browC}" stroke-width="2.7" fill="none" stroke-linecap="round"/>`;
    return ball + brow;
  };

  const mw = 7 * (1 - 0.42 * ch.round);
  const my = 13.6 + ch.nod * 1.2;
  const sm = ch.smile;
  const mh = Math.max(0, ch.open) * 12;
  const mid = `${uid}m`;
  const mouthD =
    `M${n(fx - mw)},${n(my - sm * 2)} Q${n(fx)},${n(my - 1.6 - ch.round * mh * 0.45 + sm * 1.2)} ${n(fx + mw)},${n(my - sm * 2)} ` +
    `C${n(fx + mw * 0.95)},${n(my + mh * 0.75)} ${n(fx + mw * 0.55)},${n(my + mh)} ${n(fx)},${n(my + mh)} ` +
    `C${n(fx - mw * 0.55)},${n(my + mh)} ${n(fx - mw * 0.95)},${n(my + mh * 0.75)} ${n(fx - mw)},${n(my - sm * 2)} Z`;
  const mouth =
    ch.open > 0.07
      ? `<clipPath id="${mid}"><path d="${mouthD}"/></clipPath><path d="${mouthD}" fill="${MOUTH_DARK}"/>` +
        `<g clip-path="url(#${mid})"><rect x="${n(fx - mw)}" y="${n(my - 4.8)}" width="${n(mw * 2)}" height="${n(Math.max(0, 4.8 + Math.min(2.6, mh * 0.3) - sm * 1.2))}" fill="${TEETH}"/>` +
        `<ellipse cx="${n(fx)}" cy="${n(my + mh)}" rx="${n(mw * 0.7)}" ry="${n(mh * 0.42)}" fill="${TONGUE}"/></g>` +
        `<path d="${mouthD}" fill="none" stroke="${line}" stroke-width="1.3" stroke-linejoin="round"/>`
      : `<path d="M${n(fx - mw)},${n(my - sm * 2.4)} Q${n(fx)},${n(my + sm * 4.8)} ${n(fx + mw)},${n(my - sm * 2.4)}" stroke="${line}" stroke-width="1.7" stroke-linecap="round" fill="none"/>`;

  const blush =
    ch.blush > 0.02
      ? `<g fill="#E8606B" opacity="${n(Math.min(1, ch.blush) * 0.5)}"><ellipse cx="${n(fx - 13.6)}" cy="8" rx="5.2" ry="3.2"/><ellipse cx="${n(fx + 13.6)}" cy="8" rx="5.2" ry="3.2"/></g>`
      : "";
  const stubble =
    f.beard === "stubble"
      ? `<path d="M-23,2 C-22,18 -12,27 0,27 C12,27 22,18 23,2 C16,12 8,10 ${n(fx)},10 C-8,10 -16,12 -23,2 Z" fill="${f.hair}" opacity=".28"/>`
      : "";
  const beard =
    f.beard === "full"
      ? `<path d="M-21,2.5 C-20,24 -9,33.5 ${n(fx * 0.5)},34.5 C9,33.5 20,24 21,2.5 C14,12 8,9 ${n(fx)},9 C-8,9 -14,12 -21,2.5 Z" fill="${f.hair}" stroke="${line}" stroke-width="1.2" stroke-linejoin="round"/>`
      : "";
  const moustache = f.moustache
    ? `<path d="M${n(fx - 8)},${n(my - 2.4)} Q${n(fx - 4)},${n(my - 6.6)} ${n(fx)},${n(my - 4.6)} Q${n(fx + 4)},${n(my - 6.6)} ${n(fx + 8)},${n(my - 2.4)} Q${n(fx)},${n(my - 3.2)} ${n(fx - 8)},${n(my - 2.4)} Z" fill="${f.hair}" stroke="${line}" stroke-width="1" stroke-linejoin="round"/>`
    : "";
  const nose = `<path d="M${n(fx + turn * 1.6 - 0.4)},${n(eyeY + 2.4)} Q${n(fx + turn * 8 + (turn >= 0 ? 2.8 : -2.8))},${n(eyeY + 8.8)} ${n(fx + turn * 2.4)},${n(eyeY + 9.6)}" stroke="${skinLine}" stroke-width="1.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
  const glasses =
    f.glasses === "none"
      ? ""
      : `<g fill="rgba(255,255,255,.16)" stroke="${line}" stroke-width="1.5">` +
        (f.glasses === "round"
          ? `<circle cx="${n(fx - eyeDX)}" cy="${n(eyeY)}" r="7.4"/><circle cx="${n(fx + eyeDX)}" cy="${n(eyeY)}" r="7.4"/>`
          : `<rect x="${n(fx - eyeDX - 7.6)}" y="${n(eyeY - 6)}" width="15.2" height="12" rx="2.4"/><rect x="${n(fx + eyeDX - 7.6)}" y="${n(eyeY - 6)}" width="15.2" height="12" rx="2.4"/>`) +
        `<path d="M${n(fx - 1.8)},${n(eyeY)} Q${n(fx)},${n(eyeY - 2.4)} ${n(fx + 1.8)},${n(eyeY)}" fill="none"/></g>`;

  return wrap(blush + stubble + beard + eye(-1) + eye(1) + nose + mouth + moustache + glasses);
}
