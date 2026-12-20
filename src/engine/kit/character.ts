/**
 * Character kit v2 (film look v5): a CharacterSpec becomes a front-facing Rig drawn in the
 * house manner of the film look v5 style frame: every shape outlined in warm ink, limbs as
 * outlined chains, the torso, head and skirt cel shaded from the scene's light, the face drawn
 * every frame from pose channels (see look/face.ts). Pure and deterministic.
 */
import type { AttachPoint, CharacterSpec, DrawnPart } from "../spec";
import { emptyBox, isEmpty, svgBox, transformBox, unionBox, type Box } from "../svgbbox";
import type { BoneId, FaceSpec, Rig, RigPart } from "../types";
import { capsule, cel, dark, LINE, LINE_WIDTH, lite, n, skinLine as skinLineOf, skinShade } from "../look/ink";
import { faceSvg } from "../look/face";
import { clampBuild, houseGeometry, KIT_SCALE } from "./house";
import { HOUSE } from "../spec";
import { sanitizeSvg } from "./sanitize";
import { YAW, YAW_L, YAW_R, turnedDrawing } from "../turn";

/** Ids inside a drawing made unique for a copy of it (a turned variant keeps its own clip paths). */
const suffixIds = (svg: string, sfx: string) => svg.replace(/id="([^"]+)"/g, `id="$1${sfx}"`).replace(/url\(#([^)]+)\)/g, `url(#$1${sfx})`);
/** The turned drawings of a body part, toward each side (see turn.ts). */
const turnedVariants = (svg: string, scale?: number, shift?: number) =>
  ([1, -1] as const).map((d) => ({ channel: d === 1 ? YAW_R : YAW_L, svg: suffixIds(turnedDrawing(svg, d, scale, shift), d === 1 ? "yr" : "yl") }));

/** Lighting a rig is drawn for: the side the light comes from and an optional rim colour. */
export interface RigLight {
  light?: 1 | -1;
  rim?: string;
}

/** Hand shapes a pose can ask for with the channels `hand.L.open`, `hand.R.fist`, ... (relaxed when none). */
export const HAND_SHAPES = ["relaxed", "open", "point", "fist"] as const;
export type HandShape = (typeof HAND_SHAPES)[number];
/** Channel that switches a hand to a shape. */
/** Channel that stows (fades out) the extras in a hand while it holds a prop. */
export const stowChannel = (side: "L" | "R") => `stow.hand.${side}`;
export const handChannel = (side: "L" | "R", shape: Exclude<HandShape, "relaxed">) => `hand.${side}.${shape}`;

const HEX = /^#[0-9a-fA-F]{6}$/;
const hex = (v: unknown, d: string) => {
  if (typeof v !== "string") return d;
  if (HEX.test(v)) return v;
  if (/^#[0-9a-fA-F]{3}$/.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  return d;
};

/** Short stable hash (FNV-1a, base 36) for clip-path ids. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/* ------------------------------------------------------------------ */
/* Drawings (unit head: centre 0,0, half-width 23; body: nominal build) */
/* ------------------------------------------------------------------ */

const HEAD = "M-23,-3 C-24,-34 24,-34 23,-3 C23,13 14,26 0,27 C-14,26 -23,13 -23,-3 Z";
/** How much taller the kit head is above its centre than the documented round head (34 vs 23), eased. */
const HEAD_RISE = 1.3;

/**
 * The head reads as one form with a shadow side: a soft-edged shadow down the far cheek and under
 * the chin only (no rim light along the jaw, no hard offset copy of the outline).
 */
function headShade(id: string, skin: string, light: 1 | -1, line: string, shade: string): string {
  const L = light;
  // Far cheek (away from the light) curving under the chin; x mirrored by the light side.
  const x = (v: number) => n(v * -L);
  const d = `M${x(17)},-20 C${x(25)},-8 ${x(24)},10 ${x(12)},22 C${x(6)},26 ${x(-6)},27.5 ${x(-12)},23 C${x(-2)},25 ${x(8)},20 ${x(13)},10 C${x(17)},2 ${x(18)},-10 ${x(17)},-20 Z`;
  return (
    `<clipPath id="${id}"><path d="${HEAD}"/></clipPath>` +
    `<path d="${HEAD}" fill="${skin}"/>` +
    `<g clip-path="url(#${id})"><path d="${d}" fill="${shade}" opacity=".6"/></g>` +
    `<path d="${HEAD}" fill="none" stroke="${line}" stroke-width="${LINE_WIDTH}" stroke-linejoin="round"/>`
  );
}

const TORSO =
  "M-9,-151 C-19,-151 -24,-147 -23,-136 C-22,-124 -18,-112 -18.5,-100 C-19,-92 -20,-88 -20,-81 Q0,-77.5 20,-81 C20,-88 19,-92 18.5,-100 C18,-112 22,-124 23,-136 C24,-147 19,-151 9,-151 Z";
const COAT =
  "M-9,-151 C-19,-151 -24,-147 -23,-136 C-22,-124 -18,-112 -18.5,-100 C-19.5,-88 -22,-74 -23.5,-60 Q0,-56 23.5,-60 C22,-74 19.5,-88 18.5,-100 C18,-112 22,-124 23,-136 C24,-147 19,-151 9,-151 Z";
const DRESS =
  "M-9,-151 C-19,-151 -24,-147 -23,-136 C-22,-124 -18,-112 -18.5,-100 C-22,-84 -28,-64 -31,-50 Q0,-44 31,-50 C28,-64 22,-84 18.5,-100 C18,-112 22,-124 23,-136 C24,-147 19,-151 9,-151 Z";
const SKIRT = "M-18,-100 L18,-100 C24,-80 29,-62 31,-50 Q0,-44 -31,-50 C-29,-62 -24,-80 -18,-100 Z";
const PELVIS = "M-19,-93 L19,-93 L19.6,-80 Q10,-75 1,-81 L-1,-81 Q-10,-75 -19.6,-80 Z";
const SHORTS = "M-19,-93 L19,-93 L20.5,-66 Q11,-63 2,-68 L-2,-68 Q-11,-63 -20.5,-66 Z";
const HAIRLINE = "M-14,-26 Q-2,-33 11,-29";

interface HairShape {
  front?: string;
  back?: string;
  band?: string;
  blobs?: [number, number, number][];
  /** Hanging pieces on the hair.1 / hair.2 bones (follow-through): [x0, y0, r0, x1, y1, r1]. */
  hang?: [number, number, number, number, number, number][];
  /** Top of the silhouette, unit head. */
  top: number;
}

const SHORT_FRONT = "M-24,-2 C-28,-38 28,-38 24,-2 C21,-16 13,-20.5 0,-20.5 C-13,-20.5 -21,-16 -24,-2 Z";
const HAIR: Record<CharacterSpec["hair"]["style"], HairShape> = {
  short: { front: SHORT_FRONT, top: -29 },
  "side-part": {
    front: "M-24,1 C-29,-37 -8,-41 6,-38 C24,-37 29,-22 24,2 C22,-9 19,-15 14,-18 C0,-10.5 -12,-15 -17,-19.5 C-21,-14 -23,-8 -24,1 Z",
    top: -31,
  },
  bun: {
    back: "M-10,-34 a10,10 0 1,1 20,0 a10,10 0 1,1 -20,0 Z",
    front: "M-24,-2 C-28,-37 28,-37 24,-2 C21,-15 14,-22 3,-23 C-8,-15.5 -19,-14 -24,-2 Z",
    top: -44,
  },
  bob: {
    back: "M-25,-8 C-33,-41 33,-41 25,-8 L28.5,14 Q21,23.5 14,16 L-14,16 Q-21,23.5 -28.5,14 Z",
    front: "M-24,0 C-28.5,-37 28.5,-37 24,0 C21,-13 17,-19 12,-20 L-13.5,-18 C-19,-15 -22,-8 -24,0 Z",
    top: -33,
  },
  long: {
    back: "M-25,-8 C-33,-41 33,-41 25,-8 C29,12 33.5,28 28,40 Q16,34 14.5,24 L-14.5,24 Q-16,34 -28,40 C-33.5,28 -29,12 -25,-8 Z",
    front: "M-24,0 C-28.5,-36 -10,-39 1,-36 C14,-39.5 29,-30 24,0 C21,-14 12.5,-22.5 2,-24 C-5,-15.5 -16.5,-13 -24,0 Z",
    top: -33,
  },
  curly: {
    blobs: [
      [-25, -5, 7.5],
      [25, -5, 7.5],
      [-20, -16, 9],
      [20, -16, 9],
      [-11, -26, 10],
      [12, -26, 10],
      [0, -30, 10.5],
    ],
    top: -41,
  },
  afro: {
    back: "M-34,-10 C-40,-48 -16,-58 0,-57 C16,-58 40,-48 34,-10 C36,6 28,14 22,10 L-22,10 C-28,14 -36,6 -34,-10 Z",
    front: "M-24,-1 C-27,-30 27,-30 24,-1 C21,-13 13,-18 0,-18 C-13,-18 -21,-13 -24,-1 Z",
    top: -57,
  },
  ponytail: {
    front: SHORT_FRONT,
    hang: [
      [15, -22, 7.2, 27, 0, 6.2],
      [27, 0, 6.2, 26, 22, 3.6],
    ],
    top: -29,
  },
  cap: {
    // Peaked cap: a panelled crown and a stiff peak that juts past the head over the brow.
    front: "M-24,-15 C-26,-48 26,-48 24,-15 Z",
    band: "M-26,-18 Q0,-23 26,-18 Q24,-7 0,-4.5 Q-24,-7 -26,-18 Z",
    top: -47,
  },
  beanie: {
    front: "M-25,-13 C-28,-44 28,-44 25,-13 Z",
    band: "M-26,-19 Q0,-25 26,-19 L26,-9 Q0,-15 -26,-9 Z",
    top: -36,
  },
  bald: { top: -27 },
};

/* Hands, local to the wrist with x along the forearm; th = side (-1 L, 1 R). */
function fingers(kind: HandShape, th: number): string[] {
  switch (kind) {
    case "open":
      return [
        capsule(0.8, 0, 5.4, 6.4, 0, 5.8),
        capsule(7, -th * 4.4, 2.2, 14.6, -th * 8.6, 1.9),
        capsule(8, -th * 1.5, 2.3, 18, -th * 3.2, 1.95),
        capsule(8, th * 1.5, 2.3, 17.4, th * 2.6, 1.95),
        capsule(7, th * 4.3, 2.1, 13.6, th * 7.6, 1.8),
        capsule(2.6, th * 4.4, 2.6, 7.4, th * 11.6, 2.1),
      ];
    case "point":
      return [capsule(0.8, 0, 5.4, 6, 0, 5.6), capsule(7.2, th * 2.4, 2.4, 17.6, th * 2.4, 2), capsule(2.4, th * 4.4, 2.4, 7.6, th * 5.6, 2)];
    case "fist":
      return [capsule(1.2, 0, 5.6, 6.4, 0, 6), capsule(2.8, th * 3.6, 2.6, 8.8, th * 2, 2.2)];
    default:
      return [capsule(0.8, 0, 4.8, 8, 0.4, 4.4), capsule(2, th * 2.8, 2.4, 7.2, th * 5.6, 1.9)];
  }
}

/** Outline pass of a chained segment (a fat ink silhouette) and its fill. */
const outlinePath = (d: string, l: string) => `<path d="${d}" fill="${l}" stroke="${l}" stroke-width="2.4" stroke-linejoin="round"/>`;
const fillPath = (d: string, c: string) => `<path d="${d}" fill="${c}"/>`;
/** A whole chain in one drawing: outlines first, then fills. */
const limbSvg = (segs: { d: string; c: string; l: string }[]) => segs.map((s) => outlinePath(s.d, s.l)).join("") + segs.map((s) => fillPath(s.d, s.c)).join("");

/* ------------------------------------------------------------------ */
/* Extras                                                              */
/* ------------------------------------------------------------------ */

const EXTRA_BONE: Record<AttachPoint, BoneId> = {
  head: "acc.head",
  neck: "acc.neck",
  chest: "acc.chest",
  hips: "acc.hips",
  handL: "hand.L",
  handR: "hand.R",
};
const EXTRA_Z: Record<AttachPoint, { front: number; back: number }> = {
  head: { front: 47, back: 3 },
  neck: { front: 36, back: 4 },
  chest: { front: 36, back: 3 },
  hips: { front: 37, back: 2 },
  handL: { front: 54, back: 49 },
  handR: { front: 54, back: 49 },
};

/** Model-drawn markup gets the house outline: shapes without their own stroke inherit an ink one, painted under the fill. */
export const inkWrap = (svg: string, width = 2.4, line = LINE) =>
  `<g stroke="${line}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round" paint-order="stroke">${svg}</g>`;

/* ------------------------------------------------------------------ */
/* buildRig                                                            */
/* ------------------------------------------------------------------ */

/**
 * Front-facing house rig from a character spec, lit from `opts.light` (default screen-left).
 * Pure and deterministic; clip-path ids are fixed per (rig id, spec, light).
 */
export function buildRig(id: string, name: string, spec: CharacterSpec, opts?: RigLight): Rig {
  const light: 1 | -1 = opts?.light === 1 ? 1 : -1;
  const rim = opts?.rim && HEX.test(opts.rim) ? opts.rim : undefined;
  const build = clampBuild(spec?.build);
  const g = houseGeometry(build);
  const J = { ...g.joints };
  const W = build.width;
  const Hh = build.height;
  const k = g.head.r / 23;
  const lk = build.limb;
  const uid = `k${hash(`${id}|${light}|${rim ?? ""}|${JSON.stringify(spec ?? {})}`)}`;

  const skin = hex(spec?.skin, "#EDB98F");
  const hairC = hex(spec?.hair?.color, "#3B2418");
  const topC = hex(spec?.top?.color, "#3F7CAC");
  const trim = hex(spec?.top?.trim, "#F4E8D0");
  const botC = hex(spec?.bottom?.color, "#33405E");
  const shoeC = hex(spec?.shoes, "#3A2A2E");
  const eyeC = hex(spec?.eye, "#4A3024");
  const line = LINE;
  const sLine = skinLineOf(skin);
  const sShade = skinShade(skin);
  const o = `stroke="${line}" stroke-width="1.2" stroke-linejoin="round"`;
  const lit = (c: string, sd: number, kk = 0.16) => (sd === light ? c : dark(c, kk));
  const T = spec?.top?.style ?? "tee";
  const bottom = spec?.bottom?.style ?? "trousers";
  const hairStyle = spec?.hair?.style && HAIR[spec.hair.style] ? spec.hair.style : "short";
  const HS = HAIR[hairStyle];

  const parts: RigPart[] = [];
  const add = (p: RigPart) => parts.push(p);
  /** Body drawings are authored on the nominal build; this fits them to the actual one. */
  const body = (inner: string) => (W === 1 && Hh === 1 ? inner : `<g transform="scale(${n(W)},${n(Hh)})">${inner}</g>`);
  const onHead = (inner: string) => `<g transform="translate(0,${n(g.head.cy)}) scale(${n(k)})">${inner}</g>`;

  /* Back hair and hood */
  if (HS.back) {
    add({ id: "hair.back", bone: "head", z: 5, svg: onHead(`<path d="${HS.back}" fill="${dark(hairC, 0.18)}" ${o}/>`), shift: [{ channel: "turn", x: n(-2.625 * k) }] });
  }
  if (HS.hang) {
    const [a, b] = HS.hang;
    J["hair.1"] = { x: n(a[0] * k), y: n(g.head.cy + a[1] * k) };
    J["hair.2"] = { x: n(b[0] * k), y: n(g.head.cy + b[1] * k) };
    const segs = HS.hang.map((h) => ({ d: capsule(...h), c: dark(hairC, 0.1), l: line }));
    segs.forEach((s, i) =>
      add({
        id: i ? "hair.tip" : "hair.hang",
        bone: i ? "hair.2" : "hair.1",
        z: 4 + i * 0.1,
        chain: "hair",
        outline: onHead(outlinePath(s.d, s.l)),
        svg: onHead(fillPath(s.d, s.c)),
      }),
    );
  }
  if (T === "hoodie") add({ id: "hood", bone: "neck", z: 8, svg: body(`<path d="M-18,-146 C-25,-171 25,-171 18,-146 Z" fill="${dark(topC, 0.2)}" ${o}/>`) });

  /* Legs and shoes */
  const bare = bottom === "skirt" || bottom === "shorts" || T === "dress";
  (["L", "R"] as const).forEach((s, i) => {
    const sd = s === "L" ? -1 : 1;
    const hp = g.thigh[s];
    const kn = J[`leg.${s}.lower`];
    const ft = J[`foot.${s}`];
    const thighC = lit(bottom === "skirt" || T === "dress" ? skin : botC, sd);
    const thighL = bottom === "skirt" || T === "dress" ? sLine : line;
    const shinC = lit(bare ? skin : botC, sd, 0.2);
    const shinL = bare ? sLine : line;
    const thigh = capsule(hp.x, hp.y, 9 * lk, kn.x, kn.y, 7 * lk);
    const shin = capsule(kn.x, kn.y, 7 * lk, ft.x, ft.y, 5.6 * lk);
    const z = 10 + i;
    add({ id: `thigh.${s}`, bone: `leg.${s}.upper`, z, chain: `leg.${s}`, outline: outlinePath(thigh, thighL), svg: fillPath(thigh, thighC) });
    add({ id: `shin.${s}`, bone: `leg.${s}.lower`, z: z + 0.1, chain: `leg.${s}`, outline: outlinePath(shin, shinL), svg: fillPath(shin, shinC) });
    const shoe = (sd: number) =>
      `<g transform="translate(${n(ft.x)},0)"><path d="M${-6.4 * sd},-10.4 C${-8.8 * sd},-3.2 ${-8.8 * sd},0 ${-5.6 * sd},0 L${12 * sd},0 C${15.2 * sd},-1.6 ${12 * sd},-7.2 ${5.6 * sd},-7.6 L${4 * sd},-11.2 Z" fill="${shoeC}" ${o}/>` +
      `<path d="M${-0.8 * sd},-6 Q${4.8 * sd},-6.8 ${9.6 * sd},-4.4" stroke="${rim ?? lite(shoeC, 0.35)}" stroke-width="1.4" fill="none" stroke-linecap="round" opacity=".8"/></g>`;
    // Turned, both shoes point the way the figure faces: the near one swaps its drawing.
    add({ id: `shoe.${s}`, bone: `foot.${s}`, z: z + 0.2, svg: shoe(sd), variants: [{ channel: sd === -1 ? YAW_R : YAW_L, svg: shoe(-sd) }] });
  });

  /* Pelvis or skirt */
  if (T !== "dress") {
    if (bottom === "skirt") {
      const pleats = `<path d="M-6,-98 L-12,-48 M8,-98 L14,-48" stroke="#2A1740" stroke-width="2.4" opacity=".16" fill="none"/>`;
      const svg = body(cel({ id: `${uid}sk`, d: SKIRT, fill: botC, light, k: 7, inner: pleats, rim }));
      add({ id: "skirt", bone: "hips", z: 21, svg, variants: turnedVariants(svg, YAW.hipScale, YAW.bodyShift) });
    } else {
      const svg = body(`<path d="${bottom === "shorts" ? SHORTS : PELVIS}" fill="${botC}" ${o}/>`);
      add({ id: "pelvis", bone: "hips", z: 20, svg, variants: turnedVariants(svg, YAW.hipScale, YAW.bodyShift) });
    }
  }

  /* Neck and torso */
  add({ id: "neck", bone: "neck", z: 28, svg: body(`<path d="${capsule(0, -144, 7.4, 0, -158, 7.2)}" fill="${sShade}" stroke="${sLine}" stroke-width="1.2"/>`) });
  let inner = "";
  let over = "";
  if (T === "tee" || T === "dress") inner = `<path d="M-8.5,-153 Q0,-139.5 8.5,-153 Z" fill="${sShade}" stroke="${line}" stroke-width="1"/>`;
  if (T === "dress" && spec?.top?.trim) inner += `<path d="M-19,-101 Q0,-97 19,-101 L19,-96 Q0,-92 -19,-96 Z" fill="${trim}" stroke="${line}" stroke-width=".8"/>`;
  if (T === "sweater")
    inner = `<path d="M-9,-151.5 Q0,-142 9,-151.5" fill="none" stroke="${dark(topC, 0.16)}" stroke-width="3.4"/><rect x="-24" y="-87" width="48" height="8" fill="${dark(topC, 0.14)}"/><path d="M-24,-87 H24" stroke="${line}" stroke-width=".8" opacity=".6"/>`;
  if (T === "shirt") {
    inner =
      `<path d="M0,-146 V-80" stroke="${line}" stroke-width=".9" opacity=".7"/>` +
      [0, 1, 2, 3].map((i) => `<circle cx="0" cy="${-134 + i * 14}" r="1.25" fill="${lite(topC, 0.5)}" stroke="${line}" stroke-width=".5"/>`).join("") +
      `<path d="M-16,-124 h7 v6 h-7 Z" fill="${dark(topC, 0.08)}" stroke="${line}" stroke-width=".8"/>`;
    const col = spec?.top?.trim ? trim : lite(topC, 0.2);
    over = `<path d="M-9.5,-153 L-0.5,-143.5 L-8.5,-139 Z M9.5,-153 L0.5,-143.5 L8.5,-139 Z" fill="${col}" ${o}/>`;
  }
  if (T === "hoodie") {
    inner =
      `<path d="M-8,-153 Q0,-141 8,-153 Z" fill="${sShade}" stroke="${line}" stroke-width="1"/><path d="M-12.5,-83 L-10.5,-101 Q0,-104.5 10.5,-101 L12.5,-83 Z" fill="${dark(topC, 0.1)}" stroke="${line}" stroke-width=".9"/><rect x="-24" y="-86.5" width="48" height="8" fill="${dark(topC, 0.16)}"/>` +
      `<path d="M-4.5,-144 L-5.5,-124 M4.5,-144 L5.5,-126" stroke="${trim}" stroke-width="1.5" stroke-linecap="round"/>`;
    over = `<path d="M-10,-152.5 Q-7,-142 0,-140.5 Q7,-142 10,-152.5" fill="none" stroke="${dark(topC, 0.12)}" stroke-width="3" stroke-linecap="round"/>`;
  }
  if (T === "jacket" || T === "coat") {
    const hem = T === "coat" ? -58 : -79;
    inner =
      `<path d="M-7.5,-153 L-9.5,${hem} L9.5,${hem} L7.5,-153 Z" fill="${trim}" stroke="${line}" stroke-width="1"/><path d="M0,-142 V${hem - 1}" stroke="${line}" stroke-width=".7" opacity=".45"/>` +
      `<path d="M-8.5,-153.5 L-19.5,-138 L-13.5,-136 L-16.5,-129.5 L-2.5,-110 L-5.5,-134 Z" fill="${lite(topC, 0.12)}" stroke="${line}" stroke-width="1" stroke-linejoin="round"/>` +
      `<path d="M8.5,-153.5 L19.5,-138 L13.5,-136 L16.5,-129.5 L2.5,-110 L5.5,-134 Z" fill="${dark(topC, 0.16)}" stroke="${line}" stroke-width="1" stroke-linejoin="round"/>` +
      `<path d="M-2.5,-110 L-4,${hem} M2.5,-110 L4,${hem}" stroke="${line}" stroke-width="1"/><path d="M-16,-97 h8 M8,-97 h8" stroke="${line}" stroke-width="1" opacity=".7"/><circle cx="5.5" cy="-103" r="1.3" fill="${lite(topC, 0.45)}" stroke="${line}" stroke-width=".5"/>` +
      (T === "coat" ? `<circle cx="5.5" cy="-86" r="1.3" fill="${lite(topC, 0.45)}" stroke="${line}" stroke-width=".5"/><path d="M-17,-74 h8 M9,-74 h8" stroke="${line}" stroke-width="1" opacity=".7"/>` : "");
    over = `<path d="M-8.5,-153 L-1,-144.5 L-7,-141 Z M8.5,-153 L1,-144.5 L7,-141 Z" fill="${lite(trim, 0.3)}" stroke="${line}" stroke-width="1" stroke-linejoin="round"/>`;
  }
  if (T === "apron") {
    inner = `<path d="M-8.5,-153 Q0,-140 8.5,-153 Z" fill="${sShade}" stroke="${line}" stroke-width="1"/><path d="M-9,-134 L9,-134 L15,-77 L-15,-77 Z" fill="${trim}" stroke="${line}" stroke-width="1" stroke-linejoin="round"/><path d="M-9,-134 L-13,-152 M9,-134 L13,-152" stroke="${trim}" stroke-width="2.6"/><path d="M-7,-104 h14 v10 h-14 Z" fill="${dark(trim, 0.1)}" stroke="${line}" stroke-width=".8"/>`;
  }
  const torsoD = T === "coat" ? COAT : T === "dress" ? DRESS : TORSO;
  const torsoSvg = body(cel({ id: `${uid}t`, d: torsoD, fill: topC, light, k: 6, inner, rim }) + over);
  add({ id: "torso", bone: "chest", z: 30, svg: torsoSvg, variants: turnedVariants(torsoSvg) });

  /* Head, face, front hair */
  const face: Omit<FaceSpec, "layer"> = {
    cx: 0,
    cy: g.head.cy,
    k,
    skin,
    hair: hairC,
    eye: eyeC,
    line,
    glasses: spec?.face?.glasses === "round" || spec?.face?.glasses === "square" ? spec.face.glasses : "none",
    beard: spec?.face?.beard === "stubble" || spec?.face?.beard === "full" ? spec.face.beard : "none",
    moustache: !!spec?.face?.moustache,
    brows: spec?.face?.brows !== false,
    light,
  };
  // The static drawing of a face part is its resting face (for bounds and plain renderers).
  const ears: FaceSpec = { ...face, layer: "ears" };
  const front: FaceSpec = { ...face, layer: "front" };
  add({ id: "ears", bone: "head", z: 39, svg: faceSvg(ears, {}, `${uid}r`), face: ears });
  add({ id: "head", bone: "head", z: 40, svg: onHead(headShade(`${uid}h`, skin, light, sLine, sShade)) });
  add({ id: "face", bone: "head", z: 41, svg: faceSvg(front, {}, `${uid}r`), face: front });
  let hairFront = "";
  if (HS.blobs) {
    hairFront =
      HS.blobs.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${line}" stroke="${line}" stroke-width="2.4"/>`).join("") +
      HS.blobs.map(([x, y, r], i) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${i < 2 ? dark(hairC, 0.14) : hairC}"/>`).join("") +
      `<path d="M-13,-31 Q-2,-38 10,-34" stroke="${lite(hairC, 0.3)}" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".7"/>`;
  } else if (HS.front) {
    hairFront =
      `<path d="${HS.front}" fill="${hairC}" ${o}/>` +
      (hairStyle === "cap"
        ? `<path d="M0,-45 C-6,-35 -9,-26 -10,-19 M0,-45 C6,-35 9,-26 10,-19" stroke="${dark(hairC, 0.25)}" stroke-width="1" fill="none"/><circle cx="0" cy="-45" r="1.9" fill="${dark(hairC, 0.1)}" ${o}/>`
        : "") +
      (HS.band ? `<path d="${HS.band}" fill="${hairStyle === "cap" ? lite(hairC, 0.16) : lite(hairC, 0.22)}" ${o}/>` : "") +
      (hairStyle === "cap" ? `<path d="M-21,-10 Q0,-4.5 21,-10 Q0,-1 -21,-10 Z" fill="#2A1740" opacity=".28"/><path d="M-18,-12 Q0,-8 18,-12" stroke="${dark(hairC, 0.3)}" stroke-width="1.2" fill="none" stroke-linecap="round" opacity=".7"/><path d="M-20,-18 Q0,-22.5 20,-18" stroke="${lite(hairC, 0.35)}" stroke-width="1.6" fill="none" stroke-linecap="round" opacity=".8"/>` : "") +
      `<path d="${hairStyle === "cap" || hairStyle === "beanie" ? "M-15,-32 Q-2,-38 11,-35" : HAIRLINE}" stroke="${lite(hairC, 0.3)}" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".7"/>`;
  }
  // Hair slides toward the back of a turned head; a hat turns with the head (it would show the scalp).
  const hat = hairStyle === "cap" || hairStyle === "beanie";
  if (hairFront) add({ id: "hair", bone: "head", z: 46, svg: onHead(hairFront), ...(hat ? {} : { shift: [{ channel: "turn", x: n(-1.65 * k) }] }) });

  /* Arms and hands */
  const short = spec?.top?.sleeve === "short";
  const cuffC = T === "jacket" || T === "coat" || T === "shirt" ? lite(trim, 0.2) : dark(topC, 0.16);
  (["L", "R"] as const).forEach((s, i) => {
    const sd = s === "L" ? -1 : 1;
    const sh = J[`arm.${s}.upper`];
    const el = J[`arm.${s}.lower`];
    const wr = J[`hand.${s}`];
    const z = 50 + i;
    const chain = `arm.${s}`;
    const skinArm = short || T === "dress";
    const c1 = lit(skinArm ? skin : topC, sd);
    const c2 = lit(skinArm ? skin : topC, sd, 0.2);
    const l1 = skinArm ? sLine : line;
    const up = capsule(sh.x, sh.y, 6.9 * lk, el.x, el.y, 5.7 * lk);
    const lo = capsule(el.x, el.y, 5.7 * lk, wr.x, wr.y, 4.7 * lk);
    add({ id: `upperarm.${s}`, bone: `arm.${s}.upper`, z, chain, outline: outlinePath(up, l1), svg: fillPath(up, c1) });
    add({ id: `forearm.${s}`, bone: `arm.${s}.lower`, z: z + 0.1, chain, outline: outlinePath(lo, l1), svg: fillPath(lo, c2) });
    if (T === "dress") {
      // Sleeveless: a small cap of the dress at the shoulder.
      const m = { x: sh.x + (el.x - sh.x) * 0.22, y: sh.y + (el.y - sh.y) * 0.22 };
      const cap = capsule(sh.x, sh.y, 7.4 * lk, m.x, m.y, 7 * lk);
      add({ id: `sleeve.${s}`, bone: `arm.${s}.upper`, z: z + 0.2, chain, outline: outlinePath(cap, line), svg: fillPath(cap, lit(topC, sd)) });
    } else if (short) {
      const m = { x: sh.x + (el.x - sh.x) * 0.52, y: sh.y + (el.y - sh.y) * 0.52 };
      const cap = capsule(sh.x, sh.y, 7.5 * lk, m.x, m.y, 6.9 * lk);
      add({ id: `sleeve.${s}`, bone: `arm.${s}.upper`, z: z + 0.2, chain, outline: outlinePath(cap, line), svg: fillPath(cap, lit(topC, sd)) });
    } else {
      const c0 = { x: el.x + (wr.x - el.x) * 0.8, y: el.y + (wr.y - el.y) * 0.8 };
      const cuff = capsule(c0.x, c0.y, 5.2 * lk, wr.x, wr.y, 5.2 * lk);
      add({ id: `cuff.${s}`, bone: `arm.${s}.lower`, z: z + 0.2, chain, outline: outlinePath(cuff, line), svg: fillPath(cuff, cuffC) });
    }
    const ang = n((Math.atan2(wr.y - el.y, wr.x - el.x) * 180) / Math.PI);
    const hand = (kind: HandShape) =>
      `<g transform="translate(${n(wr.x)},${n(wr.y)}) rotate(${ang}) scale(${n(lk)})">${limbSvg(fingers(kind, sd).map((d) => ({ d, c: skin, l: sLine })))}</g>`;
    add({
      id: `hand.${s}`,
      bone: `hand.${s}`,
      z: 52 + i * 0.1,
      svg: hand("relaxed"),
      variants: (["open", "point", "fist"] as const).map((kind) => ({ channel: handChannel(s, kind), svg: hand(kind) })),
    });
  });

  /* Extras: sanitised, outlined, bound to their attach point (accessories on follow-through bones) */
  const extras = Array.isArray(spec?.extras) ? spec.extras.slice(0, 4) : [];
  const clean: (DrawnPart & { box: Box })[] = [];
  for (const e of extras) {
    if (!e || typeof e.svg !== "string" || !EXTRA_BONE[e.attach]) continue;
    let svg = sanitizeSvg(e.svg);
    let box = svgBox(svg);
    if (!svg || isEmpty(box)) continue;
    // Head things were drawn on the documented head (centre HOUSE.joints.head, radius 23); the kit's
    // head sits at g.head.cy and is taller above the centre, so map them onto it (headbands, hats).
    if (e.attach === "head") {
      const c0 = HOUSE.joints.head[1];
      const sy = k * HEAD_RISE;
      svg = `<g transform="translate(0 ${n(g.head.cy)}) scale(${n(k)} ${n(sy)}) translate(0 ${n(-c0)})">${svg}</g>`;
      box = { minX: box.minX * k, maxX: box.maxX * k, minY: g.head.cy + (box.minY - c0) * sy, maxY: g.head.cy + (box.maxY - c0) * sy };
    }
    // Worn things on the body follow the build's height (they were drawn on the documented joints).
    if (e.attach === "neck" || e.attach === "chest" || e.attach === "hips") {
      const dy = n(g.joints[e.attach].y - HOUSE.joints[e.attach][1]);
      if (Math.abs(dy) > 0.5) {
        svg = `<g transform="translate(0 ${dy})">${svg}</g>`;
        box = { ...box, minY: box.minY + dy, maxY: box.maxY + dy };
      }
    }
    // A thing in a hand is centred on the hand (drawings aimed at the wrist or forearm sat up the arm).
    if (e.attach === "handL" || e.attach === "handR") {
      const h = g.hand[e.attach === "handL" ? "L" : "R"];
      const dx = n(h.x - (box.minX + box.maxX) / 2);
      const dy = n(h.y - (box.minY + box.maxY) / 2);
      if (Math.hypot(dx, dy) > 5) {
        svg = `<g transform="translate(${dx} ${dy})">${svg}</g>`;
        box = { minX: box.minX + dx, maxX: box.maxX + dx, minY: box.minY + dy, maxY: box.maxY + dy };
      }
    }
    clean.push({ ...e, svg, box });
  }
  for (const att of ["head", "neck", "chest", "hips"] as const) {
    const mine = clean.filter((e) => e.attach === att);
    if (!mine.length) continue;
    const u = mine.reduce((b, e) => unionBox(b, e.box), emptyBox());
    J[EXTRA_BONE[att]] = { x: n((u.minX + u.maxX) / 2), y: n(att === "head" ? u.maxY : u.minY) };
  }
  const usedIds = new Set(parts.map((p) => p.id));
  clean.forEach((e, i) => {
    let pid = `extra.${String(e.id || i).replace(/[^a-z0-9-]/gi, "").slice(0, 40) || i}`;
    while (usedIds.has(pid)) pid += "-x";
    usedIds.add(pid);
    const hand = e.attach === "handL" ? "L" : e.attach === "handR" ? "R" : null;
    add({
      id: pid,
      bone: EXTRA_BONE[e.attach],
      z: EXTRA_Z[e.attach][e.layer === "back" ? "back" : "front"],
      svg: inkWrap(e.svg),
      // A thing in a hand steps aside while that hand holds a prop.
      ...(hand ? { fade: stowChannel(hand) } : {}),
    });
  });

  /* Bounds at rest (with the open hands, the widest shape), anchors */
  let box = emptyBox();
  for (const p of parts) {
    box = unionBox(box, transformBox([1, 0, 0, 1, 0, 0], svgBox(p.outline ?? p.svg)));
    for (const v of p.variants ?? []) box = unionBox(box, svgBox(v.svg));
  }
  const headTop = g.head.cy + HS.top * k;
  box = unionBox(box, { minX: -27 * k, maxX: 27 * k, minY: headTop, maxY: g.head.cy + 27 * k });
  return {
    id,
    name,
    template: "biped",
    joints: J,
    parts,
    anchors: {
      handL: { bone: "hand.L", x: g.hand.L.x, y: g.hand.L.y },
      handR: { bone: "hand.R", x: g.hand.R.x, y: g.hand.R.y },
      mouth: { bone: "head", x: 0, y: n(g.head.cy + 13.6 * k) },
      top: { bone: "head", x: 0, y: n(headTop) },
    },
    bounds: { x: n(box.minX), y: n(box.minY), w: n(box.maxX - box.minX), h: n(box.maxY - box.minY) },
    palette: [skin, hairC, topC, botC, shoeC, trim],
    scale: KIT_SCALE,
  };
}

