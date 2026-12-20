/**
 * Re-asks the animation department for one scene of a saved project, live, and puts the new scene
 * and its receipt in place (the old animation receipt for that scene is replaced). The cast is the
 * one the scene was first animated with: character notes applied later are undone for the request.
 * Refuses a scene that a saved note patched (its ops would no longer fit).
 *
 *   TRY_ID=ship node --no-warnings --import ./scripts/register.mjs scripts/restage-scene.ts scene-4
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { CastItem, Project, SceneDoc } from "@/studio/contract";
import { animate } from "@/server/departments/animate";
import { applyOps } from "@/server/patch";
import { getProvider, type Provider } from "@/server/providers";
import { checkScene } from "@/server/validate";
import { hasNexusKey, providerMode } from "@/server/env";

const root = process.cwd();
if (existsSync(path.join(root, ".env.local"))) process.loadEnvFile(path.join(root, ".env.local"));
if (!process.env.STUDIO_PROVIDER) process.env.STUDIO_PROVIDER = "record";
const id = process.env.TRY_ID?.trim() || "demo";
if (id !== "demo" && !process.env.STUDIO_REPLAY_DIR) process.env.STUDIO_REPLAY_DIR = path.join(root, "fixtures", `replay-${id}`);
const sceneId = process.argv[2];
const file = path.join(root, "fixtures", id, "project.json");
const project = JSON.parse(readFileSync(file, "utf8")) as Project;
const index = project.scenes.findIndex((s) => s.id === sceneId);
if (index < 0) throw new Error(`no ${sceneId} in ${id}`);
if (project.notes.some((n) => n.status === "applied" && n.changes.some((c) => c.ops.some((o) => o.target.kind === "scene" && o.target.id === sceneId))))
  throw new Error(`${sceneId} was patched by a note; re-run the whole project instead`);
const mode = providerMode();
if (mode !== "replay" && !hasNexusKey()) throw new Error("FIREWORKS_API_KEY is empty");

// The cast as it was when scenes were animated: undo applied cast notes, newest first.
let cast: CastItem[] = project.cast;
for (const n of [...project.notes].reverse()) {
  if (n.status !== "applied") continue;
  for (const ch of [...n.changes].reverse())
    for (const op of ch.inverse ?? []) {
      if (op.target.kind !== "cast") continue;
      cast = cast.map((c) => (c.id === op.target.id ? (applyOps(c, [{ op: op.op, path: op.path, value: op.value }]).doc as CastItem) : c));
    }
}

let liveCalls = 0;
const inner = getProvider(mode);
const provider: Provider = {
  name: inner.name,
  async complete(req, opts) {
    const res = await inner.complete(req, opts);
    if (res.meta.provider === "nexus") liveCalls++;
    return res;
  },
};
const old = project.scenes[index];
const base: SceneDoc = { ...old, status: "empty", duration: 5, actors: [], clips: [], camera: [] };
delete base.caption;
delete base.error;
const out = await animate(base, cast, project.script, index, project.scenes.length, { provider });
const scene: SceneDoc = { ...out.scene, status: "ready" };
const problems = checkScene(scene, project.cast);
if (problems.length) throw new Error(problems.join("\n"));
project.scenes[index] = scene;
const at = project.receipts.findIndex((r) => r.department === "animation" && r.target === sceneId);
if (at >= 0) project.receipts[at] = out.receipt;
else project.receipts.push(out.receipt);
writeFileSync(file, JSON.stringify(project, null, 2));
console.log(`${id} ${sceneId}: ${out.receipt.provider} ${out.receipt.model}, ${out.receipt.attempts} attempt(s), live calls ${liveCalls}; saved ${path.relative(root, file)}`);
