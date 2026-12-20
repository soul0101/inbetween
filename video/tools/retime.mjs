// usage: node retime.mjs <part>   (proposes new cue times from public/me/<part>.words.json; never edits subtitles.json)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const part = process.argv[2];
if (!part) { console.error("usage: node retime.mjs <part>"); process.exit(1); }
const me = path.join(here, "..", "public", "me");
const subs = JSON.parse(fs.readFileSync(path.join(here, "..", "src/data/subtitles.json"), "utf8"));
const ts = fs.readFileSync(path.join(here, "..", "src/timing.ts"), "utf8");
const pm = ts.match(new RegExp(part + "\\s*:\\s*\\{\\s*start\\s*:\\s*([\\d.]+)\\s*,\\s*dur\\s*:\\s*([\\d.]+)"));
if (!pm) { console.error("unknown part " + part); process.exit(1); }
const partDur = +pm[2];
const spoken = JSON.parse(fs.readFileSync(path.join(me, part + ".words.json"), "utf8")).words;

const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
function numWords(n) {
  if (n < 20) return [ONES[n]];
  if (n < 100) return n % 10 ? [TENS[Math.floor(n / 10)], ONES[n % 10]] : [TENS[n / 10]];
  if (n < 1000) return [ONES[Math.floor(n / 100)], "hundred", ...(n % 100 ? numWords(n % 100) : [])];
  return [String(n)];
}
function toks(s) {
  return s.toLowerCase().replace(/(\d+)/g, (m) => " " + numWords(+m).join(" ") + " ")
    .replace(/[^a-z0-9\s']/g, " ").replace(/'/g, "").split(/\s+/).filter(Boolean);
}
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const sim = (a, b) => (a === b ? 1 : 1 - lev(a, b) / Math.max(a.length, b.length));

const cues = subs.cues.map((c, i) => ({ ...c, idx: i })).filter((c) => c.part === part && !c.onScreen);
// spoken words: whisper may glue "eighty-eight" -> split
const sp = [];
for (const w of spoken) {
  const t = toks(w.word);
  t.forEach((x, k) => sp.push({ t: x, start: w.start + ((w.end - w.start) * k) / t.length, end: w.start + ((w.end - w.start) * (k + 1)) / t.length }));
}
const sc = [];
cues.forEach((c, ci) => toks(c.text).forEach((t) => sc.push({ t, ci })));

// global alignment (Needleman-Wunsch), fuzzy match
const n = sc.length, m = sp.length, GAP = -1;
const S = (i, j) => { const s = sim(sc[i].t, sp[j].t); return s >= 0.99 ? 2 : s >= 0.7 ? 1 : -2; };
const D = Array.from({ length: n + 1 }, () => new Float32Array(m + 1));
for (let i = 1; i <= n; i++) D[i][0] = i * GAP;
for (let j = 1; j <= m; j++) D[0][j] = 0; // leading ad-libs/silence in speech are free
for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++)
  D[i][j] = Math.max(D[i - 1][j - 1] + S(i - 1, j - 1), D[i - 1][j] + GAP, D[i][j - 1] + (i === n ? 0 : GAP * 0.5));
const match = Array(n).fill(-1);
let i = n, j = m;
while (i > 0 && j > 0) {
  const sc_ = S(i - 1, j - 1);
  if (D[i][j] === D[i - 1][j - 1] + sc_) { if (sc_ > 0) match[i - 1] = j - 1; i--; j--; }
  else if (D[i][j] === D[i - 1][j] + GAP) i--;
  else j--;
}

const LEAD = 0.1, TAIL = 0.3;
const res = cues.map((c, ci) => {
  const idxs = sc.map((s, k) => (s.ci === ci && match[k] >= 0 ? match[k] : -1)).filter((k) => k >= 0);
  const total = sc.filter((s) => s.ci === ci).length;
  if (!idxs.length) return { cue: c.idx, text: c.text, oldAt: c.at, oldEnd: c.end, newAt: null, newEnd: null, matched: `0/${total}` };
  const a = sp[Math.min(...idxs)].start, b = sp[Math.max(...idxs)].end;
  return { cue: c.idx, text: c.text, oldAt: c.at, oldEnd: c.end, newAt: +Math.max(0, a - LEAD).toFixed(2), newEnd: +(b + TAIL).toFixed(2), matched: `${idxs.length}/${total}` };
});
// keep cues from overlapping: end <= next.at (unless the original also abutted/overlapped)
for (let k = 0; k + 1 < res.length; k++) {
  const a = res[k], b = res[k + 1];
  if (a.newEnd != null && b.newAt != null && a.newEnd > b.newAt) a.newEnd = +Math.max(a.newAt + 0.3, b.newAt).toFixed(2);
}
const lastWord = spoken.length ? spoken[spoken.length - 1].end : 0;
const lastCue = [...res].reverse().find((r) => r.newEnd != null);
const speechEnd = lastCue ? lastCue.newEnd : lastWord;
const report = {
  part, partDuration: partDur, speechEndsAt: +lastWord.toFixed(2), proposedLastCueEnd: speechEnd,
  overrun: speechEnd > partDur ? +(speechEnd - partDur).toFixed(2) : 0,
  unmatchedCues: res.filter((r) => r.newAt == null).map((r) => r.cue),
  cues: res,
};
fs.writeFileSync(path.join(here, `retime-${part}.json`), JSON.stringify(report, null, 1));
if (fs.existsSync(me)) fs.writeFileSync(path.join(me, `${part}.retime.json`), JSON.stringify(report, null, 1));

const f = (x) => (x == null ? "  -  " : x.toFixed(2).padStart(5));
console.log(`retime ${part}  (part length ${partDur}s, last word ends ${lastWord.toFixed(2)}s)`);
console.log("cue  old at/end   new at/end   match  text");
for (const r of res) console.log(`${String(r.cue).padStart(3)}  ${f(r.oldAt)}/${f(r.oldEnd)}  ${f(r.newAt)}/${f(r.newEnd)}  ${r.matched.padStart(5)}  ${r.text.slice(0, 50)}`);
console.log(report.overrun ? `OVERRUN: speech runs ${report.overrun}s past the part's ${partDur}s` : `fits: speech ends ${(partDur - speechEnd).toFixed(2)}s before the part ends`);
if (report.unmatchedCues.length) console.log("unmatched cues (not spoken / not recognised): " + report.unmatchedCues.join(", "));
