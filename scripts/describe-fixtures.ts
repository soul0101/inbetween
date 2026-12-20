/**
 * Writes cast and scene descriptions into a recorded film: one live Nexus call per film (model "auto"),
 * recorded next to the film's other recordings so a replayed run serves the same descriptions with
 * no live call. Changes only `description` fields in fixtures/<id>/project.json.
 *
 *   node --no-warnings --import ./scripts/register.mjs scripts/describe-fixtures.ts [demo ship bakery]
 */
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Project } from "@/studio/contract";
import { describeFilm, filmDescriptionsKey } from "@/server/departments/film-descriptions";
import { scriptKey } from "@/server/departments/keys";
import { createNexusProvider, createRecordProvider, recordingKey } from "@/server/providers";

const root = process.cwd();
if (existsSync(path.join(root, ".env.local"))) process.loadEnvFile(path.join(root, ".env.local"));
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ["demo", "ship", "bakery"];

for (const id of ids) {
  const file = path.join(root, "fixtures", id, "project.json");
  const project = JSON.parse(readFileSync(file, "utf8")) as Project;
  const dir = path.join(root, "fixtures", id === "demo" ? "replay" : `replay-${id}`);
  // A replay reads the last attempt recorded: clear this pass's earlier recordings (and the first version's) first.
  for (const replayKey of [filmDescriptionsKey(project.script), { describe: "film", script: scriptKey(project.script) }])
    for (const attempt of [1, 2]) {
      const old = path.join(dir, `breakdown-${recordingKey({ department: "breakdown", messages: [], replayKey, attempt })}.json`);
      if (existsSync(old)) unlinkSync(old);
    }
  const provider = createRecordProvider(createNexusProvider(), dir);
  const { value, receipt } = await describeFilm(project.script, project.cast, project.scenes, { provider });
  for (const c of project.cast) if (value.cast[c.id]) c.description = value.cast[c.id];
  for (const s of project.scenes) if (value.scenes[s.id]) s.description = value.scenes[s.id];
  writeFileSync(file, JSON.stringify(project, null, 2));
  const missing = [...project.cast.filter((c) => !value.cast[c.id]).map((c) => c.id), ...project.scenes.filter((s) => !value.scenes[s.id]).map((s) => s.id)];
  console.log(`${id}: ${receipt.model}, ${receipt.ms} ms, $${receipt.cost ?? "?"}, attempts ${receipt.attempts}${missing.length ? `; kept the old description for ${missing.join(", ")}` : ""}`);
}
