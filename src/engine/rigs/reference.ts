import type { Prop, Rig, Vec2 } from "../types";

/**
 * Reference biped: a flat vector character built from simple primitives.
 * Drawn facing +x in a 3/4 side view, character space (origin at ground centre, y-down).
 * Palette order: [skin, hair, shirt, pants, accent].
 */

export const REFERENCE_PALETTE = ["#F3C9A5", "#2F2D4E", "#F2A03D", "#3E5C8A", "#E8695B"];
export const ALT_PALETTE = ["#9C6B4E", "#1F1B2E", "#5FB49C", "#6B4E71", "#F4D35E"];

/** Darken a #rrggbb colour by a factor (0..1). Shading is derived from the palette, never new hues. */
export function shade(hex: string, f = 0.16): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => Math.round(((n >> s) & 255) * (1 - f));
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, "0")).join("")}`;
}

/** Mix two #rrggbb colours (w = 0 gives a). */
export function mix(a: string, b: string, w: number): string {
  const na = parseInt(a.slice(1), 16);
  const nb = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(((na >> s) & 255) * (1 - w) + ((nb >> s) & 255) * w);
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, "0")).join("")}`;
}

/** Mix a colour toward white (for blush). */
export function tint(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => Math.round(((n >> s) & 255) + (255 - ((n >> s) & 255)) * f);
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, "0")).join("")}`;
}

const f = (v: number) => Math.round(v * 100) / 100;

/** Tapered capsule between two points with end radii r1, r2 (one closed path). */
export function capsule(a: Vec2, b: Vec2, r1: number, r2: number, fill: string): string {
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  const nx = Math.cos(ang - Math.PI / 2);
  const ny = Math.sin(ang - Math.PI / 2);
  const p1 = { x: a.x + nx * r1, y: a.y + ny * r1 };
  const p2 = { x: b.x + nx * r2, y: b.y + ny * r2 };
  const p3 = { x: b.x - nx * r2, y: b.y - ny * r2 };
  const p4 = { x: a.x - nx * r1, y: a.y - ny * r1 };
  return (
    `<path fill="${fill}" d="M${f(p1.x)} ${f(p1.y)} L${f(p2.x)} ${f(p2.y)} ` +
    `A${r2} ${r2} 0 0 1 ${f(p3.x)} ${f(p3.y)} L${f(p4.x)} ${f(p4.y)} ` +
    `A${r1} ${r1} 0 0 1 ${f(p1.x)} ${f(p1.y)} Z"/>`
  );
}

const circle = (cx: number, cy: number, r: number, fill: string) =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>`;
const rect = (x: number, y: number, w: number, h: number, rx: number, fill: string) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"/>`;
const ellipse = (cx: number, cy: number, rx: number, ry: number, fill: string) =>
  `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}"/>`;

export const REFERENCE_JOINTS: Record<string, Vec2> = {
  root: { x: 0, y: 0 },
  hips: { x: 0, y: -150 },
  spine: { x: 0, y: -160 },
  chest: { x: 0, y: -208 },
  neck: { x: 3, y: -262 },
  head: { x: 4, y: -276 },
  "arm.L.upper": { x: 4, y: -250 },
  "arm.L.lower": { x: 4, y: -195 },
  "hand.L": { x: 4, y: -146 },
  "arm.R.upper": { x: -8, y: -250 },
  "arm.R.lower": { x: -8, y: -195 },
  "hand.R": { x: -8, y: -146 },
  "leg.L.upper": { x: 10, y: -148 },
  "leg.L.lower": { x: 10, y: -78 },
  "foot.L": { x: 10, y: -12 },
  "leg.R.upper": { x: -10, y: -148 },
  "leg.R.lower": { x: -10, y: -78 },
  "foot.R": { x: -10, y: -12 },
  "hair.1": { x: -38, y: -340 },
  "hair.2": { x: -52, y: -308 },
};

export function makeReferenceRig(palette: string[] = REFERENCE_PALETTE, id = "ref", name = "Reference"): Rig {
  const [skin, hair, shirt, pants, accent] = palette;
  const J = REFERENCE_JOINTS;
  const skinFar = shade(skin);
  const cheek = mix(skin, accent, 0.35);
  const mouthCol = mix(accent, hair, 0.45);

  const leg = (side: "L" | "R", far: boolean) => {
    const up = J[`leg.${side}.upper`];
    const kn = J[`leg.${side}.lower`];
    const an = J[`foot.${side}`];
    const p = far ? shade(pants) : pants;
    const shoe = far ? shade(accent) : accent;
    const z = far ? 20 : 25;
    return [
      { id: `thigh.${side}`, bone: `leg.${side}.upper`, z, svg: capsule({ x: up.x, y: up.y - 4 }, kn, 15, 12.5, p) },
      { id: `shin.${side}`, bone: `leg.${side}.lower`, z: z + 1, svg: capsule(kn, { x: an.x, y: an.y - 4 }, 12.5, 10, p) },
      {
        id: `shoe.${side}`,
        bone: `foot.${side}`,
        z: z + 2,
        svg: rect(an.x - 13, an.y - 9, 40, 21, 10.5, shoe) + rect(an.x - 13, an.y + 6, 40, 6, 3, shade(shoe, 0.22)),
      },
    ];
  };

  const parts: Rig["parts"] = [
    // Far arm (behind the body), forearm and hand drawn as one part.
    {
      id: "upperarm.R",
      bone: "arm.R.upper",
      z: 10,
      svg: capsule(J["arm.R.upper"], J["arm.R.lower"], 12, 10, shade(shirt)),
    },
    {
      id: "forearm.R",
      bone: "arm.R.lower",
      z: 11,
      svg: capsule(J["arm.R.lower"], { x: -8, y: -150 }, 8.5, 7.5, skinFar) + circle(-8, -137, 11, skinFar),
    },
    ...leg("R", true),
    ...leg("L", false),
    { id: "pelvis", bone: "hips", z: 30, svg: rect(-30, -174, 60, 40, 18, pants) },
    {
      id: "torso",
      bone: "chest",
      z: 40,
      svg: rect(-35, -270, 70, 124, 30, shirt),
    },
    { id: "neck", bone: "neck", z: 38, svg: rect(-7, -284, 20, 32, 9, skinFar) },
    {
      id: "ponytail",
      bone: "hair.1",
      z: 46,
      svg: capsule(J["hair.1"], J["hair.2"], 15, 12, hair),
    },
    {
      id: "ponytail.tip",
      bone: "hair.2",
      z: 45,
      svg: capsule(J["hair.2"], { x: -60, y: -276 }, 13, 6, hair),
    },
    {
      id: "head",
      bone: "head",
      z: 50,
      svg:
        circle(-6, -322, 11, skinFar) +
        circle(6, -326, 52, skin) +
        circle(57, -316, 7, skinFar) +
        circle(30, -304, 8, cheek),
    },
    {
      id: "hair",
      bone: "head",
      z: 52,
      svg:
        `<path fill="${hair}" d="M-48 -306 C-56 -350 -30 -386 10 -384 C44 -383 64 -362 62 -336 ` +
        `C48 -354 26 -356 12 -348 C2 -342 -8 -342 -14 -334 C-24 -324 -28 -312 -30 -298 C-38 -298 -44 -300 -48 -306 Z"/>`,
    },
    {
      id: "eyes",
      bone: "head",
      z: 54,
      svg: ellipse(30, -326, 4.6, 6.6, hair) + ellipse(49, -325, 4, 6.2, hair),
      alt: { channel: "blink", svg: rect(25, -325, 10, 3.4, 1.7, hair) + rect(45, -324, 8.5, 3.4, 1.7, hair) },
    },
    {
      id: "mouth",
      bone: "head",
      z: 54,
      svg: `<path fill="${mouthCol}" d="M33 -302 Q42 -292 51 -303 Q42 -297 33 -302 Z"/>`,
      alt: { channel: "mouth", svg: ellipse(42, -299, 6, 6.5, mouthCol) },
    },
    // Near arm (in front of everything).
    {
      id: "upperarm.L",
      bone: "arm.L.upper",
      z: 70,
      svg: capsule(J["arm.L.upper"], J["arm.L.lower"], 12.5, 10.5, shirt),
    },
    {
      id: "forearm.L",
      bone: "arm.L.lower",
      z: 71,
      svg: capsule(J["arm.L.lower"], { x: 4, y: -150 }, 9, 7.5, skin),
    },
    { id: "hand.L", bone: "hand.L", z: 72, svg: circle(4, -137, 11.5, skin) },
  ];

  return {
    id,
    name,
    template: "biped",
    joints: { ...J },
    parts,
    anchors: {
      handL: { bone: "hand.L", x: 4, y: -128 },
      handR: { bone: "arm.R.lower", x: -8, y: -128 },
      mouth: { bone: "head", x: 42, y: -300 },
      top: { bone: "head", x: 6, y: -384 },
    },
    bounds: { x: -76, y: -386, w: 146, h: 386 },
    palette: [...palette],
  };
}

export const referenceRig: Rig = makeReferenceRig();
export const altRig: Rig = makeReferenceRig(ALT_PALETTE, "ref-alt", "Reference (alt palette)");

/** A gift box; its grip point (where the palm supports it) is the origin. */
export function makeGiftProp(palette: string[] = REFERENCE_PALETTE): Prop {
  const [, , shirt, , accent] = palette;
  return {
    id: "gift",
    name: "Gift box",
    svg:
      rect(-25, -48, 50, 44, 6, accent) +
      rect(-29, -56, 58, 14, 5, shade(accent, 0.12)) +
      rect(-5, -56, 10, 52, 2, shirt) +
      circle(-9, -62, 8, shirt) +
      circle(9, -62, 8, shirt),
    bounds: { x: -29, y: -70, w: 58, h: 66 },
  };
}

export const giftProp: Prop = makeGiftProp();
