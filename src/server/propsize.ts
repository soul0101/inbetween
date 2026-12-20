/**
 * Prop sizing by code: the model says how big the thing is in real life; the scale makes it that
 * size next to a 170 cm person drawn HOUSE.height units tall, clamped to sane sizes for things held
 * in a hand, things that sit on a table and things that stand on the floor.
 */
import { HOUSE, type PropSpec } from "@/engine/spec";
import { PROP_SCALE, clamp } from "./validate";

export type PropUse = "hand" | "table" | "floor";
export const PERSON_CM = 170;
/** Real size of the drawing's longer side, in cm, per use. */
export const PROP_CM: Record<PropUse, { min: number; max: number; fallback: number }> = {
  hand: { min: 24, max: 48, fallback: 28 },
  table: { min: 10, max: 80, fallback: 40 },
  floor: { min: 40, max: 200, fallback: 90 },
};

const USE_SYN: Record<string, PropUse> = {
  hand: "hand", held: "hand", handheld: "hand", "hand-held": "hand", carried: "hand", hold: "hand",
  table: "table", tabletop: "table", desk: "table", desktop: "table",
  floor: "floor", ground: "floor", standing: "floor", stands: "floor",
};

export function propUse(v: unknown, hasGrip: boolean): PropUse {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "";
  return USE_SYN[s] ?? (hasGrip ? "hand" : "floor");
}

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Things held in a hand are drawn larger than life, as in any flat explainer film, so a phone or
 * a mug still reads when the frame holds several people.
 */
export const HAND_STAGE_GAIN = 1.4;

/** A prop people can carry or put down is at most this big on stage, in cm. */
export const CARRY_CM = { height: 110, width: 120 } as const;
/** Scenery and vehicles (a car, a bus, a boat, a house) may be larger than a person. */
const SCENERY_CM = { min: 80, max: 600, fallback: 300 };
const SCENERY = /\b(car|cars|bus|truck|van|lorry|taxi|tram|train|boat|ship|yacht|plane|airplane|aeroplane|jet|helicopter|rocket|spaceship|house|home|cabin|hut|barn|shed|tower|castle|building|tree|statue|monument|tent|bridge|wagon|tractor|caravan|ferry|submarine)\b/i;
export const isScenery = (name: string): boolean => SCENERY.test(name);

export interface SizeContext {
  /** The prop's name (scenery and vehicles may be larger than a person). */
  name?: string;
  /** Another prop of the film is the same kind of thing: both take the same standard size. */
  sibling?: boolean;
}

/** Units per cm next to the house figure. */
export const UNITS_PER_CM = HOUSE.height / PERSON_CM;

/**
 * Sets `scale` from the real size and the use; gives a hand-held prop a grip if it has none.
 * Returns the spec and the size it will have on stage, in cm.
 */
export function sizeProp(spec: PropSpec, realCm: unknown, useRaw: unknown, ctx: SizeContext = {}): { spec: PropSpec; use: PropUse; cm: number } {
  const use = propUse(useRaw, !!spec.grip);
  const scenery = isScenery(ctx.name ?? "");
  // Something that stands on the stage floor must read at a glance, whatever its real size.
  const range = scenery ? SCENERY_CM : use === "table" && !spec.grip ? { ...PROP_CM[use], min: Math.max(PROP_CM[use].min, 30) } : PROP_CM[use];
  const n = typeof realCm === "string" ? Number.parseFloat(realCm) : realCm;
  const real = typeof n === "number" && Number.isFinite(n) && n > 0 ? n : range.fallback;
  // Two props of one kind (old oven, new oven) are drawn the same size, whatever the model said.
  const cm = ctx.sibling && !scenery ? range.fallback * (use === "hand" ? HAND_STAGE_GAIN : 1) : clamp(use === "hand" ? real * HAND_STAGE_GAIN : real, range.min, range.max);
  const longer = Math.max(spec.width, spec.height, 1);
  let fit = (cm * UNITS_PER_CM) / longer;
  // A thing people carry or set down never towers over them: at most CARRY_CM tall and wide.
  if (!scenery) fit = Math.min(fit, (CARRY_CM.height * UNITS_PER_CM) / Math.max(spec.height, 1), (CARRY_CM.width * UNITS_PER_CM) / Math.max(spec.width, 1));
  const scale = r2(clamp(fit, PROP_SCALE.min, PROP_SCALE.max));
  const out: PropSpec = { ...spec, scale };
  if (use === "hand" && !out.grip) out.grip = { x: r2(spec.width / 2), y: r2(spec.height * 0.65) };
  return { spec: out, use, cm: r2((longer * scale) / UNITS_PER_CM) };
}
