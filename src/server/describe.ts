/**
 * Plain-language descriptions, written by code (no model calls): what happens in a staged scene,
 * and a stand-in description for a cast item when the model gave none.
 */
import type { CastItem, SceneDoc } from "@/studio/contract";

const MAX_LEN = 200;
export const MAX_SCENE_LEN = 140;
/** Words of staging, not of a story: a scene description never uses them. */
const MOTION_WORDS = /\b(nods?|nodding|pulses?|pulsing|presents?|presenting|points?|pointing|spins?|spinning|turns?|turning|shrugs?|shrugging|gestures?|enters?|exits?|emotes?)\b/i;

/** The rule every prompt that writes a scene description repeats. */
export const SCENE_DESCRIPTION_RULE = `what a viewer would retell, not what each body does: one or two short sentences, at most ${MAX_SCENE_LEN} characters, at most three verbs, present tense; no motion words (nods, pulses, presents, points, spins, turns, shrugs); a title used as a name takes "the" in running text ("the Founder", "the Master") and "The" only to start a sentence; feelings in plain words. E.g. "The Master draws at the desk and holds the sheet up, proud. The Founder watches and claps." or "Nexus hands out the work and holds up the finished film. The Founder's coffee is still steaming."`;
const MAX_CAST_LEN = 220;

/** Base forms, as a viewer would put them; conjugated on demand. */
const MOTION_VERB: Record<string, string> = {
  present: "hold it up",
  press: "press it",
  cheer: "cheer",
  wave: "wave",
  nod: "nod",
  point: "point",
  think: "stop to think",
  shrug: "shrug",
  react: "start",
  clap: "clap",
  write: "draw",
  type: "type",
  talk: "talk",
  jump: "jump",
  lift: "lift it",
  "pick-up": "pick up",
  putdown: "set it down",
  break: "break down",
  pulse: "glow",
  float: "float",
  shake: "shake",
  spin: "spin",
};

/** Emotion -> how it reads after a comma ("…, worried"). */
const FEELING: Record<string, string> = {
  warm: "smiling",
  happy: "happy",
  proud: "proud",
  worried: "worried",
  shocked: "shocked",
  sad: "sad",
  thinking: "thoughtful",
  surprise: "surprised",
  surprised: "surprised",
  angry: "cross",
};

function conjugate(base: string, plural: boolean): string {
  if (plural) return base;
  const [first, ...rest] = base.split(" ");
  const s = /(s|sh|ch|x|z)$/.test(first) ? `${first}es` : /[^aeiou]y$/.test(first) ? `${first.slice(0, -1)}ies` : `${first}s`;
  return [s, ...rest].join(" ");
}

function motionBase(motion: string): string {
  return MOTION_VERB[motion] ?? motion.replace(/[-_]+/g, " ");
}

function stripThe(name: string): string {
  return name.replace(/^the\s+/i, "");
}

/** How a cast item reads in a sentence: its name as the cast writes it; a prop or place gets "the". */
function ref(item: CastItem, one = false): string {
  if (one) return `one of the ${stripThe(item.name)}`;
  if (/^the\s/i.test(item.name)) return `the ${stripThe(item.name)}`;
  if (item.kind === "character" && (item.count ?? 1) <= 1) return item.name;
  return `the ${item.name}`;
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** A group reads plural only when more than one of it is on stage in this scene. */
function pluralIn(item: CastItem, scene: SceneDoc): boolean {
  if (item.kind !== "character" || (item.count ?? 1) <= 1) return false;
  const on = scene.actors.filter((a) => a.rig === item.id).length;
  return on === 0 ? true : on > 1;
}

interface Event {
  t: number;
  /** Dedupe key. */
  key: string;
  /** Builds the phrase for singular/plural subjects. */
  say: (plural: boolean) => string;
  motion?: string;
}

interface Subject {
  item: CastItem;
  order: number;
  events: Event[];
  emotion?: { t: number; emotion: string };
}

function resolve(actorId: string, scene: SceneDoc, cast: CastItem[]): CastItem | undefined {
  const rig = scene.actors.find((a) => a.id === actorId)?.rig;
  const byId = (id: string) => cast.find((c) => c.id === id);
  return (rig ? byId(rig) : undefined) ?? byId(actorId) ?? byId(actorId.replace(/-\d+$/, ""));
}

function buildSubjects(scene: SceneDoc, cast: CastItem[]): Subject[] {
  const clips = [...scene.clips].sort((a, b) => a.t0 - b.t0);
  const subjects = new Map<string, Subject>();
  const lastEmotion = new Map<string, { t: number; emotion: string } | null>();
  const heldBy = new Map<string, string>(); // actor id -> prop cast id

  for (const a of scene.actors) if (a.prop) heldBy.set(a.id, a.prop);
  for (const c of clips) if (c.verb === "hold" && typeof c.params?.prop === "string") heldBy.set(c.actor, c.params.prop);

  const nameOf = (id: string): string | undefined => {
    const it = cast.find((x) => x.id === id);
    return it ? ref(it) : undefined;
  };
  const subjectFor = (item: CastItem): Subject => {
    let s = subjects.get(item.id);
    if (!s) {
      s = { item, order: subjects.size, events: [] };
      subjects.set(item.id, s);
    }
    return s;
  };

  for (const clip of clips) {
    const item = resolve(clip.actor, scene, cast);
    if (!item) continue;
    const prop = (id: string | undefined) => (id ? nameOf(id) : undefined);

    if (clip.verb === "enter") {
      const held = clips.find((c) => c.actor === clip.actor && c.verb === "hold" && c.t0 <= clip.t0 + 0.5);
      const heldName = prop(typeof held?.params?.prop === "string" ? held.params.prop : scene.actors.find((a) => a.id === clip.actor)?.prop ?? undefined);
      if (item.kind === "character") {
        subjectFor(item).events.push({
          t: clip.t0,
          key: "enter",
          say: (pl) => (heldName ? `${pl ? "carry" : "carries"} in ${heldName}` : pl ? "come in" : "comes in"),
        });
      } else {
        subjectFor(item).events.push({ t: clip.t0, key: "enter", say: (pl) => (pl ? "appear" : "appears") });
      }
    } else if (clip.verb === "exit") {
      subjectFor(item).events.push({ t: clip.t0, key: "exit", say: (pl) => (pl ? "leave" : "leaves") });
    } else if (clip.verb === "do" && typeof clip.params?.motion === "string") {
      const motion = clip.params.motion;
      if (motion === "idle" || motion === "stand") continue;
      const base = motionBase(motion);
      const heldName = prop(heldBy.get(clip.actor));
      const withObject = motion === "pick-up" && heldName ? ` ${heldName}` : "";
      const said = heldName && (motion === "present" || motion === "lift") ? base.replace(/\bit\b/, heldName) : motion === "present" ? "gesture" : base;
      subjectFor(item).events.push({ t: clip.t0, key: `do:${motion}`, motion, say: (pl) => `${conjugate(said, pl)}${withObject}` });
    } else if (clip.verb === "give") {
      const toId = typeof clip.params?.to === "string" ? clip.params.to : undefined;
      const to = toId ? resolve(toId, scene, cast) : undefined;
      const objId = heldBy.get(clip.actor) ?? scene.mentions.map((m) => m.castId).find((id) => {
        const c = cast.find((x) => x.id === id);
        return c && (c.kind === "prop" || c.kind === "import");
      });
      const obj = prop(objId) ?? "it";
      subjectFor(item).events.push({
        t: clip.t0,
        key: "give",
        say: (pl) => `${pl ? "hand" : "hands"} ${obj}${to ? ` to ${ref(to)}` : ""}`,
      });
    } else if (clip.verb === "emote" && typeof clip.params?.emotion === "string") {
      const emotion = clip.params.emotion;
      subjectFor(item); // an emotion alone still makes a subject
      lastEmotion.set(item.id, emotion === "neutral" ? null : { t: clip.t0, emotion });
    }
  }

  for (const [id, s] of subjects) {
    const e = lastEmotion.get(id);
    if (e) s.emotion = e;
    const hasOther = s.events.some((ev) => ev.motion !== "nod");
    if (hasOther) s.events = s.events.filter((ev) => ev.motion !== "nod");
    const seen = new Set<string>();
    s.events = s.events.filter((ev) => (seen.has(ev.key) ? false : (seen.add(ev.key), true)));
  }
  return [...subjects.values()].filter((s) => s.events.length > 0 || s.emotion);
}

function mentionRank(scene: SceneDoc, item: CastItem): number {
  const i = scene.mentions.findIndex((m) => m.castId === item.id);
  return i < 0 ? 999 : i;
}

function joinList(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** One short sentence per subject: "The Master comes in and draws, proud." */
function clause(s: Subject, scene: SceneDoc, verbs: number): string {
  const pl = pluralIn(s.item, scene);
  const phrases = s.events.filter((e) => e.motion !== "nod").map((e) => e.say(pl)).slice(0, verbs);
  const feeling = s.emotion ? (FEELING[s.emotion.emotion] ?? s.emotion.emotion) : "";
  const subject = capitalise(ref(s.item, !pl && s.item.kind === "character" && (s.item.count ?? 1) > 1));
  if (!phrases.length) return feeling ? `${subject} ${pl ? "look" : "looks"} ${feeling}.` : `${subject} ${pl ? "watch" : "watches"}.`;
  return `${subject} ${joinList(phrases)}${feeling ? `, ${feeling}` : ""}.`;
}

/** What happens on screen, in order, one short sentence per main subject; derived from the staged clips. */
export function describeScene(scene: SceneDoc, cast: CastItem[]): string {
  const subjects = buildSubjects(scene, cast);
  if (subjects.length === 0) return scene.line;
  const weight = (s: Subject) => s.events.length + (s.emotion ? 0.5 : 0);
  const main = [...subjects]
    .sort((a, b) => weight(b) - weight(a) || mentionRank(scene, a.item) - mentionRank(scene, b.item) || a.order - b.order)
    .slice(0, 3)
    .sort((a, b) => (a.events[0]?.t ?? Infinity) - (b.events[0]?.t ?? Infinity) || a.order - b.order);
  for (let n = main.length; n >= 1; n--)
    for (let v = 3; v >= 1; v--) {
      const text = main.slice(0, n).map((s) => clause(s, scene, v)).join(" ");
      if (text.length <= MAX_LEN) return text;
    }
  return clause(main[0], scene, 1);
}

const NUMBER = ["", "one", "two", "three", "four", "five"];

/** "scene 1", "scenes 2 and 4". */
function scenesList(ns: number[]): string {
  return ns.length === 1 ? `scene ${ns[0]}` : `scenes ${joinList(ns.map(String))}`;
}

/** The lines (1-based) that name the item by its name or the last word of it. */
function linesNaming(item: CastItem, lines: string[]): number[] {
  const name = stripThe(item.name).trim();
  const words = name.split(/\s+/).filter(Boolean);
  const find = (w: string) => {
    const re = new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i");
    return lines.flatMap((l, i) => (re.test(l) ? [i + 1] : []));
  };
  const full = find(name);
  const last = words[words.length - 1];
  return full.length || !last || last.length < 3 ? full : find(last);
}

/**
 * A stand-in description when the model wrote none: its part (where it appears), then its look.
 * Never quotes the script and never starts with the item's own name.
 */
export function fallbackCastDescription(item: CastItem, lines: string[]): string {
  const ns = linesNaming(item, lines).slice(0, 4);
  const count = item.kind === "character" ? (item.count ?? 1) : 1;
  const part =
    item.kind === "place"
      ? ns.length ? `Where ${scenesList(ns)} ${ns.length === 1 ? "is" : "are"} set.` : "Where the story is set."
      : `${count > 1 ? `A group of ${NUMBER[count] ?? count}, ` : ""}${ns.length ? `${count > 1 ? "in" : "In"} ${scenesList(ns)}.` : `${count > 1 ? "part" : "Part"} of the story.`}`;
  const look = item.features.filter(Boolean).slice(0, 4).join(", ");
  const text = look ? `${part} ${capitalise(look)}.` : part;
  return text.length <= MAX_CAST_LEN ? text : `${text.slice(0, MAX_CAST_LEN - 1).replace(/[\s,]+\S*$/, "")}.`;
}

/** Problems with a model-written cast description, for the retry; none means keep it. */
/** Five or more consecutive words shared with a line: the description repeats the script. */
function repeatsScript(text: string, lines: string[]): boolean {
  const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).filter(Boolean);
  const grams = new Set(lines.flatMap((l) => {
    const w = words(l);
    return w.slice(0, Math.max(0, w.length - 4)).map((_, i) => w.slice(i, i + 5).join(" "));
  }));
  const t = words(text);
  return t.some((_, i) => i + 5 <= t.length && grams.has(t.slice(i, i + 5).join(" ")));
}

export function castDescriptionProblems(text: string, item: Pick<CastItem, "id" | "name">, lines: string[] = []): string[] {
  const t = text.trim();
  const out: string[] = [];
  if (t.length < 20 || t.length > MAX_CAST_LEN) out.push(`cast ${item.id}: description must be one or two short sentences (20 to ${MAX_CAST_LEN} characters)`);
  if (/["“”]/.test(t)) out.push(`cast ${item.id}: description must not quote the script`);
  const name = stripThe(item.name).toLowerCase();
  if (name && stripThe(t).toLowerCase().startsWith(name)) out.push(`cast ${item.id}: description must not start with its own name; start with its part in the story`);
  if (repeatsScript(t, lines)) out.push(`cast ${item.id}: description repeats the script word for word; say its part in your own words`);
  return out;
}

/** Problems with a model-written scene description. */
export function sceneDescriptionProblems(text: string): string[] {
  const t = text.trim();
  if (t.length < 15 || t.length > MAX_SCENE_LEN) return [`description: one or two short sentences of what the viewer sees (15 to ${MAX_SCENE_LEN} characters)`];
  const out: string[] = [];
  if (t.split(/(?<=[.!?])\s+/).length > 2) out.push("description: at most two sentences");
  const motion = MOTION_WORDS.exec(t);
  if (motion) out.push(`description: "${motion[0]}" is a motion word; say what a viewer would retell, not what each body does`);
  const title = /[^.!?]\s+The [A-Z]/.exec(t);
  if (title) out.push(`description: "${title[0].trim()}": a title in running text takes "the" in lower case ("the Founder")`);
  return out;
}
