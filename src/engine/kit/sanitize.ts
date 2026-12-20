/**
 * Strict SVG fragment sanitiser. Pure string processing (no DOM), so it runs
 * in Node and the browser. Only an allow-list of shape elements and
 * attributes survives; everything else is dropped, and every kept attribute
 * value is validated against a strict grammar before being re-serialised.
 */

const MAX_OUTPUT = 200 * 1024;
const RESERVE = 256; // room for closing </g> tags
const MAX_DEPTH = 32;

const SHAPES = new Set([
  "path",
  "rect",
  "circle",
  "ellipse",
  "polygon",
  "polyline",
  "line",
]);

const NUM = "[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?";
const NUM_RE = new RegExp(`^${NUM}$`);
const LENGTH_RE = new RegExp(`^${NUM}(?:px)?$`);
const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const RGB_RE = new RegExp(
  `^rgba?\\([ \\t]*${NUM}%?(?:[ \\t]*,[ \\t]*${NUM}%?){2,3}[ \\t]*\\)$`,
  "i",
);
const NAMED_RE = /^[a-zA-Z]+$/;
const D_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9eE+\-., \t\r\n\f]*$/;
const LIST_RE = /^[0-9eE+\-., \t\r\n\f]*$/;
const BAD_VALUE_RE = /[<>&\\]|url\(|javascript:|expression\(|var\(/i;
const TRANSFORM_RE =
  /[ \t\r\n\f]*,?[ \t\r\n\f]*(?:matrix|translate|scale|rotate|skewX|skewY)[ \t\r\n\f]*\(([^()]*)\)/y;
const TAIL_RE = /^[ \t\r\n\f,]*$/;

const NUMERIC_ATTRS = new Set([
  "x",
  "y",
  "width",
  "height",
  "rx",
  "ry",
  "cx",
  "cy",
  "r",
  "x1",
  "y1",
  "x2",
  "y2",
  "stroke-width",
  "opacity",
  "fill-opacity",
  "stroke-opacity",
  "stroke-miterlimit",
  "stroke-dashoffset",
]);

const ENUMS: Record<string, ReadonlySet<string>> = {
  "stroke-linecap": new Set(["butt", "round", "square"]),
  "stroke-linejoin": new Set(["miter", "round", "bevel"]),
  "fill-rule": new Set(["nonzero", "evenodd"]),
  "clip-rule": new Set(["nonzero", "evenodd"]),
};

function isWs(c: string): boolean {
  return c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f";
}

function trimWs(s: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && isWs(s[a])) a++;
  while (b > a && isWs(s[b - 1])) b--;
  return s.slice(a, b);
}

function validTransform(v: string): boolean {
  TRANSFORM_RE.lastIndex = 0;
  let pos = 0;
  let count = 0;
  while (pos < v.length) {
    TRANSFORM_RE.lastIndex = pos;
    const m = TRANSFORM_RE.exec(v);
    if (!m) break;
    const args = trimWs(m[1]);
    if (args === "") return false;
    for (const a of args.split(/[ \t\r\n\f,]+/)) {
      if (!NUM_RE.test(a)) return false;
    }
    pos = TRANSFORM_RE.lastIndex;
    count++;
  }
  return count > 0 && TAIL_RE.test(v.slice(pos));
}

function validPaint(v: string): boolean {
  if (v === "none") return true;
  if (HEX_RE.test(v) || RGB_RE.test(v)) return true;
  return NAMED_RE.test(v) && v.toLowerCase() !== "currentcolor";
}

function validValue(name: string, raw: string): string | null {
  const v = trimWs(raw);
  if (v === "" || BAD_VALUE_RE.test(v)) return null;
  let ok: boolean;
  if (NUMERIC_ATTRS.has(name)) ok = LENGTH_RE.test(v);
  else if (name === "fill" || name === "stroke") ok = validPaint(v);
  else if (name === "d") ok = D_RE.test(v);
  else if (name === "points" || name === "stroke-dasharray") ok = LIST_RE.test(v);
  else if (name === "transform") ok = validTransform(v);
  else if (name in ENUMS) ok = ENUMS[name].has(v);
  else ok = false;
  return ok ? v : null;
}

const ALLOWED_ATTRS = new Set<string>([
  ...NUMERIC_ATTRS,
  "fill",
  "stroke",
  "d",
  "points",
  "stroke-dasharray",
  "transform",
  ...Object.keys(ENUMS),
]);

interface Tag {
  name: string;
  closing: boolean;
  selfClosing: boolean;
  attrs: Array<[string, string]>;
  end: number; // index just after '>'
  unterminated: boolean;
}

const NAME_RE = /[A-Za-z][A-Za-z0-9:_.-]*/y;

function parseTag(s: string, start: number): Tag | null {
  const n = s.length;
  let i = start + 1;
  let closing = false;
  if (s[i] === "/") {
    closing = true;
    i++;
  }
  NAME_RE.lastIndex = i;
  const m = NAME_RE.exec(s);
  if (!m) return null;
  const name = m[0].toLowerCase();
  i = NAME_RE.lastIndex;
  const attrs: Array<[string, string]> = [];
  let selfClosing = false;

  while (i < n) {
    const c = s[i];
    if (c === ">") return { name, closing, selfClosing, attrs, end: i + 1, unterminated: false };
    if (isWs(c)) {
      i++;
      continue;
    }
    if (c === "/") {
      selfClosing = s[i + 1] === ">";
      i++;
      continue;
    }
    selfClosing = false;
    // attribute name
    const ns = i;
    while (i < n) {
      const d = s[i];
      if (isWs(d) || d === "=" || d === ">" || d === "/") break;
      i++;
    }
    if (i === ns) {
      i++; // lone stray char such as '='
      continue;
    }
    const aname = s.slice(ns, i).toLowerCase();
    let j = i;
    while (j < n && isWs(s[j])) j++;
    if (s[j] !== "=") {
      attrs.push([aname, ""]);
      continue;
    }
    j++;
    while (j < n && isWs(s[j])) j++;
    const q = s[j];
    if (q === '"' || q === "'") {
      const e = s.indexOf(q, j + 1);
      if (e < 0) return { name, closing, selfClosing: false, attrs, end: n, unterminated: true };
      attrs.push([aname, s.slice(j + 1, e)]);
      i = e + 1;
    } else {
      const vs = j;
      while (j < n && !isWs(s[j]) && s[j] !== ">") j++;
      let ve = j;
      if (s[j] === ">" && ve > vs && s[ve - 1] === "/") ve--;
      attrs.push([aname, s.slice(vs, ve)]);
      i = ve;
    }
  }
  return { name, closing, selfClosing: false, attrs, end: n, unterminated: true };
}

function serializeAttrs(attrs: Array<[string, string]>): string {
  const seen = new Set<string>();
  let out = "";
  for (const [name, raw] of attrs) {
    if (seen.has(name)) continue;
    seen.add(name);
    if (!ALLOWED_ATTRS.has(name)) continue;
    const v = validValue(name, raw);
    if (v !== null) out += ` ${name}="${v}"`;
  }
  return out;
}

export function sanitizeSvg(fragment: string): string {
  try {
    return run(typeof fragment === "string" ? fragment : "");
  } catch {
    return "";
  }
}

function run(s: string): string {
  const n = s.length;
  const limit = MAX_OUTPUT - RESERVE;
  let out = "";
  let open = 0; // open <g> count
  let full = false;
  let skipName: string | null = null;
  let skipDepth = 0;
  let i = 0;

  const emit = (str: string): void => {
    if (out.length + str.length > limit) full = true;
    else out += str;
  };

  while (i < n && !full) {
    const lt = s.indexOf("<", i);
    if (lt < 0) break;
    i = lt;

    if (s.startsWith("<!--", i)) {
      const e = s.indexOf("-->", i + 4);
      i = e < 0 ? n : e + 3;
      continue;
    }
    if (s.startsWith("<![CDATA[", i)) {
      const e = s.indexOf("]]>", i + 9);
      i = e < 0 ? n : e + 3;
      continue;
    }
    if (s[i + 1] === "?" || s[i + 1] === "!") {
      const e = s.indexOf(">", i + 2);
      i = e < 0 ? n : e + 1;
      continue;
    }

    const tag = parseTag(s, i);
    if (!tag) {
      i++;
      continue;
    }
    i = tag.end;
    if (tag.unterminated) break;
    const { name } = tag;

    if (skipName !== null) {
      if (name === skipName) {
        if (tag.closing) skipDepth--;
        else if (!tag.selfClosing) skipDepth++;
        if (skipDepth <= 0) skipName = null;
      }
      continue;
    }

    if (tag.closing) {
      if (name === "g" && open > 0) {
        open--;
        emit("</g>");
      }
      continue;
    }
    if (name === "svg") continue;

    if (name === "g") {
      if (open >= MAX_DEPTH) {
        if (!tag.selfClosing) {
          skipName = "g";
          skipDepth = 1;
        }
        continue;
      }
      emit(`<g${serializeAttrs(tag.attrs)}>`);
      if (tag.selfClosing) emit("</g>");
      else open++;
      continue;
    }

    if (SHAPES.has(name)) {
      emit(`<${name}${serializeAttrs(tag.attrs)}/>`);
      if (!tag.selfClosing) {
        skipName = name;
        skipDepth = 1;
      }
      continue;
    }

    if (tag.selfClosing) continue;
    if (name === "script" || name === "style") {
      // raw-text elements: jump to the matching close tag
      const re = new RegExp(`</${name}[\\s/>]`, "gi");
      re.lastIndex = i;
      const m = re.exec(s);
      if (!m) {
        i = n;
      } else {
        const e = s.indexOf(">", m.index);
        i = e < 0 ? n : e + 1;
      }
      continue;
    }
    skipName = name;
    skipDepth = 1;
  }

  while (open > 0) {
    out += "</g>";
    open--;
  }
  return out;
}
