/**
 * Replay check: drives the API routes with the request shapes the interface sends (src/studio/store.ts)
 * for the recorded project, in replay mode, and confirms every answer comes from a recording and
 * rebuilds the same film as fixtures/<id>/project.json.
 *
 *   node --no-warnings --import ./scripts/register.mjs scripts/replay-check.ts [id]
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

process.env.STUDIO_PROVIDER = "replay";
const id = process.argv[2] ?? "demo";
if (id !== "demo") process.env.STUDIO_REPLAY_DIR = path.join(process.cwd(), "fixtures", `replay-${id}`);

const { POST: breakdownPOST } = await import("@/app/api/studio/breakdown/route");
const { POST: drawPOST } = await import("@/app/api/studio/draw/route");
const { POST: animatePOST } = await import("@/app/api/studio/animate/route");
const { POST: notePOST } = await import("@/app/api/studio/note/route");
const { decodeEvents } = await import("@/server/ndjson");
const { applyOps } = await import("@/server/patch");
type Contract = typeof import("@/studio/contract");
type Project = import("@/studio/contract").Project;
type CastItem = import("@/studio/contract").CastItem;
type SceneDoc = import("@/studio/contract").SceneDoc;
type Receipt = import("@/studio/contract").Receipt;
type Change = import("@/studio/contract").Change;
void (null as unknown as Contract);

const recorded = JSON.parse(readFileSync(path.join(process.cwd(), "fixtures", id, "project.json"), "utf8")) as Project;
const receipts: Receipt[] = [];
const problems: string[] = [];

async function call(handler: (r: Request) => Promise<Response>, body: unknown): Promise<{ type: string; [k: string]: unknown }[]> {
  const res = await handler(new Request("http://local/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  const text = await res.text();
  const events = decodeEvents(text) as { type: string; [k: string]: unknown }[];
  for (const e of events) {
    if (e.type === "receipt") receipts.push(e.receipt as Receipt);
    if (e.type === "error") problems.push(`${String((body as { item?: { id: string } }).item?.id ?? "")} ${String(e.message)}`);
  }
  return events;
}

/* breakdown, as store.breakdown() sends it */
const bd = await call(breakdownPOST, { script: recorded.script });
let cast: CastItem[] = bd.filter((e) => e.type === "cast").map((e) => e.item as CastItem);
let scenes: SceneDoc[] = bd.filter((e) => e.type === "scene").map((e) => e.scene as SceneDoc);

/* drawing, as store.drawOne() sends it */
for (const item of [...cast]) {
  if (item.kind === "import") continue;
  const others = cast.filter((c) => c.id !== item.id).map(({ id: cid, name, kind, features }) => ({ id: cid, name, kind, features }));
  const ev = await call(drawPOST, { item: { ...item, status: "drawing" }, script: recorded.script, others });
  const spec = ev.find((e) => e.type === "spec")?.spec;
  cast = cast.map((c) => (c.id === item.id ? ({ ...c, spec, status: spec ? "ready" : "failed" } as CastItem) : c));
}

/* animation, as store.animateOne() sends it */
for (const [index, scene] of scenes.entries()) {
  const ev = await call(animatePOST, { scene: { ...scene, status: "animating" }, cast, script: recorded.script, index, total: scenes.length });
  const out = ev.find((e) => e.type === "scene")?.scene as SceneDoc | undefined;
  scenes = scenes.map((s) => (s.id === scene.id && out ? { ...out, status: "ready" } : s));
}

/* notes, as store.runNote() sends them, applied in order */
for (const n of recorded.notes.filter((x) => x.status === "applied" || x.status === "refused")) {
  const scene = n.scope.kind === "scene" ? scenes.find((s) => s.id === (n.scope as { sceneId: string }).sceneId) : undefined;
  const ev = await call(notePOST, { scope: n.scope, text: n.text, cast, scene });
  // Every turn: changes, then exactly one reply, then the refusal if any, then the receipt, then done.
  const order = ev.map((e) => e.type).filter((t) => t !== "change").join(",");
  if (!/^reply,(refused,)?receipt,done$/.test(order)) problems.push(`note "${n.text}": events ${order}`);
  for (const e of ev) {
    if (e.type !== "change") continue;
    for (const op of (e.change as Change).ops) {
      const one = { op: op.op, path: op.path, value: op.value };
      if (op.target.kind === "cast") cast = cast.map((c) => (c.id === op.target.id ? applyOps(c, [one]).doc : c));
      else scenes = scenes.map((s) => (s.id === op.target.id ? applyOps(s, [one]).doc : s));
    }
  }
}

const strip = <T extends object>(v: T) => JSON.parse(JSON.stringify(v, (k, val) => (k === "color" || k === "status" ? undefined : val))) as T;
const sameCast = isDeepStrictEqual(strip(cast), strip(recorded.cast));
const sameScenes = isDeepStrictEqual(strip(scenes), strip(recorded.scenes));
if (!sameScenes)
    for (const [i, s] of scenes.entries())
    if (!isDeepStrictEqual(strip([s]), strip([recorded.scenes[i]]))) {
      console.log(`differs: ${s.id}`);
      if (process.env.REPLAY_DIFF) writeFileSync(`${process.env.REPLAY_DIFF}/${id}-${s.id}.json`, JSON.stringify({ replayed: s, saved: recorded.scenes[i] }, null, 1));
    }
const live = receipts.filter((r) => r.provider !== "replay" && r.provider !== "code");
console.log(`requests answered: ${receipts.length} receipts (${receipts.filter((r) => r.provider === "replay").length} replay, ${receipts.filter((r) => r.provider === "code").length} code, ${live.length} live)`);
console.log(`same cast as ${id}/project.json: ${sameCast}; same scenes: ${sameScenes}`);
for (const p of problems) console.log(`FAIL ${p}`);
if (!sameCast || !sameScenes || live.length || problems.length) process.exitCode = 1;
