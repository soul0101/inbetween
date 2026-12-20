/**
 * Evidence run: the whole pipeline on DEMO_SCRIPT, then two notes.
 * Writes fixtures/demo/project.json and prints what each department cost.
 *
 *   node --no-warnings --import ./scripts/register.mjs scripts/try.ts            # record (live Nexus, saves recordings)
 *   STUDIO_PROVIDER=replay node --no-warnings --import ./scripts/register.mjs scripts/try.ts   # rebuild from recordings
 *   STUDIO_RECORD_REUSE=1 ...                                 # reuse recordings that exist, record the rest
 *   TRY_SCRIPT=path/to/script.txt TRY_ID=ship ...             # another script: fixtures/<id>/project.json, recordings in fixtures/replay-<id>
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { CastItem, Change, Note, Project, Receipt, SceneDoc, Scope } from "@/studio/contract";
import { DEMO_SCRIPT } from "@/studio/contract";
import { breakdown } from "@/server/departments/breakdown";
import { drawCharacter, drawPlace, drawProp, fitSkeleton } from "@/server/departments/draw";
import { animate } from "@/server/departments/animate";
import { note } from "@/server/departments/note";
import { applyOps } from "@/server/patch";
import { defaultReplayDir, getProvider, usedRecordings, type Provider } from "@/server/providers";
import { castItemSchema, sceneDocSchema } from "@/server/schemas";
import { checkScene } from "@/server/validate";
import { hasNexusKey, providerMode } from "@/server/env";
import { actingReport } from "@/server/blocking";
import { familyOfHex } from "@/server/casting";
import { UNITS_PER_CM } from "@/server/propsize";

const root = process.cwd();
if (existsSync(path.join(root, ".env.local"))) process.loadEnvFile(path.join(root, ".env.local"));
if (!process.env.STUDIO_PROVIDER) process.env.STUDIO_PROVIDER = "record";
const PROJECT_ID = process.env.TRY_ID?.trim() || "demo";
const isDemo = PROJECT_ID === "demo";
const SCRIPT = isDemo ? DEMO_SCRIPT : readFileSync(process.env.TRY_SCRIPT ?? "", "utf8").trim();
if (!isDemo && !process.env.STUDIO_REPLAY_DIR) process.env.STUDIO_REPLAY_DIR = path.join(root, "fixtures", `replay-${PROJECT_ID}`);
const mode = providerMode();
if (mode !== "replay" && !hasNexusKey()) {
  console.error("FIREWORKS_API_KEY is empty: set it in .env.local, or run with STUDIO_PROVIDER=replay.");
  process.exit(2);
}

let liveCalls = 0;
const base = getProvider(mode);
const provider: Provider = {
  name: base.name,
  async complete(req, opts) {
    const res = await base.complete(req, opts);
    if (res.meta.provider === "nexus") liveCalls++;
    return res;
  },
};
const deps = { provider };

async function pool<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

const receipts: Receipt[] = [];
const failures: string[] = [];
const started = Date.now();

console.log(`provider mode: ${mode}`);
const bd = await breakdown(SCRIPT, deps);
receipts.push(bd.receipt);
console.log(`breakdown: "${bd.title}", ${bd.cast.length} cast, ${bd.scenes.length} scenes`);

const refs = (except: string) => bd.cast.filter((c) => c.id !== except).map(({ id, name, kind, features }) => ({ id, name, kind, features }));
let cast: CastItem[] = await pool(bd.cast, 3, async (item): Promise<CastItem> => {
  try {
    if (item.kind === "character") {
      const out = await drawCharacter(item, SCRIPT, refs(item.id), deps);
      receipts.push(out.receipt);
      const fit = fitSkeleton(item, out.spec);
      receipts.push(fit.receipt);
      if (!fit.pass) console.log(`  screen test for ${item.id}: ${fit.failures.slice(0, 3).join("; ")}`);
      return { ...item, spec: out.spec, status: "ready" };
    }
    if (item.kind === "prop") {
      const out = await drawProp(item, SCRIPT, refs(item.id), deps);
      receipts.push(out.receipt);
      return { ...item, spec: out.spec, status: "ready" };
    }
    if (item.kind === "place") {
      const out = await drawPlace(item, SCRIPT, refs(item.id), deps);
      receipts.push(out.receipt);
      return { ...item, spec: out.spec, status: "ready" };
    }
    return item;
  } catch (err) {
    failures.push(`draw ${item.id}: ${(err as Error).message}`);
    if ((err as { receipt?: Receipt }).receipt) receipts.push((err as { receipt: Receipt }).receipt);
    return { ...item, status: "failed", error: (err as Error).message };
  }
});

let scenes: SceneDoc[] = await pool(bd.scenes, 3, async (scene, i): Promise<SceneDoc> => {
  try {
    const out = await animate(scene, cast, SCRIPT, i, bd.scenes.length, deps);
    receipts.push(out.receipt);
    return out.scene;
  } catch (err) {
    failures.push(`animate ${scene.id}: ${(err as Error).message}`);
    if ((err as { receipt?: Receipt }).receipt) receipts.push((err as { receipt: Receipt }).receipt);
    return { ...scene, status: "failed", error: (err as Error).message };
  }
});

/* notes */
const founder = cast.find((c) => c.kind === "character" && /founder/i.test(`${c.id} ${c.name}`)) ?? cast.find((c) => c.kind === "character")!;
const handsIdx = Math.max(0, scenes.findIndex((s) => /quick hands/i.test(s.line)));
// A blocking note: the first scene with the founder and someone else on stage.
const pairIdx = scenes.findIndex((s) => s.status === "ready" && s.actors.some((a) => a.rig === founder?.id) && s.actors.filter((a) => cast.find((c) => c.id === a.rig)?.kind === "character").length >= 2);
const notes: Note[] = [];

function applyChanges(changes: Change[]): Change[] {
  return changes.map((ch) => {
    const inverse: Change["ops"] = [];
    for (const op of ch.ops) {
      const one = { op: op.op, path: op.path, value: op.value };
      if (op.target.kind === "cast") {
        const i = cast.findIndex((c) => c.id === op.target.id);
        const r = applyOps(cast[i], [one]);
        cast = cast.map((c, j) => (j === i ? r.doc : c));
        inverse.unshift(...r.inverse.map((o) => ({ ...o, target: op.target })));
      } else {
        const i = scenes.findIndex((s) => s.id === op.target.id);
        const r = applyOps(scenes[i], [one]);
        scenes = scenes.map((s, j) => (j === i ? r.doc : s));
        inverse.unshift(...r.inverse.map((o) => ({ ...o, target: op.target })));
      }
    }
    return { ...ch, inverse };
  });
}

async function runNote(scope: Scope, text: string, scene?: SceneDoc) {
  const at = new Date().toISOString();
  try {
    const out = await note(scope, text, cast, scene, deps);
    receipts.push(out.receipt);
    const changes = out.kind === "changes" ? out.changes : [];
    if (out.kind === "refused") notes.push({ id: `note-${notes.length + 1}`, scope, text, status: "refused", changes: [], undone: [], message: out.message, reply: out.reply, at });
    else notes.push({ id: `note-${notes.length + 1}`, scope, text, status: "applied", changes: applyChanges(changes), undone: [], reply: out.reply, at });
    console.log(`note "${text}": ${out.kind === "refused" ? `refused (${out.message})` : changes.map((c) => c.summary).join(" / ")} | reply: ${out.reply}`);
  } catch (err) {
    failures.push(`note "${text}": ${(err as Error).message}`);
    if ((err as { receipt?: Receipt }).receipt) receipts.push((err as { receipt: Receipt }).receipt);
    notes.push({ id: `note-${notes.length + 1}`, scope, text, status: "failed", changes: [], undone: [], message: (err as Error).message, at });
  }
}

/** A character note that visibly changes the character, whatever the breakdown produced. */
function characterNote(c: CastItem): string {
  const pron = /\bshe\b|\bher\b/i.test(SCRIPT) ? "her" : /\bhe\b|\bhis\b/i.test(SCRIPT) ? "him" : "them";
  const worn = [...c.features, ...(c.kind === "character" && c.spec ? [...(c.spec.extras ?? []).map((e) => `${e.label} ${e.id}`), c.spec.face?.glasses !== "none" ? "glasses" : ""] : [])].join(" ").toLowerCase();
  const options: [RegExp, string][] = [
    [/scarf/, "a red scarf"],
    [/beanie|hat|cap/, "a yellow beanie"],
    [/glasses/, "round glasses"],
    [/bow ?tie|tie\b/, "a green bow tie"],
  ];
  const pick = options.find(([re]) => !re.test(worn)) ?? options[0];
  return `Give ${pron} ${pick[1]}`;
}

if (founder?.kind === "character" && founder.spec) await runNote({ kind: "character", castId: founder.id }, characterNote(founder));
if (isDemo && scenes[handsIdx]?.status === "ready") await runNote({ kind: "scene", sceneId: scenes[handsIdx].id }, "Make them arrive one after another, and faster", scenes[handsIdx]);
if (isDemo && pairIdx >= 0) await runNote({ kind: "scene", sceneId: scenes[pairIdx].id, castId: founder.id }, "Move her to the right", scenes[pairIdx]);

/* validate and save */
const project: Project = { id: PROJECT_ID, version: 1, title: bd.title, script: SCRIPT, cast, scenes, notes, receipts };
const problems: string[] = [];
for (const c of cast) if (!castItemSchema.safeParse(c).success) problems.push(`cast ${c.id} does not match the contract`);
for (const s of scenes) {
  if (!sceneDocSchema.safeParse(s).success) problems.push(`${s.id} does not match the contract`);
  else if (s.status === "ready") problems.push(...checkScene(s, cast).map((e) => `${s.id}: ${e}`));
}
mkdirSync(path.join(root, "fixtures", PROJECT_ID), { recursive: true });
const file = path.join(root, "fixtures", PROJECT_ID, "project.json");
writeFileSync(file, JSON.stringify(project, null, 2));

/* direction report: the look of each character, the size of each prop, the acting in each scene */
console.log("\ncast:");
for (const c of cast) {
  if (c.kind === "character" && c.spec)
    console.log(`  ${c.id.padEnd(16)} top ${c.spec.top.style} ${c.spec.top.color} (${familyOfHex(c.spec.top.color) ?? "?"}), hair ${c.spec.hair.style} ${c.spec.hair.color}, build h${c.spec.build.height} w${c.spec.build.width}, extras [${c.spec.extras.map((e) => `${e.label}@${e.attach}`).join(", ")}]  features: ${c.features.join(", ")}`);
  else if (c.kind === "prop" && c.spec)
    console.log(`  ${c.id.padEnd(16)} prop ${c.spec.width}x${c.spec.height} scale ${c.spec.scale ?? 1} = ${Math.round((Math.max(c.spec.width, c.spec.height) * (c.spec.scale ?? 1)) / UNITS_PER_CM)} cm, ${c.spec.grip ? "grip" : "floor"}  features: ${c.features.join(", ")}`);
}
console.log("places:");
for (const c of cast) {
  if (c.kind !== "place" || !c.spec) continue;
  const by = (pl: string) => c.spec!.pieces.filter((p) => p.plane === pl).length;
  const sceneIds = scenes.filter((s) => s.place === c.id).map((s) => s.id.replace("scene-", ""));
  console.log(`  ${c.id.padEnd(16)} ${c.spec.kind} ${c.spec.time}, wall ${c.spec.wall?.color ?? "-"} ${c.spec.wall?.pattern ?? ""}, ground ${c.spec.ground.color} ${c.spec.ground.pattern}, view ${c.spec.view}; ${c.spec.pieces.length} pieces (wall ${by("wall")}, mid ${by("mid")}, floor ${by("floor")}, front ${by("front")}, drawn ${c.spec.pieces.filter((p) => p.kind === "drawn").length}); scenes ${sceneIds.join(",") || "none"}  features: ${c.features.join(", ")}`);
}
console.log("scenes:");
for (const s of scenes) {
  if (s.status !== "ready") continue;
  const rep = actingReport(s, cast);
  const faces = s.clips.filter((c) => c.verb === "emote").map((c) => `${c.actor}:${c.params?.emotion}`);
  const fore = s.actors.filter((a) => a.row === "fore").map((a) => a.id);
  console.log(`  ${s.id} ${s.duration}s @${s.place ?? "-"}${s.time ? `/${s.time}` : ""}, ${s.clips.length} clips, faces [${faces.join(" ")}], fore [${fore.join(" ")}]; ${rep.map((r) => `${r.actor} ${r.clips} clips idle≤${r.idle}s`).join("; ")}`);
}

/* table */
const rows = receipts.map((r) => [r.department, r.target ?? "-", r.provider, r.model, String(r.ms), String(r.inputTokens), String(r.outputTokens), r.cost === undefined ? "-" : `$${r.cost.toFixed(5)}`, String(r.attempts)]);
const head = ["department", "target", "provider", "served model", "ms", "in tok", "out tok", "cost", "attempts"];
const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i])).join("  ");
console.log("\n" + line(head));
console.log(widths.map((w) => "-".repeat(w)).join("  "));
for (const r of rows) console.log(line(r));
const totalCost = receipts.reduce((s, r) => s + (r.cost ?? 0), 0);
console.log(`\nreceipts ${receipts.length}, live Nexus calls ${liveCalls}, total cost $${totalCost.toFixed(5)}, wall ${((Date.now() - started) / 1000).toFixed(1)}s`);
console.log(`ready scenes ${scenes.filter((s) => s.status === "ready").length}/${scenes.length}, drawn cast ${cast.filter((c) => c.status === "ready").length}/${cast.length}`);
console.log(`saved ${path.relative(root, file)}`);
if (mode === "record" && failures.length === 0 && process.env.TRY_NO_PRUNE !== "1") {
  // Keep only the recordings this run used, so replay never serves a stale answer.
  const dir = defaultReplayDir();
  const stale = readdirSync(dir).filter((f) => f.endsWith(".json") && !usedRecordings.has(path.resolve(dir, f)));
  for (const f of stale) unlinkSync(path.join(dir, f));
  console.log(`recordings kept ${usedRecordings.size}, pruned ${stale.length}`);
}
if (failures.length || problems.length) {
  for (const f of [...failures, ...problems]) console.log(`FAIL ${f}`);
  process.exitCode = 1;
}
