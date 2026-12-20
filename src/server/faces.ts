/**
 * Acting faces by code. The engine gives every motion a default face and makes idle characters
 * look at whoever acts, so direction only adds an `emote` where the story needs a face the motion
 * would not give: the line's own feeling on the character it is about, or a valid face the model
 * asked for. Speech: mouths move ("talk") only when the line has someone speaking.
 */
import { EMOTION_IDS, MOTION_FACE as ENGINE_MOTION_FACE } from "@/engine";
import type { Emotion } from "@/engine/spec";

/** The faces the engine can act (its own list). */
export const EMOTIONS: Emotion[] = [...EMOTION_IDS];

/** Older and looser names a model may use. */
const EMOTION_SYN: Record<string, Emotion> = {
  surprise: "shocked", surprised: "shocked", shock: "shocked", startled: "shocked", amazed: "shocked",
  joy: "happy", joyful: "happy", excited: "happy", glad: "happy", delighted: "happy", cheerful: "happy", smile: "happy", smiling: "happy",
  confused: "worried", anxious: "worried", nervous: "worried", stressed: "worried", concerned: "worried", afraid: "worried", scared: "worried",
  focused: "determined", focus: "determined", resolute: "determined", busy: "determined", confident: "determined",
  pleased: "proud", satisfied: "proud", triumphant: "proud",
  kind: "warm", friendly: "warm", calm: "warm", content: "warm",
  unhappy: "sad", disappointed: "sad", lonely: "sad", down: "sad",
  pondering: "thinking", curious: "thinking", wondering: "thinking",
  none: "neutral", blank: "neutral",
};

export function emotionOf(v: unknown): Emotion | undefined {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "";
  if ((EMOTIONS as string[]).includes(s)) return s as Emotion;
  return EMOTION_SYN[s];
}

/** The face each motion already shows (the engine's defaults); an emote equal to it adds nothing. */
export const MOTION_FACE: Record<string, Emotion> = ENGINE_MOTION_FACE;

/** The feeling a line's words carry, for the character the line is about. */
const LINE_FEELING: [RegExp, Emotion][] = [
  [/\b(no one|nobody|alone|lost|stuck|can'?t|cannot|without|problem|broken|fails?|failed|late)\b/i, "worried"],
  [/\b(one week|deadline|hurry|rush|race|hunts?|fix(es)?|bugs?)\b/i, "determined"],
  [/\b(decides?|chooses?|plans?|assigns?|directs?|leads?)\b/i, "determined"],
  [/\b(ready|done|finished|ships?|launch(es|ed)?|lights? up|success|wins?|works?)\b/i, "proud"],
  [/\b(cheers?|celebrates?|happy|joy|delight|laughs?)\b/i, "happy"],
  [/\b(sad|cries|tears|misses)\b/i, "sad"],
  [/\b(surprise[sd]?|suddenly|gasps?|shock)\b/i, "shocked"],
  [/\b(wonders?|thinks?|imagines?|dreams?)\b/i, "thinking"],
  [/\b(hands?|gives?|helps?|welcomes?|greets?|thanks?)\b/i, "warm"],
];

export function lineFeeling(line: string): Emotion | undefined {
  return LINE_FEELING.find(([re]) => re.test(line))?.[1];
}

/** Words that name a feeling outright ("looks worried", "is happy", "cheers"): that face must show. */
const NAMED_FEELING: [RegExp, Emotion][] = [
  [/^(worried|worries|anxious|nervous|afraid|scared|frightened|upset|panics?)$/, "worried"],
  [/^(happy|glad|joyful|delighted|cheers?|cheering|cheered|celebrates?|celebrating|laughs?|laughing|smiles?|smiling|grins?|overjoyed|thrilled|excited)$/, "happy"],
  [/^(sad|unhappy|cries|crying|cry|weeps?|tearful|heartbroken|gloomy)$/, "sad"],
  [/^(surprised|shocked|amazed|astonished|stunned|gasps?)$/, "shocked"],
  [/^(proud|beams?|beaming)$/, "proud"],
  [/^(determined)$/, "determined"],
];
const EVERYONE = /^(everyone|everybody|all|together|whole|team|crowd|they)$/;

export interface NamedFeeling {
  emotion: Emotion;
  /** Index of the feeling word among the line's whitespace-separated words. */
  word: number;
  /** Character offset of the feeling word in the line. */
  at: number;
  /** "everyone cheers": every character present shows it. */
  everyone: boolean;
}

/** Feelings the line names outright, in order (one per feeling word). */
export function namedFeelings(line: string): NamedFeeling[] {
  const out: NamedFeeling[] = [];
  const words = [...String(line ?? "").matchAll(/\S+/g)];
  words.forEach((m, i) => {
    const w = m[0].toLowerCase().replace(/[^a-z']/g, "");
    const hit = NAMED_FEELING.find(([re]) => re.test(w));
    if (!hit) return;
    const before = words.slice(Math.max(0, i - 3), i).map((q) => q[0].toLowerCase().replace(/[^a-z]/g, ""));
    out.push({ emotion: hit[1], word: i, at: m.index ?? 0, everyone: before.some((q) => EVERYONE.test(q)) });
  });
  return out;
}

const BREAK_WORD = /^(breaks?|broke|broken|fails?|failed|dies|died|crash(es|ed)?|bursts?|explodes?|exploded|collapses?|collapsed)$/;
/** Where the line says a thing breaks ("breaks", "fails", "stops working", "dies", "crashes", "bursts"). */
export function breakWords(line: string): { word: number; at: number }[] {
  const words = [...String(line ?? "").matchAll(/\S+/g)];
  const clean = words.map((m) => m[0].toLowerCase().replace(/[^a-z]/g, ""));
  const out: { word: number; at: number }[] = [];
  clean.forEach((w, i) => {
    if (BREAK_WORD.test(w) || (/^(stops?|stopped|quits?)$/.test(w) && /^(working|running)$/.test(clean[i + 1] ?? ""))) out.push({ word: i, at: words[i].index ?? 0 });
  });
  return out;
}

/** Feelings that weigh a scene down: bystanders do not celebrate through them. */
export const NEGATIVE: ReadonlySet<Emotion> = new Set<Emotion>(["worried", "sad", "shocked"]);

/** Someone in the line speaks: only then may mouths move. */
export const SPEECH = /\b(say|says|said|tell|tells|told|ask|asks|asked|explain|explains|explained|pitch|pitches|pitched|speak|speaks|spoke|talk|talks|announce|announces|shout|shouts|call|calls|reply|replies|answer|answers|describe|describes|present(s)? (it|the idea|a plan))\b/i;
export const speaks = (line: string) => SPEECH.test(line);

/** The line is about an audience watching. */
export const AUDIENCE = /\b(watch|watches|watching|watched|audience|crowd looks|looks on|look on|onlookers?|spectators?|viewers?)\b/i;
