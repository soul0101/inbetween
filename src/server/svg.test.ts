import { describe, expect, it } from "vitest";
import { cleanSvg, drawsSomething, safeSvg } from "./svg";

describe("cleanSvg", () => {
  it("drops script, style, text, image, gradients and foreignObject with their contents", () => {
    const input =
      `<g><script>alert(1)</script><style>rect{fill:red}</style><text x="1" y="2">hello</text>` +
      `<image href="http://evil.test/a.png"/><linearGradient id="g"><stop offset="0"/></linearGradient>` +
      `<radialGradient id="r"></radialGradient><foreignObject><div>hi</div></foreignObject>` +
      `<rect x="0" y="0" width="10" height="10" fill="#abc"/></g>`;
    const r = cleanSvg(input);
    expect(r.svg).toBe(`<g><rect x="0" y="0" width="10" height="10" fill="#AABBCC"/></g>`);
    for (const t of ["script", "style", "text", "image", "linearGradient", "radialGradient", "foreignObject"]) expect(r.dropped).toContain(t);
    expect(r.svg).not.toMatch(/alert|hello|evil|div/);
  });

  it("drops filters, defs, use, links, comments and CDATA", () => {
    const r = cleanSvg(`<!-- hi --><defs><path d="M0 0"/></defs><a href="x"><rect width="1" height="1"/></a><use href="#a"/><![CDATA[boom]]><circle r="3"/>`);
    expect(r.svg).toBe(`<circle r="3"/>`);
    expect(r.dropped).toEqual(expect.arrayContaining(["comments", "cdata", "defs", "a"]));
  });

  it("drops on* attributes, style attributes, href and url() fills", () => {
    const r = cleanSvg(
      `<rect onclick="alert(1)" onload='x()' style="fill:red" href="http://x" xlink:href="#a" class="c" id="i" fill="url(#g)" stroke="#123456" width="5" height="5"/>`,
    );
    expect(r.svg).toBe(`<rect stroke="#123456" width="5" height="5"/>`);
    expect(r.svg).not.toMatch(/on\w+=|style|href|url\(|class|id=/i);
    expect(r.dropped).toEqual(expect.arrayContaining(["onclick attribute", "onload attribute", "style attribute", "href attribute", "fill attribute"]));
  });

  it("keeps every allowed element", () => {
    const input =
      `<g><path d="M0 0 L10 10 Z"/><rect width="1" height="2"/><circle r="2"/><ellipse rx="1" ry="2"/>` +
      `<polygon points="0,0 1,1 2,0"/><polyline points="0,0 1,1"/><line x1="0" y1="0" x2="1" y2="1"/></g>`;
    const r = cleanSvg(input);
    for (const el of ["g", "path", "rect", "circle", "ellipse", "polygon", "polyline", "line"]) expect(r.svg).toContain(`<${el}`);
    expect(r.dropped).toEqual([]);
  });

  it("keeps allowed attributes and rejects malformed values", () => {
    const r = cleanSvg(
      `<path d="M0 0 L10 10" fill="none" stroke="red" stroke-width="2" stroke-linecap="round" stroke-linejoin="weird" transform="translate(1,2) rotate(3)" opacity="0.5"/>`,
    );
    expect(r.svg).toContain(`d="M0 0 L10 10"`);
    expect(r.svg).toContain(`fill="none"`);
    expect(r.svg).toContain(`stroke="#C8553D"`);
    expect(r.svg).toContain(`stroke-linecap="round"`);
    expect(r.svg).toContain(`transform="translate(1,2) rotate(3)"`);
    expect(r.svg).not.toContain("stroke-linejoin");
    expect(cleanSvg(`<path d="M0 0 <script>"/>`).svg).not.toContain("script");
    expect(cleanSvg(`<rect width="javascript:1" height="2"/>`).svg).toBe(`<rect height="2"/>`);
    expect(cleanSvg(`<rect transform="url(#x)" width="1"/>`).svg).toBe(`<rect width="1"/>`);
  });

  it("normalises colours to #RRGGBB, accepts single quotes", () => {
    const r = cleanSvg(`<rect fill='rgb(10, 20, 30)' stroke="navy" width="1" height="1"/>`);
    expect(r.svg).toBe(`<rect fill="#0A141E" stroke="#34465F" width="1" height="1"/>`);
  });

  it("closes an unclosed <g>", () => {
    const r = cleanSvg(`<g><g><rect width="1" height="1"/>`);
    expect(r.svg).toBe(`<g><g><rect width="1" height="1"/></g></g>`);
  });

  it("ignores a stray closing tag and still balances nesting", () => {
    expect(cleanSvg(`</g><g><rect width="1" height="1"/></g></g>`).svg).toBe(`<g><rect width="1" height="1"/></g>`);
  });

  it("removes empty groups", () => {
    expect(cleanSvg(`<g><g></g></g><rect width="1" height="1"/>`).svg).toBe(`<rect width="1" height="1"/>`);
  });

  it("notes loose text", () => {
    expect(cleanSvg(`hello <rect width="1" height="1"/>`).dropped).toContain("text");
  });

  it("is idempotent", () => {
    const once = cleanSvg(`<g><rect fill="red" width="4" height="4"/><circle r="2" fill="#abc"/></g>`).svg;
    expect(cleanSvg(once).svg).toBe(once);
  });

  it("copes with empty and non-string input", () => {
    expect(cleanSvg("").svg).toBe("");
    expect(cleanSvg(undefined as unknown as string).svg).toBe("");
  });
});

describe("safeSvg", () => {
  it("returns a drawing without active content", () => {
    const out = safeSvg(`<script>alert(1)</script><rect onclick="x()" width="10" height="10" fill="red"/>`);
    expect(out).toContain("<rect");
    expect(out).not.toMatch(/script|onclick|alert/i);
    expect(drawsSomething(out)).toBe(true);
  });

  it("returns something empty for a hostile-only input", () => {
    const out = safeSvg(`<script>alert(1)</script><text>x</text>`);
    expect(drawsSomething(out)).toBe(false);
    expect(out).not.toMatch(/script|alert/i);
  });
});

describe("drawsSomething", () => {
  it("is true only when a shape is present", () => {
    expect(drawsSomething(`<g><path d="M0 0"/></g>`)).toBe(true);
    expect(drawsSomething(`<g></g>`)).toBe(false);
    expect(drawsSomething("")).toBe(false);
  });
});
