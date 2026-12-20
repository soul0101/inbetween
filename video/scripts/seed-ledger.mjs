// Seeds src/data/ledger.json from an Inbetween project's receipts.
// Default: scripts/rosa-session.project.json, the project recorded in public/rec/ (its export is public/film/rosa.mp4).
// After a Claude-on run, re-run with that project: node scripts/seed-ledger.mjs <project.json>
// The Opus baseline uses the app's own rates (src/studio/prices.ts): same tokens at Claude Opus 5.5 list prices.
import { readFileSync, writeFileSync } from "node:fs";
const src = process.argv[2] ?? "scripts/rosa-session.project.json";
const p = JSON.parse(readFileSync(src, "utf8"));
const OPUS = { input: 4, output: 20 }; // USD per 1M tokens, BASELINE_MODEL in src/studio/prices.ts
const NAMES = [
  [/^claude-opus-5-5/, "Claude Opus 5.5", "claude"],
  [/^claude-sonnet/, "Claude Sonnet 5.5", "claude"],
  [/^deepseek-v4p1-flash/, "DeepSeek V4.1 Flash", "deepseek"],
  [/^glm-5p3-flash/, "GLM 5.3 Flash", "glm"],
  [/^glm-5p3/, "GLM 5.3", "glm"],
  [/^kimi/, "Kimi K3", "kimi"],
];
const nice = (m) => {
  const id = m.split("→").pop().trim().replace(/^accounts\/[^/]+\/(models|routers)\//, "");
  const hit = NAMES.find(([re]) => re.test(id));
  return { id, name: hit ? hit[1] : id, family: hit ? hit[2] : "other" };
};
const label = (r) => {
  const t = r.target ?? "";
  if (r.department === "breakdown") return "Read the script";
  if (r.department === "animation") return `Stage scene ${t.replace("scene-", "")}`;
  if (r.department === "notes" && /^scene-/.test(t)) return `Note on scene ${t.replace("scene-", "")}`;
  const c = (p.cast ?? []).find((x) => x.id === t);
  const name = c?.name ?? t;
  const ref = c?.kind === "character" && !/^the /i.test(name) ? name : name.replace(/^the /i, "").toLowerCase();
  const the = ref === name ? "" : "the ";
  if (r.department === "notes") return `Note on ${the}${ref}`;
  return `${c?.kind === "prop" ? "Draw" : "Design"} ${the}${ref}`;
};
const jobs = p.receipts
  .filter((r) => r.provider !== "code")
  .map((r) => {
    const m = nice(r.model);
    return {
      label: label(r),
      department: r.department,
      model: m.name,
      modelId: m.id,
      family: m.family,
      ms: r.ms,
      cost: Number((r.cost ?? 0).toFixed(6)),
      opusCost: Number((((r.inputTokens ?? 0) * OPUS.input + (r.outputTokens ?? 0) * OPUS.output) / 1e6).toFixed(6)),
      attempts: r.attempts ?? 1,
    };
  });
const out = {
  _note: "Seeded from " + src + " (open-models-only run; the same project as the screen recordings and public/film/rosa.mp4). Refresh with scripts/seed-ledger.mjs.",
  source: src,
  baseline: { model: "Claude Opus 5.5", ratesPerMTok: OPUS, isEstimate: true },
  jobs,
};
writeFileSync("src/data/ledger.json", JSON.stringify(out, null, 2) + "\n");
const sum = (k) => jobs.reduce((a, j) => a + j[k], 0);
console.log(jobs.length, "jobs", "cost", sum("cost").toFixed(4), "opus", sum("opusCost").toFixed(4), "ms", sum("ms"));
console.log(jobs.map((j) => j.label + " | " + j.model).join("\n"));
