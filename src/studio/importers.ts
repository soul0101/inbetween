/**
 * Turns an uploaded SVG or Lottie file into a cast import.
 * Pure TypeScript: no DOM, so it runs in node and in the browser.
 */
import type { ImportItem } from "./contract";

const MAX_BOX = 240;
const FALLBACK_COLOR = "#B8B0A2";

/* ------------------------------ names ------------------------------ */

function nameFromFile(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const stem = base.replace(/\.[^./]+$/, "");
  const spaced = stem.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  if (!spaced) return "Imported";
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function num(n: number): string {
  return String(Math.round(n * 10000) / 10000);
}

/* --------------------------- tiny SVG parser --------------------------- */

interface SvgNode {
  name: string;
  attrs: Record<string, string>;
  children: SvgNode[];
}

const TAG_RE = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<(\/?)([a-zA-Z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
const ATTR_RE = /([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

function decode(v: string): string {
  return v
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function parseAttrs(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of src.replace(/\/\s*$/, "").matchAll(ATTR_RE)) {
    out[m[1]] = decode(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return out;
}

function parseXml(text: string, dropped: Set<string>): SvgNode {
  let src = text;
  if (/<script[\s>]/i.test(src)) dropped.add("Scripts");
  if (/<style[\s>]/i.test(src)) dropped.add("Styles");
  src = src
    .replace(/<script[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<style[\s\S]*?<\/style\s*>/gi, "");
  const root: SvgNode = { name: "#root", attrs: {}, children: [] };
  const stack: SvgNode[] = [root];
  for (const m of src.matchAll(TAG_RE)) {
    if (!m[2]) continue;
    const name = m[2];
    const top = stack[stack.length - 1];
    if (m[1]) {
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].name === name) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const selfClose = /\/\s*$/.test(m[3]);
    const node: SvgNode = { name, attrs: parseAttrs(m[3]), children: [] };
    top.children.push(node);
    if (!selfClose) stack.push(node);
  }
  return root;
}

function findFirst(node: SvgNode, lname: string): SvgNode | null {
  for (const c of node.children) {
    if (c.name.toLowerCase() === lname) return c;
    const hit = findFirst(c, lname);
    if (hit) return hit;
  }
  return null;
}

/* ----------------------------- sanitising ----------------------------- */

const KEPT = new Set(["g", "path", "rect", "circle", "ellipse", "polygon", "polyline", "line"]);
const SILENT = new Set([
  "metadata", "title", "desc", "namedview", "sodipodi:namedview", "rdf:rdf", "foaf", "switch", "animate",
  "set", "animatetransform", "animatemotion",
]);
const DROP_LABEL: Record<string, string> = {
  text: "Text",
  tspan: "Text",
  textpath: "Text",
  image: "Embedded images",
  lineargradient: "Gradients",
  radialgradient: "Gradients",
  filter: "Filters",
  use: "Reused shapes",
  foreignobject: "Embedded HTML",
  mask: "Masks",
  clippath: "Masks",
  pattern: "Patterns",
  symbol: "Reused shapes",
  marker: "Markers",
  script: "Scripts",
  style: "Styles",
};
const STYLE_PROPS = new Set([
  "fill", "stroke", "stroke-width", "opacity", "fill-opacity", "stroke-opacity", "fill-rule",
  "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "stroke-miterlimit",
]);
const ATTRS = new Set([
  "d", "x", "y", "cx", "cy", "r", "rx", "ry", "width", "height", "x1", "y1", "x2", "y2", "points",
  "transform", ...STYLE_PROPS,
]);

function noteDropped(node: SvgNode, dropped: Set<string>): void {
  const label = DROP_LABEL[node.name.toLowerCase()];
  if (label) dropped.add(label);
  for (const c of node.children) noteDropped(c, dropped);
}

function collectGradients(node: SvgNode, out: Map<string, string>, kinds: Map<string, string>): void {
  const lname = node.name.toLowerCase();
  const id = node.attrs.id;
  if (id && (lname === "lineargradient" || lname === "radialgradient")) {
    const stop = findFirst(node, "stop");
    let color: string | undefined;
    if (stop) {
      color = stop.attrs["stop-color"];
      const sm = stop.attrs.style?.match(/stop-color\s*:\s*([^;]+)/i);
      if (sm) color = sm[1].trim();
    }
    out.set(id, color && !/url\(/i.test(color) ? color : FALLBACK_COLOR);
    kinds.set(id, "Gradients");
  } else if (id && lname === "pattern") {
    kinds.set(id, "Patterns");
  }
  for (const c of node.children) collectGradients(c, out, kinds);
}

function esc(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function cleanAttrs(
  node: SvgNode,
  grads: Map<string, string>,
  kinds: Map<string, string>,
  dropped: Set<string>,
): string {
  const merged: Record<string, string> = {};
  for (const [k, v] of Object.entries(node.attrs)) {
    const key = k.toLowerCase();
    if (key.startsWith("on")) dropped.add("Interactivity");
    else if (key === "href" || key === "xlink:href") dropped.add("Links");
    else if (key === "filter") dropped.add("Filters");
    else if (key === "mask" || key === "clip-path") dropped.add("Masks");
    else if (ATTRS.has(k)) merged[k] = v;
  }
  const style = node.attrs.style;
  if (style) {
    for (const decl of style.split(";")) {
      const i = decl.indexOf(":");
      if (i < 0) continue;
      const prop = decl.slice(0, i).trim().toLowerCase();
      if (prop === "filter") dropped.add("Filters");
      else if (prop === "mask" || prop === "clip-path") dropped.add("Masks");
      else if (STYLE_PROPS.has(prop)) merged[prop] = decl.slice(i + 1).trim();
    }
  }
  let out = "";
  for (const [k, raw] of Object.entries(merged)) {
    let v = raw.trim();
    const ref = v.match(/url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/i);
    if (ref || /url\(/i.test(v)) {
      const id = ref?.[1];
      const kind = (id && kinds.get(id)) || "Gradients";
      dropped.add(kind);
      const fallback = v.match(/\)\s*(#[0-9a-f]{3,8}|[a-z]+)\s*$/i)?.[1];
      v = (id && grads.get(id)) || (fallback && fallback !== "none" ? fallback : FALLBACK_COLOR);
    }
    out += ` ${k}="${esc(v)}"`;
  }
  return out;
}

function render(
  nodes: SvgNode[],
  grads: Map<string, string>,
  kinds: Map<string, string>,
  dropped: Set<string>,
): string {
  let out = "";
  for (const node of nodes) {
    const lname = node.name.toLowerCase();
    if (KEPT.has(lname)) {
      const attrs = cleanAttrs(node, grads, kinds, dropped);
      if (lname === "g") {
        out += `<g${attrs}>${render(node.children, grads, kinds, dropped)}</g>`;
      } else {
        out += `<${lname}${attrs}/>`;
      }
    } else if (lname === "svg" || lname === "a") {
      if (lname === "a") dropped.add("Links");
      for (const k of Object.keys(node.attrs)) if (k.toLowerCase().startsWith("on")) dropped.add("Interactivity");
      out += render(node.children, grads, kinds, dropped);
    } else if (SILENT.has(lname)) {
      continue;
    } else {
      noteDropped(node, dropped);
    }
  }
  return out;
}

function parseLength(v: string | undefined): number | null {
  if (!v || v.includes("%")) return null;
  const n = parseFloat(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function importSvg(text: string, fileName: string, id: string): ImportItem {
  const dropped = new Set<string>();
  const tree = parseXml(text, dropped);
  const svg = findFirst(tree, "svg");
  if (!svg) throw new Error("This file is not an SVG drawing");

  const grads = new Map<string, string>();
  const kinds = new Map<string, string>();
  collectGradients(svg, grads, kinds);

  let minX = 0;
  let minY = 0;
  let w = parseLength(svg.attrs.width);
  let h = parseLength(svg.attrs.height);
  const vb = (svg.attrs.viewBox ?? svg.attrs.viewbox)?.trim().split(/[\s,]+/).map(Number);
  if (vb && vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) {
    [minX, minY, w, h] = vb;
  }
  const bw = w ?? 100;
  const bh = h ?? 100;

  const content = render(svg.children, grads, kinds, dropped);
  for (const k of Object.keys(svg.attrs)) if (k.toLowerCase().startsWith("on")) dropped.add("Interactivity");
  if (!/<(path|rect|circle|ellipse|polygon|polyline|line)\b/.test(content)) {
    throw new Error("This file is not an SVG drawing");
  }

  const s = Math.min(1, MAX_BOX / Math.max(bw, bh));
  const parts: string[] = [];
  if (s !== 1) parts.push(`scale(${num(s)})`);
  if (minX !== 0 || minY !== 0) parts.push(`translate(${num(-minX)} ${num(-minY)})`);
  const body = parts.length ? `<g transform="${parts.join(" ")}">${content}</g>` : content;

  return {
    kind: "import",
    format: "svg",
    id,
    name: nameFromFile(fileName),
    fileName,
    features: [],
    color: null,
    status: "ready",
    spec: { svg: body, width: Math.round(bw * s * 100) / 100, height: Math.round(bh * s * 100) / 100 },
    dropped: [...dropped],
  };
}

/* ------------------------------- Lottie ------------------------------- */

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * What the player cannot keep, removed in place and named in `dropped`:
 * expressions (they would run code), effects (lottie-web's SVG renderer draws few of them),
 * and images or fonts linked from outside the file (they would be fetched from the network).
 */
function stripExpressions(v: unknown, dropped: Set<string>): void {
  if (Array.isArray(v)) {
    for (const x of v) stripExpressions(x, dropped);
    return;
  }
  if (!isObj(v)) return;
  if (typeof v.x === "string") {
    delete v.x;
    dropped.add("Expressions");
  }
  for (const x of Object.values(v)) stripExpressions(x, dropped);
}

function stripLayers(layers: unknown, dropped: Set<string>): void {
  if (!Array.isArray(layers)) return;
  for (const l of layers) {
    if (!isObj(l)) continue;
    if (Array.isArray(l.ef) && l.ef.length > 0) {
      l.ef = [];
      dropped.add("Effects");
    }
  }
}

const BLANK_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const isDataUrl = (s: unknown) => typeof s === "string" && /^data:/i.test(s);

export function importLottie(text: string, fileName: string, id: string): ImportItem {
  const fail = () => new Error("This file is not a Lottie animation");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw fail();
  }
  if (!isObj(data) || typeof data.v !== "string" && typeof data.v !== "number") throw fail();
  if (!Array.isArray(data.layers) || typeof data.w !== "number" || typeof data.h !== "number") throw fail();
  if (!(data.w > 0) || !(data.h > 0)) throw fail();

  const dropped = new Set<string>();
  stripExpressions(data, dropped);
  stripLayers(data.layers, dropped);
  if (Array.isArray(data.assets)) {
    for (const a of data.assets) {
      if (!isObj(a)) continue;
      if (Array.isArray(a.layers)) stripLayers(a.layers, dropped);
      else if (typeof a.p === "string" && !isDataUrl(a.p)) {
        // Keep the asset so layers that use it stay valid, but draw nothing.
        a.p = BLANK_PNG;
        a.u = "";
        a.e = 1;
        dropped.add("Linked images");
      }
    }
  }
  const fonts = isObj(data.fonts) && Array.isArray(data.fonts.list) ? data.fonts.list : [];
  for (const f of fonts) {
    if (isObj(f) && typeof f.fPath === "string" && f.fPath) {
      f.fPath = "";
      dropped.add("Linked fonts");
    }
  }

  const k = Math.min(1, MAX_BOX / Math.max(data.w, data.h));
  const width = Math.max(8, Math.round(data.w * k));
  const height = Math.max(8, Math.round(data.h * k));
  const svg = `<rect x="2" y="2" width="${width - 4}" height="${height - 4}" rx="12" fill="#EFE9DC" stroke="#B8B0A2" stroke-width="2"/>`;

  return {
    kind: "import",
    format: "lottie",
    id,
    name: nameFromFile(fileName),
    fileName,
    features: [],
    color: null,
    status: "ready",
    spec: { svg, width, height },
    lottie: data,
    dropped: [...dropped],
  };
}
