/**
 * The casting sheet: a distinct look for every character, decided by code so it holds whichever
 * model draws. Drawings run in parallel and cannot see each other, so "differ from the others"
 * is settled here, deterministically from the cast list (order-independent), honouring what the
 * features state ("olive jacket" is olive and a jacket) and spreading the rest as far apart as
 * the palette allows. The drawing department is told the look and its answer is corrected to it.
 */
import type { CharacterSpec, HairStyle, TopStyle } from "@/engine/spec";
import { deltaE } from "./color";

/* ------------------------------ Palette ------------------------------ */

export interface Family {
  name: string;
  /** Canonical colour of the family. */
  hex: string;
  /** Words in a feature that pick this family. */
  words: string[];
}

/** Muted, dusty top colours. A drawn top within FAMILY_TOLERANCE of a family's hex belongs to it. */
export const FAMILIES: Family[] = [
  { name: "olive", hex: "#7A7A45", words: ["olive", "khaki", "moss", "army"] },
  { name: "dusty blue", hex: "#6E8CAB", words: ["dusty blue", "blue", "denim", "chambray", "cornflower", "sky"] },
  { name: "mustard", hex: "#C9A03A", words: ["mustard", "yellow", "ochre", "gold", "golden"] },
  { name: "terracotta", hex: "#B9623F", words: ["terracotta", "orange", "rust", "clay", "copper", "red"] },
  { name: "sage", hex: "#93A886", words: ["sage", "green", "mint", "pistachio"] },
  { name: "plum", hex: "#6E4766", words: ["plum", "purple", "violet", "aubergine", "mauve", "burgundy", "maroon"] },
  { name: "charcoal", hex: "#3E4044", words: ["charcoal", "black", "grey", "gray", "graphite", "dark"] },
  { name: "sand", hex: "#D2BC94", words: ["sand", "beige", "tan", "camel", "oat", "cream", "white", "linen"] },
  { name: "teal", hex: "#2F7C78", words: ["teal", "petrol", "turquoise", "emerald"] },
  { name: "rose-brown", hex: "#A5675F", words: ["rose-brown", "rose", "pink", "brick", "brown", "coral", "salmon"] },
  { name: "navy", hex: "#2F4260", words: ["navy", "indigo", "midnight"] },
];
export const FAMILY_TOLERANCE = 14;

export const HAIR_COLORS: { name: string; hex: string; words: string[] }[] = [
  { name: "black", hex: "#1F1B19", words: ["black", "jet"] },
  { name: "dark brown", hex: "#3B2A20", words: ["dark brown", "brunette", "dark"] },
  { name: "chestnut", hex: "#6B3F26", words: ["chestnut", "brown"] },
  { name: "auburn", hex: "#8E3F24", words: ["auburn", "red", "ginger", "copper"] },
  { name: "blonde", hex: "#C9A465", words: ["blonde", "blond", "fair", "golden"] },
  { name: "grey", hex: "#A7A39B", words: ["grey", "gray", "silver", "salt"] },
  { name: "white", hex: "#DCD7CC", words: ["white"] },
];
const HAIR_TOLERANCE = 18;

const HAIR_WORDS: [RegExp, HairStyle][] = [
  [/\bside[- ]?part/, "side-part"],
  [/\bcurl(y|s)\b/, "curly"],
  [/\bafro\b/, "afro"],
  [/\bbob\b/, "bob"],
  [/\bbun\b|\btop[- ]?knot\b/, "bun"],
  [/\bpony ?tail\b|\bbraids?\b/, "ponytail"],
  [/\blong hair\b/, "long"],
  [/\bshort hair\b|\bbuzz\b|\bcrew ?cut\b/, "short"],
  [/\bbeanie\b|\bwool(ly)? hat\b/, "beanie"],
  [/\bcap\b/, "cap"],
  [/\bbald\b|\bshaved head\b/, "bald"],
];

const TOP_WORDS: [RegExp, TopStyle][] = [
  [/\bt-?shirt\b|\btee\b/, "tee"],
  [/\bhoodie\b|\bhooded\b/, "hoodie"],
  [/\bsweater\b|\bjumper\b|\bknit\b|\bturtleneck\b/, "sweater"],
  [/\bjacket\b|\bblazer\b|\bbomber\b|\bvest\b|\bwaistcoat\b|\bsuit\b|\bcardigan\b/, "jacket"],
  [/\bcoat\b|\btrench\b|\bparka\b|\blab coat\b|\bsmock\b/, "coat"],
  [/\bdress\b|\bgown\b/, "dress"],
  [/\bapron\b|\boveralls\b/, "apron"],
  [/\bshirt\b|\bblouse\b|\bpolo\b|\buniform\b/, "shirt"],
];

export type BuildName = "average" | "tall" | "short" | "stocky" | "slim";
export const BUILDS: Record<BuildName, CharacterSpec["build"]> = {
  average: { height: 1, width: 1, head: 1, limb: 1 },
  tall: { height: 1.13, width: 0.96, head: 0.97, limb: 1 },
  short: { height: 0.9, width: 1.02, head: 1.05, limb: 0.98 },
  stocky: { height: 1.02, width: 1.17, head: 1.02, limb: 1.1 },
  slim: { height: 1.06, width: 0.88, head: 0.98, limb: 0.92 },
};
const BUILD_WORDS: [RegExp, BuildName][] = [
  [/\btall\b|\blanky\b|\blong[- ]legged\b/, "tall"],
  [/\bshort\b(?! hair)(?! sleeves?)|\bsmall\b|\bpetite\b|\btiny\b|\blittle\b/, "short"],
  [/\bstocky\b|\bbroad\b|\bbig\b|\bburly\b|\bsturdy\b/, "stocky"],
  [/\bslim\b|\bthin\b|\bslender\b|\bwiry\b/, "slim"],
];

/* ------------------------------- Looks ------------------------------- */

export interface Look {
  family: string;
  topHex: string;
  topStyle: TopStyle;
  hairStyle: HairStyle;
  hairColor: string;
  hairHex: string;
  build: BuildName;
  glasses?: "round" | "square";
  beard?: "stubble" | "full";
}

export interface CastingInput {
  id: string;
  name: string;
  kind: string;
  features: string[];
}

/** Small stable hash for tie-breaks, so equal choices still differ from cast to cast. */
function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const wordIn = (text: string, word: string) => new RegExp(`(^|[^a-z])${word.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")}([^a-z]|$)`).test(text);

/** What the features state about the look; everything else is left to the casting. */
export function statedLook(features: string[]): Partial<Look> & { familyStated?: boolean; avoid?: string[] } {
  const out: Partial<Look> & { familyStated?: boolean; avoid?: string[] } = {};
  for (const raw of features) {
    const f = raw.toLowerCase();
    const top = TOP_WORDS.find(([re]) => re.test(f))?.[1];
    const isHair = /\bhair\b|\bcurl|\bafro\b|\bbob\b|\bbun\b|\bpony|\bbraid|\bbald\b/.test(f);
    if (!top && !isHair) {
      // A coloured accessory ("orange scarf") should not melt into the top: avoid its family.
      const fam = FAMILIES.find((fm) => fm.words.some((w) => wordIn(f, w)));
      if (fam) out.avoid = [...(out.avoid ?? []), fam.name];
    }
    if (top && !out.topStyle) {
      out.topStyle = top;
      // The colour of the garment ("olive jacket"), longest family word first ("dusty blue" before "blue").
      const fam = FAMILIES.flatMap((fm) => fm.words.map((w) => ({ fm, w }))).sort((a, b) => b.w.length - a.w.length).find(({ w }) => wordIn(f, w));
      if (fam && !out.family) {
        out.family = fam.fm.name;
        out.topHex = fam.fm.hex;
        out.familyStated = true;
      }
    }
    if (isHair || HAIR_WORDS.some(([re]) => re.test(f))) {
      const style = HAIR_WORDS.find(([re]) => re.test(f))?.[1];
      if (style && !out.hairStyle) out.hairStyle = style;
      const col = HAIR_COLORS.flatMap((c) => c.words.map((w) => ({ c, w }))).sort((a, b) => b.w.length - a.w.length).find(({ w }) => wordIn(f, w));
      if (col && isHair && !out.hairColor) {
        out.hairColor = col.c.name;
        out.hairHex = col.c.hex;
      }
    }
    const build = BUILD_WORDS.find(([re]) => re.test(f))?.[1];
    if (build && !out.build && !top) out.build = build;
    if (/\bround (glasses|spectacles)\b/.test(f)) out.glasses = "round";
    else if (/\b(square|thick|horn[- ]rimmed) (glasses|frames)\b/.test(f)) out.glasses = "square";
    else if (/\bglasses\b|\bspectacles\b/.test(f) && !out.glasses) out.glasses = "round";
    if (/\bstubble\b/.test(f)) out.beard = "stubble";
    else if (/\bbeard(ed)?\b/.test(f)) out.beard = "full";
    // The kit draws the beard in the hair colour: "white beard" means white hair too.
    if (/\bbeard|\bstubble|\bmoustache/.test(f) && !out.hairColor) {
      const col = HAIR_COLORS.flatMap((c) => c.words.map((w) => ({ c, w }))).sort((a, b) => b.w.length - a.w.length).find(({ w }) => wordIn(f, w));
      if (col) {
        out.hairColor = col.c.name;
        out.hairHex = col.c.hex;
      }
    }
  }
  return out;
}

/** Top styles the casting chooses from when the features do not say (dress and apron only when stated). */
const TOP_CHOICES: TopStyle[] = ["jacket", "sweater", "hoodie", "shirt", "coat", "tee"];
const HAIR_CHOICES: HairStyle[] = ["curly", "short", "bob", "ponytail", "afro", "side-part", "bun", "long", "beanie", "cap"];
const BUILD_CHOICES: BuildName[] = ["average", "tall", "short", "slim", "stocky"];

function leastUsed<T>(choices: T[], used: T[], seed: number): T {
  const count = (c: T) => used.filter((u) => u === c).length;
  const rotated = choices.map((_, i) => choices[(i + seed) % choices.length]);
  return rotated.reduce((best, c) => (count(c) < count(best) ? c : best), rotated[0]);
}

/**
 * Assigns a look to every character in the cast. Order-independent (sorted by id), deterministic,
 * honours stated features, and spreads unstated top colours by maximising the smallest distance
 * to the families already taken.
 */
export function castLooks(cast: CastingInput[]): Map<string, Look> {
  const chars = cast.filter((c) => c.kind === "character").sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const stated = new Map(chars.map((c) => [c.id, statedLook(c.features)]));
  const takenFamilies: string[] = [];
  for (const c of chars) {
    const s = stated.get(c.id)!;
    if (s.family) takenFamilies.push(s.family);
  }
  const familyOf = (name: string) => FAMILIES.find((f) => f.name === name)!;
  const looks = new Map<string, Look>();
  const tops: TopStyle[] = [];
  const hairs: HairStyle[] = [];
  const hairCols: string[] = [];
  const builds: BuildName[] = [];
  for (const c of chars) {
    const s = stated.get(c.id)!;
    if (s.topStyle) tops.push(s.topStyle);
    if (s.hairStyle) hairs.push(s.hairStyle);
    if (s.hairColor) hairCols.push(s.hairColor);
    if (s.build) builds.push(s.build);
  }
  for (const c of chars) {
    const s = stated.get(c.id)!;
    const seed = hash(c.id);
    let family = s.family;
    if (!family) {
      const free = FAMILIES.filter((f) => !takenFamilies.includes(f.name) && !(s.avoid ?? []).includes(f.name));
      const pool = free.length ? free : FAMILIES;
      const score = (f: Family) => (takenFamilies.length ? Math.min(...takenFamilies.map((t) => deltaE(f.hex, familyOf(t).hex))) : 0);
      // Best spread first; the hash breaks ties (and picks the first family for a cast of one).
      const ranked = pool.map((f, i) => ({ f, s: score(f), k: (i + seed) % pool.length })).sort((a, b) => b.s - a.s || a.k - b.k);
      family = ranked[0].f.name;
      takenFamilies.push(family);
    }
    const topStyle = s.topStyle ?? leastUsed(TOP_CHOICES, tops, seed);
    if (!s.topStyle) tops.push(topStyle);
    const hairStyle = s.hairStyle ?? leastUsed(HAIR_CHOICES, hairs, seed >>> 3);
    if (!s.hairStyle) hairs.push(hairStyle);
    const hairColor = s.hairColor ?? leastUsed(HAIR_COLORS.map((h) => h.name).slice(0, 6), hairCols, seed >>> 5);
    if (!s.hairColor) hairCols.push(hairColor);
    const build = s.build ?? leastUsed(BUILD_CHOICES, builds, seed >>> 7);
    if (!s.build) builds.push(build);
    looks.set(c.id, {
      family,
      topHex: familyOf(family).hex,
      topStyle,
      hairStyle,
      hairColor,
      hairHex: HAIR_COLORS.find((h) => h.name === hairColor)!.hex,
      build,
      ...(s.glasses ? { glasses: s.glasses } : {}),
      ...(s.beard ? { beard: s.beard } : {}),
    });
  }
  return looks;
}

/** One plain line for the drawing prompt. */
export function describeLook(look: Look): string {
  const hair = look.hairStyle === "bald" ? "bald" : look.hairStyle === "cap" || look.hairStyle === "beanie" ? `a ${look.hairStyle} over ${look.hairColor} hair` : `${look.hairColor} ${look.hairStyle} hair`;
  return [
    `top: a ${look.family} ${look.topStyle}, top.style "${look.topStyle}", top.color ${look.topHex} (stay within this colour family)`,
    `hair: ${hair}, hair.style "${look.hairStyle}", hair.color ${look.hairHex}`,
    `build: ${look.build}`,
    look.glasses ? `glasses: ${look.glasses}` : "",
    look.beard ? `beard: ${look.beard}` : "",
  ]
    .filter(Boolean)
    .join("; ");
}

/** A short feature naming the top, e.g. "olive jacket". */
export const topFeature = (look: Look) => `${look.family} ${look.topStyle}`;

/**
 * Checks a drawn spec against its look and overrides what the model ignored.
 * Returns the corrected spec and what was corrected (for the record; not a model error).
 */
export function applyLook(spec: CharacterSpec, look: Look): { spec: CharacterSpec; fixes: string[] } {
  const fixes: string[] = [];
  const out: CharacterSpec = structuredClone(spec);
  if (out.top.style !== look.topStyle) {
    fixes.push(`top.style ${out.top.style} -> ${look.topStyle}`);
    out.top.style = look.topStyle;
  }
  if (deltaE(out.top.color, look.topHex) > FAMILY_TOLERANCE) {
    fixes.push(`top.color ${out.top.color} -> ${look.topHex} (${look.family})`);
    out.top.color = look.topHex;
  }
  // A dress reads as one garment: the skirt matches it.
  if (look.topStyle === "dress" && out.bottom.style !== "skirt") out.bottom = { style: "skirt", color: out.top.color };
  if (out.hair.style !== look.hairStyle) {
    fixes.push(`hair.style ${out.hair.style} -> ${look.hairStyle}`);
    out.hair.style = look.hairStyle;
  }
  if (deltaE(out.hair.color, look.hairHex) > HAIR_TOLERANCE) {
    fixes.push(`hair.color ${out.hair.color} -> ${look.hairHex} (${look.hairColor})`);
    out.hair.color = look.hairHex;
  }
  const b = BUILDS[look.build];
  if (Object.keys(b).some((k) => Math.abs(out.build[k as keyof typeof b] - b[k as keyof typeof b]) > 0.04)) {
    fixes.push(`build -> ${look.build}`);
    out.build = { ...b };
  }
  if (look.glasses && out.face.glasses !== look.glasses) {
    fixes.push(`glasses -> ${look.glasses}`);
    out.face.glasses = look.glasses;
  }
  if (look.beard && out.face.beard !== look.beard) {
    fixes.push(`beard -> ${look.beard}`);
    out.face.beard = look.beard;
  }
  // Trousers or skirt must not melt into the top.
  if (look.topStyle !== "dress" && deltaE(out.bottom.color, out.top.color) < 12) {
    const dark = FAMILIES.find((f) => f.name === "charcoal")!.hex;
    const fallback = deltaE(dark, out.top.color) < 20 ? "#5B5347" : dark;
    fixes.push(`bottom.color ${out.bottom.color} -> ${fallback} (too close to the top)`);
    out.bottom.color = fallback;
  }
  if (out.top.trim && deltaE(out.top.trim, out.top.color) < 4) {
    delete out.top.trim;
  }
  return { spec: out, fixes };
}

/** The family a colour belongs to, or null (for the measurements in the evidence run). */
export function familyOfHex(hex: string): string | null {
  const best = FAMILIES.map((f) => ({ f, d: deltaE(hex, f.hex) })).sort((a, b) => a.d - b.d)[0];
  return best.d <= FAMILY_TOLERANCE ? best.f.name : null;
}
