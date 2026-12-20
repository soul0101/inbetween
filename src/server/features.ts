/**
 * Features are what the drawing department draws, so they must be visible, drawable attributes:
 * clothing, hair, an accessory, something held, a build. Abstract traits ("tired"), anatomy
 * ("many hands", "tired eyes") and motion ("fast motion", "always pointing") are filtered out here.
 */

const ANATOMY = /\b(hands?|eyes?|arms?|legs?|fingers?|feet|foot|face|faces|smile|grin|head|heads|body|bodies|skin|teeth|mouth|nose|ears?|shoulders?|knees?|palms?|limbs?|wings?|tails?)\b/;
const MOTION = /\b(fast|quick(ly)?|speedy|motion|moving|moves?|running|rushing|hurr(y|ied|ying)|dash(ing)?|blur(red)?|pointing|points?|waving|always|never|busy|bustling|darting|zooming|spinning|dancing|gesturing|nodding|typing|working|walking|flying)\b/;
const ABSTRACT = /\b(tired|sleepy|weary|smart|clever|wise|kind|calm|confident|friendly|happy|sad|angry|curious|determined|creative|energetic|eager|nervous|anxious|patient|ambitious|focused|thoughtful|brilliant|mysterious|helpful|efficient|organi[sz]ed|decisive|powerful|magical|invisible|digital|virtual|many|several|countless|multiple|numerous|lots|crowd|team|swarm|idea|ideas|vision|story-?telling|intelligence)\b/;

export type FeatureVerdict = { ok: true } | { ok: false; why: string };

/** Why a feature cannot be drawn, or ok. */
export function judgeFeature(feature: string): FeatureVerdict {
  const f = feature.toLowerCase().trim();
  if (!f) return { ok: false, why: "empty" };
  if (f.split(/\s+/).length > 4) return { ok: false, why: "too long; at most 3 words" };
  if (ANATOMY.test(f)) return { ok: false, why: "a body part, not something worn or held" };
  if (MOTION.test(f)) return { ok: false, why: "a motion or pose; the animators act that, it cannot be drawn" };
  if (ABSTRACT.test(f)) return { ok: false, why: "abstract, not a visible attribute" };
  return { ok: true };
}

const STOP = new Set(["a", "an", "the", "of", "with", "and", "small", "big", "large", "little", "old", "new", "his", "her", "their", "its", "my", "one"]);
const COLOUR = /^(red|blue|green|yellow|black|white|grey|gray|brown|pink|purple|orange|olive|navy|teal|sage|plum|mustard|cream|beige|tan|rust|dark|light|pale)$/;

/** Content words of a phrase (no stop words or colours), singular. */
export function nounsOf(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length > 2 && !STOP.has(w) && !COLOUR.test(w))
    .map((w) => (w.endsWith("ies") ? `${w.slice(0, -3)}y` : w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
}

/** Synonym groups for things a character might hold that are often also cast as separate props. */
const SAME_THING: string[][] = [
  ["story", "script", "page", "notebook", "manuscript", "paper", "document", "draft", "storyboard", "sheet"],
  ["coffee", "mug", "cup"],
  ["film", "reel", "movie"],
  ["laptop", "computer", "notebook-computer"],
  ["phone", "smartphone", "mobile"],
  ["app", "phone", "screen", "tablet"],
  ["box", "package", "parcel", "crate"],
];

function expand(words: string[]): Set<string> {
  const out = new Set(words);
  for (const w of words) for (const g of SAME_THING) if (g.includes(w)) g.forEach((x) => out.add(x));
  return out;
}

/** The prop (if any) a feature or an extra's label duplicates. */
export function duplicatesProp(text: string, props: { id: string; name: string; features: string[] }[]): string | null {
  const mine = expand(nounsOf(text));
  if (!mine.size) return null;
  for (const p of props) {
    const theirs = new Set([...nounsOf(p.name), ...nounsOf(p.id.replace(/-/g, " "))]);
    for (const w of expand([...theirs])) if (mine.has(w)) return p.id;
  }
  return null;
}
