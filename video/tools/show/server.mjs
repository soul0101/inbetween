// Live-show deck + teleprompter. Plain Node, no deps, bound to 127.0.0.1.
// usage: node tools/show/server.mjs [--open]      (pnpm show)
//   /            the deck (P = teleprompter in Document PiP, S = prompter popup, B = fallback clip, F = fullscreen)
//   /out/*       video/out/*      /public/*  video/public/*      (byte ranges supported, for seeking)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const video = path.join(here, "..", "..");
const PORT = +process.env.PORT || 4546, HOST = "127.0.0.1";
const ROOTS = { "/out/": path.join(video, "out"), "/public/": path.join(video, "public") };
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".json": "application/json",
  ".mp4": "video/mp4", ".webm": "video/webm", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

function resolve(p) {
  if (p === "/") return path.join(here, "index.html");
  for (const [pre, root] of Object.entries(ROOTS)) if (p.startsWith(pre)) return path.join(root, p.slice(pre.length));
  return path.join(here, p);
}

function serveFile(req, res, file) {
  const st = fs.statSync(file);
  const type = TYPES[path.extname(file).toLowerCase()] || "application/octet-stream";
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
  const head = { "content-type": type, "accept-ranges": "bytes", "cache-control": "no-cache" };
  if (range && (range[1] || range[2])) {
    let start = range[1] ? +range[1] : st.size - +range[2];
    let end = range[1] && range[2] ? Math.min(+range[2], st.size - 1) : st.size - 1;
    if (start > end || start >= st.size) { res.writeHead(416, { "content-range": `bytes */${st.size}` }); return res.end(); }
    res.writeHead(206, { ...head, "content-range": `bytes ${start}-${end}/${st.size}`, "content-length": end - start + 1 });
    if (req.method === "HEAD") return res.end();
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...head, "content-length": st.size });
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(file).pipe(res);
}

http.createServer((req, res) => {
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || "")) { res.writeHead(403); return res.end(); }
  const u = new URL(req.url, `http://${HOST}:${PORT}`);
  let p;
  try { p = decodeURIComponent(u.pathname); } catch { res.writeHead(400); return res.end(); }
  if (p.startsWith("/has/")) { // existence check without a 404 in the console
    const f = path.normalize(resolve(p.slice(4)));
    const ok = [here, ...Object.values(ROOTS)].some((r) => f.startsWith(r + path.sep)) && fs.existsSync(f) && fs.statSync(f).isFile();
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }); return res.end(JSON.stringify({ ok }));
  }
  const file = path.normalize(resolve(p));
  const allowed = [here, ...Object.values(ROOTS)].some((r) => file === r || file.startsWith(r + path.sep));
  if (!allowed || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end("not found"); }
  serveFile(req, res, file);
}).listen(PORT, HOST, () => {
  const url = `http://${HOST}:${PORT}/`;
  console.log(`show deck: ${url}`);
  if (process.argv.includes("--open")) spawn("open", ["-a", "Google Chrome", url], { stdio: "ignore", detached: true }).unref();
});
