import { describe, expect, it } from "vitest";
import { familyNames, faceCss, parseUnicodeRange, pickFaces, rangeCovers, srcUrl, weightCovers, type Face } from "./fonts";
import { exportFileName, titleStem } from "./naming";
import { FPS, filmDuration, frameCount, frameTime, frames, locate } from "./schedule";
import { percent } from "./state";

const film = [
  { id: "a", duration: 6 },
  { id: "b", duration: 6 },
  { id: "c", duration: 7 },
  { id: "d", duration: 8 },
  { id: "e", duration: 8 },
];

describe("frame schedule", () => {
  it("covers the film at 30 fps", () => {
    expect(FPS).toBe(30);
    expect(filmDuration(film)).toBe(35);
    expect(frameCount(35)).toBe(1050);
    expect([...frames(film)]).toHaveLength(1050);
  });

  it("rounds a partial last frame up and never adds one for float noise", () => {
    expect(frameCount(1.01)).toBe(31);
    expect(frameCount(0.1 + 0.2)).toBe(9);
    expect(frameCount(10 / 3)).toBe(100);
    expect(frameCount(0)).toBe(0);
    expect(frameCount(-1)).toBe(0);
  });

  it("stamps frame i at i / fps, ending before the film does", () => {
    const all = [...frames(film)];
    all.forEach((f, i) => {
      expect(f.index).toBe(i);
      expect(f.time).toBe(frameTime(i));
    });
    expect(all[0].time).toBe(0);
    expect(all.at(-1)!.time).toBeCloseTo(35 - 1 / 30, 9);
  });

  it("cuts to the next scene on the boundary frame", () => {
    const all = [...frames(film)];
    expect(all[179]).toMatchObject({ scene: 0 });
    expect(all[179].local).toBeCloseTo(6 - 1 / 30, 9);
    expect(all[180]).toMatchObject({ scene: 1, local: 0 });
    expect(all[360]).toMatchObject({ scene: 2, local: 0 });
    expect(all[570]).toMatchObject({ scene: 3, local: 0 });
    expect(all[810]).toMatchObject({ scene: 4, local: 0 });
    const perScene = [0, 0, 0, 0, 0];
    for (const f of all) perScene[f.scene]++;
    expect(perScene).toEqual([180, 180, 210, 240, 240]);
  });

  it("locates film time the way the player does", () => {
    expect(locate(film, 0)).toMatchObject({ index: 0, t: 0 });
    expect(locate(film, 12.5)).toMatchObject({ index: 2, t: 0.5 });
    expect(locate(film, -3)).toMatchObject({ index: 0, t: 0 });
    const end = locate(film, 99);
    expect(end.index).toBe(4);
    expect(end.t).toBeCloseTo(8 - 1e-3, 9);
    expect(locate([{ duration: 2 }], 2).t).toBeCloseTo(2 - 1e-3, 9);
  });

  it("is deterministic", () => {
    expect([...frames(film)]).toEqual([...frames(film)]);
  });
});

describe("file naming", () => {
  it("names the file from the project title", () => {
    expect(exportFileName("The Coffee Run!", "mp4")).toBe("the-coffee-run.mp4");
    expect(exportFileName("  Launch day: v2.0  ", ".webm")).toBe("launch-day-v2-0.webm");
    expect(exportFileName("Café Crème", "mp4")).toBe("cafe-creme.mp4");
    expect(exportFileName("Team", "json", "characters")).toBe("team-characters.json");
  });

  it("falls back to film when the title has nothing usable", () => {
    expect(titleStem("")).toBe("film");
    expect(titleStem(undefined)).toBe("film");
    expect(titleStem("東京")).toBe("film");
    expect(titleStem("---")).toBe("film");
  });

  it("keeps names short and without trailing hyphens", () => {
    const stem = titleStem(`${"word ".repeat(30)}end`);
    expect(stem.length).toBeLessThanOrEqual(60);
    expect(stem.endsWith("-")).toBe(false);
  });
});

describe("progress", () => {
  it("shows whole percent and holds below 100 until the file exists", () => {
    expect(percent(0, 1050)).toBe(0);
    expect(percent(525, 1050)).toBe(50);
    expect(percent(1050, 1050)).toBe(99);
    expect(percent(1, 0)).toBe(0);
  });
});

describe("embedded fonts", () => {
  const face = (p: Partial<Face>): Face => ({
    family: "Hanken Grotesk",
    weight: "600",
    style: "normal",
    unicodeRange: "U+??, U+131, U+2000-206F",
    url: "http://x/latin.woff2",
    format: "woff2",
    ...p,
  });

  it("parses family lists and unicode ranges", () => {
    expect(familyNames(`"Hanken Grotesk", 'Hanken Grotesk Fallback', sans-serif`)).toEqual([
      "Hanken Grotesk",
      "Hanken Grotesk Fallback",
      "sans-serif",
    ]);
    expect(parseUnicodeRange("U+??, U+131, U+460-52F, U+4??")).toEqual([
      [0, 0xff],
      [0x131, 0x131],
      [0x460, 0x52f],
      [0x400, 0x4ff],
    ]);
    expect(rangeCovers("", [0x4e2d])).toBe(true);
    expect(rangeCovers("U+460-52F", [65, 66])).toBe(false);
  });

  it("matches weights, including variable ranges and keywords", () => {
    expect(weightCovers("600", 600)).toBe(true);
    expect(weightCovers("600", 400)).toBe(false);
    expect(weightCovers("100 900", 650)).toBe(true);
    expect(weightCovers("bold", 700)).toBe(true);
    expect(weightCovers("normal", 700)).toBe(false);
  });

  it("embeds only the faces the frame's text uses", () => {
    const faces = [
      face({}),
      face({ weight: "400" }),
      face({ unicodeRange: "U+460-52F", url: "http://x/cyrillic.woff2" }),
      face({ family: "DM Mono" }),
    ];
    const use = { families: new Set(["Hanken Grotesk", "sans-serif"]), weights: new Set([600]), codepoints: new Set([72, 105]) };
    expect(pickFaces(faces, use)).toEqual([faces[0]]);
    expect(pickFaces(faces, { ...use, codepoints: new Set() })).toEqual([]);
  });

  it("embeds the 800 caption face when captions use it", () => {
    const faces = [face({}), face({ weight: "800", url: "http://x/800.woff2" })];
    const use = { families: new Set(["Hanken Grotesk"]), weights: new Set([800]), codepoints: new Set([72]) };
    expect(pickFaces(faces, use)).toEqual([faces[1]]);
  });

  it("reads the url from a src descriptor and writes a self-contained face", () => {
    expect(srcUrl(`url("../media/a.woff2") format("woff2")`)).toEqual({ url: "../media/a.woff2", format: "woff2" });
    expect(srcUrl(`url(/f.ttf)`)).toEqual({ url: "/f.ttf", format: "" });
    expect(srcUrl(`local("Arial")`)).toBeNull();
    const css = faceCss(face({}), "data:font/woff2;base64,AAAA");
    expect(css).toContain(`font-family:"Hanken Grotesk"`);
    expect(css).toContain("font-weight:600");
    expect(css).toContain("src:url(data:font/woff2;base64,AAAA)");
  });
});
