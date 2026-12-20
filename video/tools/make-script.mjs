// Regenerates script.js from src/data/subtitles.json + src/timing.ts PARTS.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, "..", "src");
const ts = fs.readFileSync(path.join(src, "timing.ts"), "utf8");
const block = ts.match(/export const PARTS\s*=\s*\{([\s\S]*?)\}\s*as const/)[1];
const parts = [];
for (const m of block.matchAll(/(\w+)\s*:\s*\{\s*start\s*:\s*([\d.]+)\s*,\s*dur\s*:\s*([\d.]+)\s*\}/g))
  parts.push({ id: m[1], start: +m[2], dur: +m[3] });
const subs = JSON.parse(fs.readFileSync(path.join(src, "data/subtitles.json"), "utf8"));
const out = parts.map((p) => {
  const cues = subs.cues
    .filter((c) => c.part === p.id && !c.onScreen)
    .map((c) => ({ at: c.at, end: c.end, text: c.text }));
  // A script longer than the current cut wins: the visuals are retimed to the recorded voice afterwards.
  const dur = Math.max(p.dur, ...cues.map((c) => Math.round((c.end + 0.8) * 10) / 10));
  return { ...p, dur, cues };
});
fs.writeFileSync(path.join(here, "script.js"), "window.SCRIPT = " + JSON.stringify(out, null, 1) + ";\n");
console.log(out.map((p) => `${p.id}: ${p.cues.length} cues, ${p.dur}s`).join("\n"));
