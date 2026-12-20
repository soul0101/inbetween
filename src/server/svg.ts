/**
 * Strict server-side allow-list for drawn SVG (spec.ts SVG rules), applied before the engine's
 * own `sanitizeSvg`. Anything not allowed is dropped; colours are normalised to "#RRGGBB" or "none".
 */
import { sanitizeSvg } from "@/engine";
import { normaliseHex } from "./color";

const ELEMENTS = new Set(["g", "path", "rect", "circle", "ellipse", "polygon", "polyline", "line"]);
const NUMERIC = new Set([
  "x", "y", "width", "height", "rx", "ry", "cx", "cy", "r", "x1", "y1", "x2", "y2",
  "stroke-width", "opacity", "fill-opacity", "stroke-opacity", "stroke-miterlimit",
]);
const KEYWORD: Record<string, Set<string>> = {
  "stroke-linecap": new Set(["butt", "round", "square"]),
  "stroke-linejoin": new Set(["miter", "round", "bevel"]),
  "fill-rule": new Set(["nonzero", "evenodd"]),
};

const isNumber = (v: string) => /^-?(\d+\.?\d*|\.\d+)(e-?\d+)?$/i.test(v.trim());

function cleanAttr(name: string, value: string): string | null {
  const v = value.trim();
  if (NUMERIC.has(name)) return isNumber(v) ? v : null;
  if (KEYWORD[name]) return KEYWORD[name].has(v) ? v : null;
  if (name === "fill" || name === "stroke") return v === "none" ? "none" : normaliseHex(v);
  if (name === "d") return /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]+$/.test(v) ? v : null;
  if (name === "points") return /^[0-9eE.,\s+-]+$/.test(v) ? v : null;
  if (name === "transform") return /^((translate|rotate|scale|matrix|skewX|skewY)\s*\([0-9eE.,\s+-]*\)\s*,?\s*)+$/.test(v) ? v : null;
  if (name === "stroke-dasharray") return /^[0-9.,\s]+$/.test(v) ? v : null;
  return null;
}

export interface SvgCleanResult {
  svg: string;
  /** Plain list of what was removed (empty when nothing was). */
  dropped: string[];
}

/** Rebuilds the fragment from allowed elements and attributes only. */
export function cleanSvg(input: string): SvgCleanResult {
  const dropped = new Set<string>();
  let s = String(input ?? "");
  // Drop whole blocks whose content must never survive.
  s = s.replace(/<!--[\s\S]*?-->/g, () => (dropped.add("comments"), ""));
  s = s.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, () => (dropped.add("cdata"), ""));
  s = s.replace(/<(script|style|text|foreignObject|title|desc|defs|linearGradient|radialGradient|filter|pattern|mask|clipPath|image|use|a|symbol|marker)\b[\s\S]*?<\/\1\s*>/gi, (_m, tag: string) => {
    dropped.add(tag);
    return "";
  });
  const out: string[] = [];
  const open: string[] = [];
  const tagRe = /<\s*(\/)?\s*([a-zA-Z][\w:-]*)([^>]*?)(\/)?\s*>/g;
  let m: RegExpExecArray | null;
  let last = 0;
  while ((m = tagRe.exec(s))) {
    if (s.slice(last, m.index).trim()) dropped.add("text");
    last = tagRe.lastIndex;
    const [, closing, rawName, attrs, selfClose] = m;
    const name = rawName.toLowerCase();
    if (!ELEMENTS.has(name)) {
      dropped.add(name);
      continue;
    }
    if (closing) {
      const idx = open.lastIndexOf(name);
      if (idx < 0) continue;
      while (open.length > idx) out.push(`</${open.pop()}>`);
      continue;
    }
    const kept: string[] = [];
    for (const a of attrs.matchAll(/([a-zA-Z_:][\w:.-]*)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
      const an = a[1].toLowerCase();
      const cleaned = cleanAttr(an, a[3] ?? a[4] ?? "");
      if (cleaned === null) dropped.add(`${an} attribute`);
      else kept.push(`${an}="${cleaned}"`);
    }
    const tag = `<${name}${kept.length ? " " + kept.join(" ") : ""}`;
    if (selfClose || name !== "g") out.push(`${tag}/>`);
    else {
      out.push(`${tag}>`);
      open.push(name);
    }
  }
  if (s.slice(last).trim()) dropped.add("text");
  while (open.length) out.push(`</${open.pop()}>`);
  // Empty groups carry nothing.
  let svg = out.join("");
  for (let i = 0; i < 5; i++) svg = svg.replace(/<g[^>]*><\/g>/g, "");
  return { svg, dropped: [...dropped] };
}

/** Server allow-list, then the engine's sanitiser. */
export function safeSvg(input: string): string {
  return sanitizeSvg(cleanSvg(input).svg);
}

/** True when the fragment draws something. */
export const drawsSomething = (svg: string) => /<(path|rect|circle|ellipse|polygon|polyline|line)\b/.test(svg);
