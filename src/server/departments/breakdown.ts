import type { CastColor, CastItem, CharacterItem, PlaceItem, PropItem, Receipt, SceneDoc, TimeOfDay } from "@/studio/contract";
import { inferTime } from "../places";
import { TIMES_OF_DAY } from "../schemas";
import { BREAKDOWN_SYSTEM, breakdownUser } from "../prompts/breakdown";
import { castLooks, statedLook, topFeature } from "../casting";
import { duplicatesProp, judgeFeature } from "../features";
import { CAST_COLORS } from "../schemas";
import { kebabCase, repairSet, uniqueId } from "../validate";
import { isProp } from "../kinds";
import { breakdownKey } from "./keys";
import { locateMentions, propPhrases } from "../mentions";
import { castDescriptionProblems, fallbackCastDescription } from "../describe";
import { getProvider } from "../providers";
import { storedDescriptions } from "./film-descriptions";

export { locateMentions };
import { runWork, type Deps } from "./run";

/** A film is set in one to three places. */
/** From this many scenes in one place (with no time in any line), the last scene turns golden. */
export const PAYOFF_WARM_MIN = 4;
export const MAX_PLACES = 3;

export interface Breakdown {
  title: string;
  cast: CastItem[];
  scenes: SceneDoc[];
  receipt: Receipt;
}

/** One scene per sentence: split on line breaks and on sentence ends. */
export function splitScript(script: string): string[] {
  return script
    .split(/\n+/)
    .flatMap((l) => l.split(/(?<=[.!?…]["”’)]?)\s+(?=["“‘(]?[A-Z0-9])/))
    .map((s) => s.trim())
    .filter(Boolean);
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** A model-written description: one or two plain sentences, at most 280 characters. */
export function descriptionOf(v: unknown): string {
  const t = s(v).replace(/\s+/g, " ");
  if (!t) return "";
  const two = t.split(/(?<=[.!?])\s+/).slice(0, 2).join(" ");
  return two.length <= 280 ? two : `${two.slice(0, 279).replace(/\s+\S*$/, "")}.`;
}

/**
 * Keeps only drawable features (soft problems: worth one retry, then filtered), drops character
 * features that duplicate a separate prop, and writes the casting sheet's top into the features of
 * a character that has room and no clothing feature, so the look is visible and editable.
 */
export function settleFeatures(cast: CastItem[], soft: string[]): CastItem[] {
  const props = cast.filter((c) => isProp(c));
  const cleaned = cast.map((c) => {
    // A place's features describe the room (light, furniture), not something worn: kept as written.
    if (c.kind === "place") return { ...c, features: c.features.slice(0, 3) };
    const kept: string[] = [];
    for (const f of c.features) {
      const v = judgeFeature(f);
      if (!v.ok) {
        soft.push(`cast ${c.id}: feature "${f}" is ${v.why}; features are visible attributes (clothing, hair, accessory, something held, build)`);
        continue;
      }
      const dup = c.kind === "character" ? duplicatesProp(f, props) : null;
      if (dup) {
        soft.push(`cast ${c.id}: feature "${f}" is the separate prop "${dup}"; describe what the character wears instead`);
        continue;
      }
      if (!kept.includes(f)) kept.push(f);
    }
    if (kept.length < 2 && isProp(c)) soft.push(`cast ${c.id}: give 2 or 3 short visual features`);
    return { ...c, features: kept.slice(0, 3) };
  });
  const looks = castLooks(cleaned);
  return cleaned.map((c) => {
    const look = looks.get(c.id);
    if (!look) return c;
    const features = [...c.features];
    if (!statedLook(features).topStyle && features.length < 3) features.unshift(topFeature(look));
    if (features.length < 2) features.push(look.hairStyle === "bald" ? "bald" : `${look.hairColor} ${look.hairStyle} hair`.replace(/ (cap|beanie) hair$/, " $1"));
    return { ...c, features };
  });
}

/** `requireDescriptions`: a missing or ill-formed description is worth one retry (live runs; recordings predate them). */
export function checkBreakdown(lines: string[], opts: { requireDescriptions?: boolean } = {}) {
  return (json: unknown): { value: Omit<Breakdown, "receipt">; errors: string[]; soft: string[] } => {
    const errors: string[] = [];
    const soft: string[] = [];
    const o = obj(json);
    const title = s(o.title).replace(/^["“]|["”]$/g, "").slice(0, 60) || "Untitled";
    const taken = new Set<string>();
    const rename = new Map<string, string>();
    const cast: CastItem[] = [];
    arr(o.cast).forEach((c, i) => {
      const r = obj(c);
      const name = s(r.name) || s(r.id);
      if (!name) return errors.push(`cast.${i}: needs a name`);
      const kind = s(r.kind) === "prop" ? "prop" : s(r.kind) === "place" ? "place" : "character";
      const id = uniqueId(kebabCase(s(r.id) || name), taken);
      if (s(r.id)) rename.set(s(r.id), id);
      rename.set(kebabCase(s(r.id) || name), id);
      const features = arr(r.features).map((f) => s(f).toLowerCase().replace(/[.;]$/, "")).filter(Boolean).slice(0, 4);
      const color: CastColor = CAST_COLORS[cast.length % CAST_COLORS.length];
      const description = descriptionOf(r.description);
      const problems = description ? castDescriptionProblems(description, { id, name }, lines) : opts.requireDescriptions ? [`cast ${id}: give a description`] : [];
      if (opts.requireDescriptions) soft.push(...problems);
      const base = { id, name: name.slice(0, 40), features, ...(description && !problems.length ? { description } : {}), color, status: "proposed" as const };
      if (kind === "prop") cast.push({ ...base, kind: "prop" } satisfies PropItem);
      else if (kind === "place") cast.push({ ...base, color: null, kind: "place" } satisfies PlaceItem);
      else {
        const count = typeof r.count === "number" && r.count > 1 ? Math.min(5, Math.round(r.count)) : undefined;
        cast.push({ ...base, kind: "character", ...(count ? { count } : {}) } satisfies CharacterItem);
      }
    });
    if (!cast.some((c) => c.kind === "character")) errors.push("cast: the script needs at least one character");
    // Places: one to three; scenes that name none share the one before.
    const places = cast.filter((c) => c.kind === "place");
    for (const extra of places.slice(MAX_PLACES)) {
      cast.splice(cast.indexOf(extra), 1);
      soft.push(`cast ${extra.id}: at most ${MAX_PLACES} places; scenes there use ${places[0].id}`);
      rename.set(extra.id, places[0].id);
    }
    if (!cast.some((c) => c.kind === "place")) {
      const id = uniqueId("studio", taken);
      cast.push({ id, name: "Studio", kind: "place", features: ["warm light", "tall window"], color: null, status: "proposed" });
    }
    const placeIds = new Set(cast.filter((c) => c.kind === "place").map((c) => c.id));
    if (cast.filter((c) => c.kind !== "place").length > 9) errors.push("cast: keep the cast to at most 5 characters and 4 props");
    const known = new Set(cast.map((c) => c.id));
    const rawScenes = arr(o.scenes);
    if (rawScenes.length !== lines.length) errors.push(`scenes: expected exactly ${lines.length} scenes, one per line (got ${rawScenes.length})`);
    const scenes: SceneDoc[] = lines.map((line, i) => {
      const r = obj(rawScenes[i]);
      const wanted = arr(r.mentions).map((m) => {
        const mo = obj(m);
        const id = s(mo.castId);
        return { castId: rename.get(id) ?? rename.get(kebabCase(id)) ?? id, phrase: s(mo.phrase) };
      });
      // Fall back to the cast names when the model named nobody.
      if (wanted.length === 0) for (const c of cast) wanted.push({ castId: c.id, phrase: c.name.replace(/^the\s+/i, "") });
      const set = repairSet(r.set);
      const placeRaw = s(r.place);
      const placeId = rename.get(placeRaw) ?? rename.get(kebabCase(placeRaw)) ?? placeRaw;
      const place = placeIds.has(placeId) ? placeId : undefined;
      if (placeRaw && !place) soft.push(`scenes.${i}.place: "${placeRaw}" is not a place in the cast`);
      // A scene changes the light only when its line says when it is; otherwise the place's time holds.
      const said = inferTime(line);
      const time = said && (TIMES_OF_DAY as readonly string[]).includes(s(r.time)) ? (s(r.time) as TimeOfDay) : said;
      errors.push(...set.errors.map((e) => `scenes.${i}.set.${e}`));
      return {
        id: `scene-${i + 1}`,
        line,
        mentions: locateMentions(line, wanted, known),
        status: "empty",
        set: set.value,
        duration: 5,
        actors: [],
        clips: [],
        camera: [],
        ...(place ? { place } : {}),
        ...(time ? { time } : {}),
      };
    });
    // Every scene has a place: one the model left out continues the scene before (else the first place).
    let lastPlace = [...placeIds][0];
    for (const sc of scenes) {
      if (sc.place) lastPlace = sc.place;
      else sc.place = lastPlace;
    }
    // Colour script: four or more scenes in one place and no line saying when: the payoff scene
    // moves one step warmer (golden), so the ending looks different from the rest.
    const last = scenes[scenes.length - 1];
    if (last?.place && scenes.every((sc) => !sc.time) && scenes.filter((sc) => sc.place === last.place).length >= PAYOFF_WARM_MIN) last.time = "golden";
    // A prop the model forgot to mark is found by name; a prop no line names is not in the film.
    for (const p of cast.filter((c) => isProp(c))) {
      for (const sc of scenes) {
        if (sc.mentions.some((m) => m.castId === p.id)) continue;
        const found = locateMentions(sc.line, propPhrases(p.name).map((phrase) => ({ castId: p.id, phrase })), known);
        const free = found.filter((f) => sc.mentions.every((m) => f.end <= m.start || f.start >= m.end));
        if (free.length) sc.mentions = [...sc.mentions, free[0]].sort((a, b) => a.start - b.start);
      }
    }
    const unstaged = cast.filter((c) => isProp(c) && !scenes.some((sc) => sc.mentions.some((m) => m.castId === c.id)));
    for (const p of unstaged) soft.push(`cast ${p.id}: no line names "${p.name}"; cast only objects the script names, and mark each scene's mention of it`);
    const kept = cast.filter((c) => !unstaged.includes(c));
    // Every item has a description: the model's, or one code writes from its name, features and first line.
    const described = settleFeatures(kept, soft).map((c) => (c.description ? c : { ...c, description: fallbackCastDescription(c, lines) }));
    return { value: { title, cast: described, scenes }, errors, soft };
  };
}

export async function breakdown(script: string, deps: Deps = {}): Promise<Breakdown> {
  const lines = splitScript(script);
  const provider = deps.provider ?? getProvider();
  const { value, receipt } = await runWork(
    {
      department: "breakdown",
      system: BREAKDOWN_SYSTEM,
      user: breakdownUser(lines),
      check: checkBreakdown(lines, { requireDescriptions: provider.name !== "replay" }),
      temperature: 0.3,
      replayKey: breakdownKey(script),
    },
    { ...deps, provider },
  );
  // A replayed film keeps the descriptions recorded for it (scripts/describe-fixtures.ts).
  const stored = await storedDescriptions(script, provider);
  const cast = stored ? value.cast.map((c) => (stored.cast[c.id] ? { ...c, description: stored.cast[c.id] } : c)) : value.cast;
  return { ...value, cast, receipt };
}
