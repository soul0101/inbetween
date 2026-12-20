/**
 * Descriptions for a whole recorded film in one call: every cast item and every staged scene.
 * Used by scripts/describe-fixtures.ts (live, recorded once per film); a replayed run reads that
 * recording back so the stored descriptions win over the code fallbacks with no live call.
 */
import type { CastItem, SceneDoc } from "@/studio/contract";
import { castDescriptionProblems, describeScene, SCENE_DESCRIPTION_RULE, sceneDescriptionProblems } from "../describe";
import { extractJson } from "../json";
import type { Provider } from "../providers";
import { scriptKey } from "./keys";
import { runWork, type Deps } from "./run";

export interface FilmDescriptions {
  cast: Record<string, string>;
  scenes: Record<string, string>;
}

/** The recording's key: the film's script, marked as the description pass. */
export const filmDescriptionsKey = (script: string) => ({ describe: "film-v2", script: scriptKey(script) });

const SYSTEM = `You write the short descriptions a viewer reads next to an animated film's cast and scenes.
Answer with one JSON object and nothing else: { "cast": { "<cast id>": "..." }, "scenes": { "<scene id>": "..." } }, with every cast id and every scene id given.
Cast description: its part in THIS story first, then its look; one or two short sentences, concrete and visual, e.g. "Has the story and no way to show it. Sixties, grey bun, round glasses, teal jacket." Never quote or repeat the script's words. Never start with the item's own name. No invented backstory. A place: what happens there, then how it looks.
Scene description: ${SCENE_DESCRIPTION_RULE}`;

/** What a scene shows, for the describer: who is present, the code's summary and the feelings (not the raw beats). */
function brief(scene: SceneDoc, cast: CastItem[]): string {
  const rigs = [...new Set(scene.actors.map((a) => a.rig))];
  const present = rigs.map((r) => cast.find((c) => c.id === r)?.name).filter(Boolean).join(", ");
  const feelings = new Map<string, string>();
  for (const c of [...scene.clips].sort((a, b) => a.t0 - b.t0))
    if (c.verb === "emote" && c.params?.emotion && c.params.emotion !== "neutral") {
      const name = cast.find((x) => x.id === scene.actors.find((a) => a.id === c.actor)?.rig)?.name;
      if (name) feelings.set(name, String(c.params.emotion));
    }
  return [`present: ${present || "nobody"}`, `what happens: ${describeScene(scene, cast)}`, feelings.size ? `feelings at the end: ${[...feelings].map(([n, f]) => `${n} ${f}`).join(", ")}` : ""].filter(Boolean).join("; ");
}

export function filmDescriptionsUser(script: string, cast: CastItem[], scenes: SceneDoc[]): string {
  const c = cast.map((x) => `- ${x.id} (${x.kind}${x.kind === "character" && (x.count ?? 1) > 1 ? `, a group of ${x.count}` : ""}): ${x.name}; features: ${x.features.join(", ")}`).join("\n");
  const s = scenes.map((x, i) => `${i + 1}. ${x.id} [${x.place ?? ""}] ${x.line}\n   ${brief(x, cast)}`).join("\n");
  return `Script:\n${script}\n\nCast:\n${c}\n\nScenes:\n${s}\n\nReturn the JSON object.`;
}

export function checkFilmDescriptions(cast: CastItem[], scenes: SceneDoc[]) {
  // Problems are soft: worth one retry, then the answer stands as given (a replay serves it as given too).
  return (json: unknown): { value: FilmDescriptions; errors: string[]; soft: string[] } => {
    const o = (json && typeof json === "object" ? json : {}) as { cast?: Record<string, unknown>; scenes?: Record<string, unknown> };
    const soft: string[] = [];
    const value: FilmDescriptions = { cast: {}, scenes: {} };
    for (const c of cast) {
      const d = typeof o.cast?.[c.id] === "string" ? String(o.cast[c.id]).trim() : "";
      const problems = d ? castDescriptionProblems(d, c, scenes.map((x) => x.line)) : [`cast ${c.id}: missing`];
      soft.push(...problems);
      if (d) value.cast[c.id] = d;
    }
    for (const s of scenes) {
      const d = typeof o.scenes?.[s.id] === "string" ? String(o.scenes[s.id]).trim() : "";
      const problems = d ? sceneDescriptionProblems(d).map((e) => `scenes ${s.id} ${e}`) : [`scenes ${s.id}: missing`];
      soft.push(...problems);
      if (d) value.scenes[s.id] = d;
    }
    return { value, errors: [], soft };
  };
}

/** One live call for a whole film (recorded when the provider records). */
export function describeFilm(script: string, cast: CastItem[], scenes: SceneDoc[], deps: Deps = {}) {
  return runWork(
    {
      department: "breakdown",
      target: "descriptions",
      system: SYSTEM,
      user: filmDescriptionsUser(script, cast, scenes),
      check: checkFilmDescriptions(cast, scenes),
      temperature: 0.4,
      replayKey: filmDescriptionsKey(script),
    },
    deps,
  );
}

/** In replay only: the film's recorded descriptions, if a description pass was recorded for this script. */
export async function storedDescriptions(script: string, provider: Provider): Promise<FilmDescriptions | undefined> {
  if (provider.name !== "replay") return undefined;
  // The answer that passed is the last attempt recorded.
  for (const attempt of [2, 1]) {
    try {
      const res = await provider.complete({ department: "breakdown", messages: [], replayKey: filmDescriptionsKey(script), attempt });
      const parsed = extractJson(res.text);
      if (!parsed.ok) continue;
      const o = parsed.value as Partial<FilmDescriptions>;
      return { cast: { ...(o.cast ?? {}) }, scenes: { ...(o.scenes ?? {}) } };
    } catch {
      /* no recording for this attempt */
    }
  }
  return undefined;
}
