import type { CastItem, Receipt, SceneDoc } from "@/studio/contract";
import { compileBlocking } from "../blocking";
import { animateSystem, animateUser } from "../prompts/animate";
import { paceScene } from "../pacing";
import { propProblems } from "../staging";
import { captionFor, repairScene, type Repaired } from "../validate";
import { describeScene, sceneDescriptionProblems } from "../describe";
import { getProvider } from "../providers";
import { storedDescriptions } from "./film-descriptions";
import { animateKey } from "./keys";
import { runWork, type Deps } from "./run";

type Obj = Record<string, unknown>;

/**
 * The model answers with a blocking (beats, lineups, acts); code stages it into clips and the
 * result is repaired and checked like any scene. A clip-level answer is still accepted.
 */
/** The model's on-screen description, when it is well formed. */
function modelDescription(o: Obj): { text?: string; problems: string[] } {
  const d = typeof o.description === "string" ? o.description.trim().replace(/\s+/g, " ") : "";
  if (!d) return { problems: ["description: give one or two short sentences of what the viewer sees"] };
  const problems = sceneDescriptionProblems(d);
  return problems.length ? { problems } : { text: d, problems };
}

/** `requireDescription`: a missing or ill-formed description is worth one retry (live runs; recordings predate it). */
export function checkAnimation(base: SceneDoc, cast: CastItem[], index: number, total = Infinity, opts: { requireDescription?: boolean } = {}) {
  return (json: unknown): Repaired<SceneDoc> & { notes?: string[]; soft: string[] } => {
    const o = (json && typeof json === "object" ? json : {}) as Obj;
    const proposed = typeof o.caption === "string" ? o.caption : typeof (o.caption as Obj | undefined)?.text === "string" ? String((o.caption as Obj).text) : "";
    const cap = captionFor(base.line, proposed);
    const desc = modelDescription(o);
    const soft = [...(cap.problem ? [`caption: ${cap.problem}`] : []), ...(opts.requireDescription ? desc.problems : [])];
    // The description is this answer's, never the one the scene had before.
    // Pacing by code: the scene ends soon after its last body clip and caption word (see pacing.ts).
    const described = (r: Repaired<SceneDoc>): Repaired<SceneDoc> => {
      const value = { ...paceScene(r.value, { last: index === total - 1 }) };
      delete value.description;
      return { ...r, value: desc.text ? { ...value, description: desc.text } : value };
    };
    if (!Array.isArray(o.beats) && Array.isArray(o.clips)) {
      const r = described(repairScene(json, { base, cast }));
      return { ...r, soft: [...soft, ...propProblems(r.value, cast, base)] };
    }
    // Props the blocking left unused are staged by code; the model is told once, for the record.
    const compiled = compileBlocking(json, { base, cast, index, last: index === total - 1 });
    if (process.env.STUDIO_DEBUG === "1" && compiled.notes.length) console.warn(`[studio] blocking ${base.id}: ${compiled.notes.join(" | ")}`);
    const r = described(repairScene(compiled.scene, { base, cast }));
    const staged = compiled.staged.map((st) => `props: ${st.split(":")[0]} is named in the line but no act uses it (code ${st.split(": ")[1]})`);
    return { ...r, notes: compiled.notes, soft: [...soft, ...staged, ...propProblems(r.value, cast, base)] };
  };
}

export async function animate(scene: SceneDoc, cast: CastItem[], script: string, index: number, total: number, deps: Deps = {}): Promise<{ scene: SceneDoc; receipt: Receipt }> {
  const provider = deps.provider ?? getProvider();
  const { value, receipt } = await runWork(
    {
      department: "animation",
      target: scene.id,
      system: animateSystem(),
      user: animateUser(scene, cast, script, index, total),
      check: checkAnimation(scene, cast, index, total, { requireDescription: provider.name !== "replay" }),
      temperature: 0.4,
      replayKey: animateKey(scene, cast, script),
    },
    { ...deps, provider },
  );
  // What happens on screen: the model's, else the film's recorded description (replay), else code's from the staged clips.
  const stored = value.description ? undefined : (await storedDescriptions(script, provider))?.scenes[scene.id];
  return { scene: { ...value, description: value.description ?? stored ?? describeScene(value, cast) }, receipt };
}
