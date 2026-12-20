// Writes src/data/media.json: which real recordings / films exist in public/.
// Runs before studio and render, so dropping a file into public/rec/ swaps the placeholder.
// Also writes src/data/me.json: which presenter takes exist in public/me/ (<part>.webm, <part>.json, <part>.wav).
import { existsSync, writeFileSync, readdirSync, readFileSync } from "node:fs";
const rec = existsSync("public/rec") ? readdirSync("public/rec").filter((f) => f.endsWith(".mp4")) : [];
const out = { rec, rosaFilm: existsSync("public/film/rosa.mp4") };
writeFileSync("src/data/media.json", JSON.stringify(out, null, 2) + "\n");
console.log("media:", JSON.stringify(out));

const PARTS = ["pain", "product", "build", "nexus", "walkthrough", "feature"];
const me = {};
for (const p of PARTS) {
  const json = `public/me/${p}.json`;
  let meta = null;
  if (existsSync(json)) {
    try {
      meta = JSON.parse(readFileSync(json, "utf8"));
    } catch (e) {
      console.warn(`me: ${json} is not valid JSON, ignoring the take`);
    }
  }
  // A take needs its video AND its bbox; audio is independent.
  me[p] = { video: existsSync(`public/me/${p}.webm`) && !!meta, audio: existsSync(`public/me/${p}.wav`), meta };
}
writeFileSync("src/data/me.json", JSON.stringify(me, null, 2) + "\n");
console.log("me:", Object.entries(me).map(([k, v]) => `${k}${v.video ? "+v" : ""}${v.audio ? "+a" : ""}`).join(" "));
