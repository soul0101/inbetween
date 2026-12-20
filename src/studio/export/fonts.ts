/**
 * An SVG drawn as an image cannot load fonts from the page, so the faces a frame's text uses
 * are embedded into it as data URLs. The parsing and choosing here is pure; `pageFaces` and
 * `embedFaces` read the page's style sheets and fetch the files once.
 */

export interface Face {
  family: string;
  weight: string;
  style: string;
  unicodeRange: string;
  /** Absolute URL of the font file. */
  url: string;
  format: string;
}

export interface TextUse {
  families: Set<string>;
  weights: Set<number>;
  codepoints: Set<number>;
}

const unquote = (s: string) => s.trim().replace(/^["']|["']$/g, "");

/** `"Hanken Grotesk", "Hanken Grotesk Fallback", sans-serif` -> names. */
export function familyNames(list: string): string[] {
  return list
    .split(",")
    .map(unquote)
    .filter(Boolean);
}

/** `U+0-FF, U+131, U+4??` -> inclusive [lo, hi] pairs. An empty range covers everything. */
export function parseUnicodeRange(range: string): [number, number][] {
  const out: [number, number][] = [];
  for (const raw of range.split(",")) {
    const p = raw.trim().replace(/^u\+/i, "");
    if (!p) continue;
    if (p.includes("?")) {
      out.push([parseInt(p.replace(/\?/g, "0"), 16), parseInt(p.replace(/\?/g, "f"), 16)]);
    } else if (p.includes("-")) {
      const [a, b] = p.split("-");
      out.push([parseInt(a, 16), parseInt(b, 16)]);
    } else {
      const v = parseInt(p, 16);
      out.push([v, v]);
    }
  }
  return out.filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
}

export function rangeCovers(range: string, codepoints: Iterable<number>): boolean {
  const r = parseUnicodeRange(range);
  if (!r.length) return true;
  for (const c of codepoints) if (r.some(([a, b]) => c >= a && c <= b)) return true;
  return false;
}

/** `400`, `100 900`, `bold`, `normal` against a computed numeric weight. */
export function weightCovers(weight: string, w: number): boolean {
  const named: Record<string, number> = { normal: 400, bold: 700 };
  const parts = weight
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => named[p] ?? Number(p));
  if (!parts.length || parts.some((p) => !Number.isFinite(p))) return true;
  const lo = parts[0];
  const hi = parts[1] ?? parts[0];
  return w >= lo && w <= hi;
}

/** The faces a frame's text needs: matching family, weight and characters. */
export function pickFaces(faces: Face[], use: TextUse): Face[] {
  if (!use.codepoints.size) return [];
  return faces.filter(
    (f) =>
      use.families.has(f.family) &&
      [...use.weights].some((w) => weightCovers(f.weight, w)) &&
      rangeCovers(f.unicodeRange, use.codepoints),
  );
}

export function faceCss(face: Face, dataUrl: string): string {
  return (
    `@font-face{font-family:"${face.family}";font-style:${face.style || "normal"};font-weight:${face.weight || "400"};` +
    `${face.unicodeRange ? `unicode-range:${face.unicodeRange};` : ""}src:url(${dataUrl}) format("${face.format || "woff2"}");}`
  );
}

/** First `url(...)` in a `src` descriptor and its format. Faces that only name local fonts are skipped. */
export function srcUrl(src: string): { url: string; format: string } | null {
  const m = /url\(\s*(["']?)([^"')]+)\1\s*\)(?:\s*format\(\s*["']?([^"')]+)["']?\s*\))?/.exec(src);
  return m ? { url: m[2], format: m[3] ?? "" } : null;
}

/* ------------------------------ browser ------------------------------ */

/** Font faces declared in the page's same-origin style sheets. */
export function pageFaces(doc: Document = document): Face[] {
  const out: Face[] = [];
  for (const sheet of Array.from(doc.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of Array.from(rules)) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const st = rule.style;
      const src = srcUrl(st.getPropertyValue("src"));
      if (!src) continue;
      out.push({
        family: unquote(st.getPropertyValue("font-family")),
        weight: st.getPropertyValue("font-weight") || "400",
        style: st.getPropertyValue("font-style") || "normal",
        unicodeRange: st.getPropertyValue("unicode-range"),
        url: new URL(src.url, sheet.href ?? doc.baseURI).href,
        format: src.format,
      });
    }
  }
  return out;
}

const dataUrls = new Map<string, Promise<string>>();

function fetchDataUrl(url: string, signal?: AbortSignal): Promise<string> {
  let p = dataUrls.get(url);
  if (!p) {
    p = fetch(url, { signal })
      .then((r) => {
        if (!r.ok) throw new Error("A font could not be loaded");
        return r.blob();
      })
      .then(
        (b) =>
          new Promise<string>((res, rej) => {
            const fr = new FileReader();
            fr.onload = () => res(String(fr.result));
            fr.onerror = () => rej(fr.error ?? new Error("A font could not be read"));
            fr.readAsDataURL(b);
          }),
      );
    p.catch(() => dataUrls.delete(url));
    dataUrls.set(url, p);
  }
  return p;
}

/** A `<style>` body that makes the chosen faces available inside an SVG image. */
export async function embedFaces(faces: Face[], signal?: AbortSignal): Promise<string> {
  const css = await Promise.all(faces.map(async (f) => faceCss(f, await fetchDataUrl(f.url, signal))));
  return css.join("");
}
