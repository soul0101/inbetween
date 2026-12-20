import { describe, expect, test } from "vitest";
import { CAPTION_V2, captionChunkAt, captionChunks, captionTextWidth, captionTiming } from "./captions";

describe("captions v2", () => {
  test("chunks: at most 3 words and 17 characters, never across punctuation, uppercase", () => {
    const cs = captionChunks("Nexus decides who does what, so the film is ready before her coffee is cold.");
    for (const c of cs) {
      expect(c.length).toBeLessThanOrEqual(3);
      expect(c.length === 1 || c.join(" ").length <= 17).toBe(true);
      for (const w of c.slice(0, -1)) expect(w).not.toMatch(/[.,!?;:]$/);
      expect(c.join(" ")).toBe(c.join(" ").toUpperCase());
    }
    expect(cs.flat().join(" ")).toBe("NEXUS DECIDES WHO DOES WHAT, SO THE FILM IS READY BEFORE HER COFFEE IS COLD.");
  });
  test("words are timed evenly and finish before the scene ends", () => {
    const tm = captionTiming("one two three four five six seven eight nine ten eleven twelve", 3);
    const gaps = tm.starts.slice(1).map((s, i) => s - tm.starts[i]);
    for (const g of gaps) expect(g).toBeCloseTo(tm.perWord, 9);
    expect(tm.starts[tm.starts.length - 1] + tm.perWord).toBeLessThanOrEqual(3 + 1e-9);
  });
  test("a chunk is centred, measured, pops in and moves the tile word by word", () => {
    const a = captionChunkAt("They ship it", 4, 0.31, "bottom")!;
    expect(a.on).toBe(0);
    expect(a.pop).toBeLessThan(1);
    const total = a.words[a.words.length - 1].x + a.words[a.words.length - 1].w - a.words[0].x;
    expect(Math.abs(a.words[0].x + total / 2 - 960)).toBeLessThan(1);
    expect(a.words[1].w).toBeCloseTo(captionTextWidth("SHIP") + CAPTION_V2.pad, 6);
    const b = captionChunkAt("They ship it", 4, 0.31 + CAPTION_V2.perWord * 1.5, "bottom")!;
    expect(b.on).toBe(1);
    expect(b.y).toBe(Math.round(1080 * 0.815));
    expect(captionChunkAt("They ship it", 4, 0.1, "bottom")).toBeNull();
  });
});
