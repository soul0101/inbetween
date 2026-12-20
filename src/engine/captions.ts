/**
 * Captions v2 (film look v5): the line is spoken in chunks of at
 * most three words (17 characters), never across punctuation; uppercase, weight 800, white with an
 * ink stroke; the current word sits on a yellow tile tilted -1.6 degrees; each chunk pops in.
 * Words are timed evenly at reading pace and finish before the scene ends. Pure.
 */

export const CAPTION_V2 = {
  size: 70,
  /** Baseline, as a share of the frame height (bottom), or the top band's baseline. */
  bottomY: 0.815,
  topY: 0.17,
  gap: 26,
  /** Padding around a word (its tile), px. */
  pad: 34,
  letterSpacing: 1,
  maxWords: 3,
  maxChars: 17,
  /** Seconds per word at reading pace, and the bounds when a line has to fit its scene. */
  perWord: 0.36,
  minPerWord: 0.2,
  /** First word after this many seconds; the last one done this long before the scene ends. */
  lead: 0.3,
  tail: 0.45,
  /** Chunk pop: seconds and starting scale. */
  pop: 0.2,
  popFrom: 0.82,
  tile: "#FFC93C",
  ink: "#1E0C2E",
  tilt: -1.6,
  font: "'Hanken Grotesk', 'Avenir Next', 'Helvetica Neue', Arial, sans-serif",
  weight: 800,
} as const;

/**
 * Advance widths of Hanken Grotesk 800 at 100 px, measured in the browser from the font the app
 * loads (canvas measureText). Unknown characters take the width of "N".
 */
const ADVANCE: Record<string, number> = {
  A: 68.6, B: 61.5, C: 71.1, D: 67.1, E: 57.5, F: 55.5, G: 73.7, H: 69.8, I: 26.9, J: 55.7, K: 67.2, L: 50.7, M: 86.2,
  N: 69.4, O: 74.7, P: 56.4, Q: 78.9, R: 61.6, S: 57.9, T: 58.3, U: 65.8, V: 67.7, W: 98.7, X: 67.9, Y: 63.2, Z: 61.3,
  "0": 56, "1": 56, "2": 56, "3": 56, "4": 56, "5": 56, "6": 56, "7": 56, "8": 56, "9": 56,
  " ": 26, ".": 24, ",": 24, "!": 25.6, "?": 51.4, ";": 24, ":": 24, "'": 19.9, "’": 19.9, '"': 37.6, "-": 32.7,
  "—": 105.8, "–": 56, "&": 70.5, "%": 73.1, $: 56, "(": 29.6, ")": 29.6, "/": 42.1, "@": 87.3, "#": 69.3,
};

/** Rendered width of a word in px at `size`, with the caption's letter spacing. */
export function captionTextWidth(word: string, size: number = CAPTION_V2.size): number {
  let w = 0;
  for (const ch of word) w += ADVANCE[ch] ?? ADVANCE.N;
  return (w * size) / 100 + CAPTION_V2.letterSpacing * [...word].length;
}

const PUNCT = /[.,!?;:—–]$|-$/;

/** The line in chunks: at most 3 words / 17 characters, never across punctuation. Uppercase. */
export function captionChunks(text: string): string[][] {
  const words = String(text ?? "")
    .toUpperCase()
    .split(/\s+/)
    .filter(Boolean);
  const out: string[][] = [];
  let cur: string[] = [];
  const len = (ws: string[]) => ws.join(" ").length;
  for (const w of words) {
    if (cur.length && (cur.length >= CAPTION_V2.maxWords || len([...cur, w]) > CAPTION_V2.maxChars)) {
      out.push(cur);
      cur = [];
    }
    cur.push(w);
    if (PUNCT.test(w)) {
      out.push(cur);
      cur = [];
    }
  }
  if (cur.length) out.push(cur);
  // A lone short word left at the end joins its chunk when it fits (no orphans).
  if (out.length > 1) {
    const last = out[out.length - 1];
    const prev = out[out.length - 2];
    if (last.length === 1 && prev.length < CAPTION_V2.maxWords && len([...prev, ...last]) <= CAPTION_V2.maxChars && !PUNCT.test(prev[prev.length - 1])) {
      out.splice(out.length - 2, 2, [...prev, ...last]);
    }
  }
  return out;
}

export interface CaptionTiming {
  chunks: string[][];
  /** Start time of each word (flat, in order) and the time per word. */
  starts: number[];
  perWord: number;
}

/** Even word timing at reading pace, finishing before the scene ends. */
export function captionTiming(text: string, duration: number): CaptionTiming {
  const chunks = captionChunks(text);
  const n = chunks.reduce((a, c) => a + c.length, 0);
  const lead = Math.min(CAPTION_V2.lead, duration * 0.1);
  const room = Math.max(0.1, duration - lead - CAPTION_V2.tail);
  const perWord = n ? Math.max(Math.min(CAPTION_V2.perWord, room / n), Math.min(CAPTION_V2.minPerWord, room / n)) : CAPTION_V2.perWord;
  return { chunks, starts: Array.from({ length: n }, (_, i) => lead + i * perWord), perWord };
}

export interface CaptionChunkFrame {
  /** Words of the chunk on screen, left edges and widths in frame px (tiles included). */
  words: { text: string; x: number; w: number }[];
  /** Index of the spoken word in `words` (its tile). */
  on: number;
  /** Chunk pop 0..1 (scale from CAPTION_V2.popFrom to 1, with overshoot). */
  pop: number;
  y: number;
  size: number;
}

/** The chunk on screen at t, or null before the first word. */
export function captionChunkAt(text: string, duration: number, t: number, position: "top" | "bottom", height = 1080, width = 1920): CaptionChunkFrame | null {
  const tm = captionTiming(text, duration);
  if (!tm.starts.length || t < tm.starts[0]) return null;
  let k = 0;
  while (k + 1 < tm.starts.length && tm.starts[k + 1] <= t) k++;
  let ci = 0;
  let first = 0;
  while (ci < tm.chunks.length && first + tm.chunks[ci].length <= k) first += tm.chunks[ci++].length;
  const chunk = tm.chunks[Math.min(ci, tm.chunks.length - 1)];
  const size = CAPTION_V2.size;
  const ws = chunk.map((w) => captionTextWidth(w, size) + CAPTION_V2.pad);
  const total = ws.reduce((a, b) => a + b, 0) + CAPTION_V2.gap * (ws.length - 1);
  let x = (width - total) / 2;
  const words = chunk.map((text, i) => {
    const out = { text, x, w: ws[i] };
    x += ws[i] + CAPTION_V2.gap;
    return out;
  });
  const u = Math.min(1, Math.max(0, (t - tm.starts[first]) / CAPTION_V2.pop));
  // outBack: a small overshoot, then settled.
  const c1 = 1.70158;
  const pop = 1 + (c1 + 1) * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
  return { words, on: k - first, pop, y: Math.round(height * (position === "top" ? CAPTION_V2.topY : CAPTION_V2.bottomY)), size };
}
