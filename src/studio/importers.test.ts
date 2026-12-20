import { describe, it, expect } from "vitest";
import { importLottie, importSvg } from "./importers";

const FORBIDDEN = /<script|<text|<image|url\(|\son\w+=|href/i;

describe("importSvg", () => {
  it("replaces gradient fills with the first stop colour", () => {
    const svg = `<svg viewBox="0 0 100 100"><defs><linearGradient id="g"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient></defs><rect width="50" height="50" fill="url(#g)"/></svg>`;
    const item = importSvg(svg, "a.svg", "a");
    expect(item.spec?.svg).toContain('fill="#ff0000"');
    expect(item.dropped).toContain("Gradients");
    expect(item.spec?.svg).not.toMatch(FORBIDDEN);
  });

  it("drops scripts and event handlers", () => {
    const svg = `<svg width="50" height="50"><script>alert(1)</script><circle cx="5" cy="5" r="4" onclick="evil()"/></svg>`;
    const item = importSvg(svg, "a.svg", "a");
    expect(item.dropped).toEqual(expect.arrayContaining(["Scripts", "Interactivity"]));
    expect(item.spec?.svg).toContain("<circle");
    expect(item.spec?.svg).not.toMatch(FORBIDDEN);
  });

  it("drops text but keeps shapes", () => {
    const svg = `<svg viewBox="0 0 10 10"><text x="1" y="1">Hi</text><rect width="5" height="5"/></svg>`;
    const item = importSvg(svg, "a.svg", "a");
    expect(item.dropped).toContain("Text");
    expect(item.spec?.svg).not.toMatch(/<text|Hi/);
  });

  it("measures from the viewBox and scales down", () => {
    const item = importSvg(`<svg viewBox="0 0 480 240"><rect width="480" height="240"/></svg>`, "a.svg", "a");
    expect(item.spec?.width).toBe(240);
    expect(item.spec?.height).toBe(120);
    expect(item.spec?.svg).toContain("scale(0.5)");
  });

  it("translates a viewBox with an origin", () => {
    const item = importSvg(`<svg viewBox="10 20 100 50"><rect width="5" height="5"/></svg>`, "a.svg", "a");
    expect(item.spec?.svg).toContain("translate(-10 -20)");
    expect(item.spec?.svg).not.toContain("scale");
  });

  it("measures from width and height", () => {
    const item = importSvg(`<svg width="60px" height="30px"><rect width="5" height="5"/></svg>`, "a.svg", "a");
    expect([item.spec?.width, item.spec?.height]).toEqual([60, 30]);
    expect(item.spec?.svg.startsWith("<rect")).toBe(true);
  });

  it("strips links, styles and filters", () => {
    const svg = `<svg><a xlink:href="http://x"><path d="M0 0L5 5" style="fill:#123456;filter:url(#f)" class="c"/></a><image href="x.png"/></svg>`;
    const item = importSvg(svg, "a.svg", "a");
    expect(item.spec?.svg).toContain('fill="#123456"');
    expect(item.dropped).toEqual(expect.arrayContaining(["Links", "Filters", "Embedded images"]));
    expect(item.spec?.svg).not.toMatch(FORBIDDEN);
  });

  it("derives names", () => {
    const svg = `<svg><rect width="1" height="1"/></svg>`;
    expect(importSvg(svg, "logo.svg", "a").name).toBe("Logo");
    expect(importSvg(svg, "my_icon-2.svg", "a").name).toBe("My icon 2");
  });

  it("rejects non-SVG input", () => {
    expect(() => importSvg("hello", "a.svg", "a")).toThrow("This file is not an SVG drawing");
  });
});

describe("importLottie", () => {
  const base = { v: "5.7.0", fr: 30, ip: 0, op: 60, w: 480, h: 240 };

  it("removes what the player cannot keep and lists it once", () => {
    const anim = {
      ...base,
      layers: [
        { ty: 4, ks: { r: { a: 0, k: 0, x: "wiggle(1,2)" } }, ef: [{ ty: 5 }] },
        { ty: 5 },
        { ty: 4, ks: { o: { x: "time" } } },
      ],
    };
    const item = importLottie(JSON.stringify(anim), "spin.json", "s");
    expect(item.dropped).toEqual(["Expressions", "Effects"]);
    expect(item.format).toBe("lottie");
    expect(JSON.stringify(item.lottie)).not.toContain("wiggle");
    expect(JSON.stringify(item.lottie)).not.toContain('"time"');
    expect((item.lottie as { layers: { ef?: unknown[] }[] }).layers[0].ef).toEqual([]);
  });

  it("blanks linked images and fonts, keeps embedded ones", () => {
    const png = "data:image/png;base64,AAAA";
    const anim = {
      ...base,
      layers: [],
      assets: [{ id: "c", layers: [{ ty: 4, ef: [{}] }] }, { id: "i", u: "img/", p: "a.png" }, { id: "j", u: "", p: png, e: 1 }],
      fonts: { list: [{ fName: "A", fPath: "https://example.com/a.css" }] },
    };
    const item = importLottie(JSON.stringify(anim), "a.json", "a");
    expect(item.dropped).toEqual(["Effects", "Linked images", "Linked fonts"]);
    const out = item.lottie as { assets: { p?: string; u?: string }[] };
    expect(out.assets).toHaveLength(3);
    expect(out.assets[1].p).toMatch(/^data:/);
    expect(out.assets[2].p).toBe(png);
  });

  it("builds an aspect-ratio placeholder", () => {
    const item = importLottie(JSON.stringify({ ...base, layers: [] }), "a.json", "a");
    expect([item.spec?.width, item.spec?.height]).toEqual([240, 120]);
    expect(item.spec?.svg).toContain('rx="12"');
    expect(item.dropped).toEqual([]);
  });

  it("throws on bad input", () => {
    const msg = "This file is not a Lottie animation";
    expect(() => importLottie("{nope", "a.json", "a")).toThrow(msg);
    expect(() => importLottie(JSON.stringify({ v: "5", w: 1, h: 1 }), "a.json", "a")).toThrow(msg);
  });
});
