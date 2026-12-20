// Local recorder: serves the teleprompter/recorder page, accepts takes, runs tools/process.sh on them.
// Plain Node, no deps, bound to 127.0.0.1 only.  usage: node tools/recorder/server.mjs [--open]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const tools = path.join(here, "..");
const me = path.join(tools, "..", "public", "me");
const raw = path.join(me, "raw");
const logs = path.join(here, "logs");
const PORT = +process.env.PORT || 4545, HOST = "127.0.0.1";
fs.mkdirSync(raw, { recursive: true });
fs.mkdirSync(logs, { recursive: true });

spawnSync(process.execPath, [path.join(tools, "make-script.mjs")], { stdio: "ignore" });
const PARTS = JSON.parse(fs.readFileSync(path.join(tools, "script.js"), "utf8").replace(/^window\.SCRIPT\s*=\s*/, "").replace(/;\s*$/, "")).map((p) => p.id);

const busy = new Map(); // part -> "queued" | "processing"
const queue = [];
let running = false;

const mtime = (f) => (fs.existsSync(f) ? fs.statSync(f).mtimeMs : 0);
function status(part) {
  const rawF = path.join(raw, `${part}.webm`);
  if (busy.has(part)) return { state: busy.get(part) };
  if (!fs.existsSync(rawF)) return { state: "none" };
  const err = path.join(logs, `${part}.error`);
  if (mtime(err) > mtime(rawF)) return { state: "error", message: fs.readFileSync(err, "utf8").slice(-300) };
  if (mtime(path.join(me, `${part}.retime.json`)) > mtime(rawF)) return { state: "ready" };
  return { state: "recorded" };
}

function pump() {
  if (running || !queue.length) return;
  running = true;
  const part = queue.shift();
  busy.set(part, "processing");
  const log = fs.openSync(path.join(logs, `${part}.log`), "w");
  try { fs.unlinkSync(path.join(logs, `${part}.error`)); } catch {}
  const p = spawn("bash", [path.join(tools, "process.sh"), part, path.join(raw, `${part}.webm`)], {
    stdio: ["ignore", log, log],
    env: { ...process.env, NODE: process.execPath, PATH: `${path.dirname(process.execPath)}:/opt/homebrew/bin:${process.env.PATH}` },
  });
  p.on("close", (code) => {
    busy.delete(part);
    if (code !== 0) fs.writeFileSync(path.join(logs, `${part}.error`), `process.sh exited ${code}\n` + fs.readFileSync(path.join(logs, `${part}.log`), "utf8").slice(-600));
    running = false; pump();
  });
}

const send = (res, code, body, type = "application/json") => { res.writeHead(code, { "content-type": type, "cache-control": "no-store" }); res.end(body); };

http.createServer((req, res) => {
  const u = new URL(req.url, `http://${HOST}:${PORT}`);
  // refuse requests whose Host is not us (DNS-rebinding guard)
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || "")) return send(res, 403, "{}");
  if (req.method === "GET" && u.pathname === "/") return send(res, 200, fs.readFileSync(path.join(here, "index.html")), "text/html; charset=utf-8");
  if (req.method === "GET" && u.pathname === "/script.js") return send(res, 200, fs.readFileSync(path.join(tools, "script.js")), "text/javascript");
  if (req.method === "GET" && u.pathname === "/status")
    return send(res, 200, JSON.stringify(Object.fromEntries(PARTS.map((p) => [p, status(p)]))));
  const m = u.pathname.match(/^\/upload\/([a-z]+)$/);
  if (req.method === "POST" && m && PARTS.includes(m[1])) {
    const part = m[1];
    if (busy.has(part)) return send(res, 409, JSON.stringify({ error: "part is being processed" }));
    const tmp = path.join(raw, `${part}.webm.part`);
    const out = fs.createWriteStream(tmp);
    req.pipe(out);
    out.on("finish", () => {
      fs.renameSync(tmp, path.join(raw, `${part}.webm`));
      const meta = { offset: +u.searchParams.get("offset") || 0, beepEnd: +u.searchParams.get("beepEnd") || null,
        speed: +u.searchParams.get("speed") || 1, recordedAt: new Date().toISOString() };
      fs.writeFileSync(path.join(raw, `${part}.meta.json`), JSON.stringify(meta, null, 1));
      busy.set(part, "queued"); queue.push(part); pump();
      send(res, 200, JSON.stringify({ ok: true, meta }));
    });
    out.on("error", (e) => send(res, 500, JSON.stringify({ error: String(e) })));
    return;
  }
  send(res, 404, "{}");
}).on("error", (e) => {
  if (e.code === "EADDRINUSE") { console.log(`already running at http://${HOST}:${PORT}`); if (process.argv.includes("--open")) openBrowser(); process.exit(0); }
  throw e;
}).listen(PORT, HOST, () => {
  console.log(`Recorder at http://${HOST}:${PORT}   (Ctrl+C to quit)`);
  if (process.argv.includes("--open")) openBrowser();
});

function openBrowser() {
  const url = `http://${HOST}:${PORT}`;
  const r = spawnSync("open", ["-a", "Google Chrome", url]);
  if (r.status !== 0) spawnSync("open", [url]);
}
