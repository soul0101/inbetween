/**
 * Extras policy: a drawn extra is a small wearable or holdable object (scarf, hat, badge, apron
 * tools, a tool in the hand), at most MAX_EXTRAS, measured against its attach point in HOUSE
 * character space; never a body part, never what the kit already draws (hair, glasses, beard),
 * never something that is a separate prop in the cast.
 */
import { svgBox } from "@/engine";
import { HOUSE, type AttachPoint, type DrawnPart } from "@/engine/spec";
import { duplicatesProp } from "./features";
import { drawsSomething } from "./svg";

export const MAX_EXTRAS = 3;

const J = HOUSE.joints;
const R = HOUSE.headRadius;
const T = HOUSE.torso;

/**
 * Where an extra on each attach point may be drawn (HOUSE units, default build, with margin),
 * derived from HOUSE so a change of proportions moves the boxes with it: room above the head
 * for a hat, a scarf from chin to chest, the torso box, the hips, and a reach around each hand.
 */
export const ATTACH_BOX: Record<AttachPoint, { minX: number; maxX: number; minY: number; maxY: number }> = {
  head: { minX: -(R + 16), maxX: R + 16, minY: J.head[1] - R * 2.2, maxY: J.head[1] + R + 6 },
  neck: { minX: -(R + 8), maxX: R + 8, minY: J.neck[1] - 24, maxY: J.neck[1] + 44 },
  chest: { minX: T.x - 8, maxX: T.x + T.w + 8, minY: T.y - 8, maxY: T.y + T.h + 8 },
  hips: { minX: J.hipL[0] - 30, maxX: J.hipR[0] + 30, minY: J.hips[1] - 26, maxY: J.hips[1] + 30 },
  handR: { minX: 0, maxX: J.handR[0] + 43, minY: J.handR[1] - 60, maxY: J.handR[1] + 50 },
  handL: { minX: J.handL[0] - 43, maxX: 0, minY: J.handL[1] - 60, maxY: J.handL[1] + 50 },
};
/** Largest extra, in HOUSE units: a hat wider than the head, or a held tool or a scarf with its tail. */
export const EXTRA_MAX = { w: Math.max(62, R * 2 + 28), h: 78 };

const BODY = /\b(hands?|arms?|legs?|fingers?|feet|foot|eyes?|face|head|body|skin|teeth|mouth|nose|ears?|shoulders?|knees?|palms?|limbs?|wings?|tails?|hair|hairstyle|glasses|spectacles|beard|stubble|moustache|mustache|eyebrows?|brows?|bags under|lapels?|collars?|jacket|suit|shirt|blouse|sleeves?|cuffs?|trousers|pants|jeans|skirt|dress|hoodie|sweater|coat|overalls?|bib|shoes?|boots?|socks?)\b/;

/** Problems with one extra (empty when it is fine). `props` is the rest of the cast's props. */
export function extraProblems(part: Pick<DrawnPart, "label" | "attach" | "svg" | "id">, props: { id: string; name: string; features: string[] }[] = []): string[] {
  const out: string[] = [];
  const label = `${part.label} ${part.id.replace(/-/g, " ")}`.toLowerCase();
  if (BODY.test(label)) out.push(`"${part.label}" is a body part, a garment or something the kit already draws; extras are small things worn or held`);
  const dup = duplicatesProp(part.label, props);
  if (dup) out.push(`"${part.label}" is already the separate prop "${dup}"; do not draw it on the character`);
  if (!drawsSomething(part.svg)) {
    out.push(`"${part.label}" draws nothing`);
    return out;
  }
  const box = ATTACH_BOX[part.attach];
  if (!box) return out;
  const b = svgBox(part.svg);
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  if (w > EXTRA_MAX.w || h > EXTRA_MAX.h) out.push(`"${part.label}" is too big (${Math.round(w)} x ${Math.round(h)} units; at most ${EXTRA_MAX.w} x ${EXTRA_MAX.h})`);
  if (b.minX < box.minX || b.maxX > box.maxX || b.minY < box.minY || b.maxY > box.maxY)
    out.push(
      `"${part.label}" (attach ${part.attach}) spans x ${Math.round(b.minX)}..${Math.round(b.maxX)}, y ${Math.round(b.minY)}..${Math.round(b.maxY)}; keep it within x ${box.minX}..${box.maxX}, y ${box.minY}..${box.maxY}`,
    );
  return out;
}

/** Keeps the extras that pass, at most MAX_EXTRAS; lists what was dropped and why. */
export function policeExtras(extras: DrawnPart[], props: { id: string; name: string; features: string[] }[] = []): { kept: DrawnPart[]; dropped: string[] } {
  const kept: DrawnPart[] = [];
  const dropped: string[] = [];
  for (const e of extras) {
    const p = extraProblems(e, props);
    if (p.length) dropped.push(p[0]);
    else if (kept.length >= MAX_EXTRAS) dropped.push(`"${e.label}": more than ${MAX_EXTRAS} extras`);
    else kept.push(e);
  }
  return { kept, dropped };
}
