/**
 * Defensive JSON extraction from model text: drops reasoning blocks, code fences and preambles,
 * then parses the first complete JSON object (or array).
 */

export type Parsed = { ok: true; value: unknown } | { ok: false; error: string };

/** Index just past the balanced value that starts at `start`, or -1. Respects strings. */
function balancedEnd(s: string, start: number): number {
  const stack: string[] = [];
  let inStr = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{" || c === "[") stack.push(c === "{" ? "}" : "]");
    else if (c === "}" || c === "]") {
      if (stack.pop() !== c) return -1;
      if (stack.length === 0) return i + 1;
    }
  }
  return -1;
}

/** Removes trailing commas and comments, the two slips that break otherwise-good JSON. */
function loosen(s: string): string {
  let out = "";
  let inStr = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      out += c;
      if (c === "\\") out += s[++i] ?? "";
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') {
      inStr = true;
      out += c;
    } else if (c === "/" && s[i + 1] === "/") {
      while (i < s.length && s[i] !== "\n") i++;
    } else if (c === "/" && s[i + 1] === "*") {
      const end = s.indexOf("*/", i + 2);
      i = end < 0 ? s.length : end + 1;
    } else if (c === ",") {
      let j = i + 1;
      while (j < s.length && /\s/.test(s[j])) j++;
      if (s[j] !== "}" && s[j] !== "]") out += c;
    } else out += c;
  }
  return out;
}

export function stripReasoning(text: string): string {
  let s = text.replace(/<(think|thinking|reasoning)>[\s\S]*?<\/\1>/gi, "");
  // An unclosed reasoning block: keep what follows the last closing tag, if any.
  const close = s.search(/<\/(think|thinking|reasoning)>/i);
  if (close >= 0) s = s.slice(s.indexOf(">", close) + 1);
  return s;
}

export function extractJson(text: string | null | undefined): Parsed {
  if (!text || !text.trim()) return { ok: false, error: "The answer was empty." };
  const s = stripReasoning(text);
  const candidates: string[] = [];
  for (const m of s.matchAll(/```(?:json|JSON)?\s*\n?([\s\S]*?)```/g)) candidates.push(m[1]);
  candidates.push(s);
  for (const c of candidates) {
    for (let i = 0; i < c.length; i++) {
      if (c[i] !== "{" && c[i] !== "[") continue;
      const end = balancedEnd(c, i);
      if (end < 0) continue;
      const raw = c.slice(i, end);
      for (const attempt of [raw, loosen(raw)]) {
        try {
          const value = JSON.parse(attempt) as unknown;
          if (value && typeof value === "object") return { ok: true, value };
        } catch {
          /* try the next */
        }
      }
    }
  }
  return { ok: false, error: "The answer did not contain a JSON object." };
}
