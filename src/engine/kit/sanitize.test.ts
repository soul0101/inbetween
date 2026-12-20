import { describe, expect, test } from "vitest";
import { sanitizeSvg } from "./sanitize";

describe("sanitizeSvg", () => {
  test("keeps a normal fragment intact", () => {
    const src =
      '<g transform="translate(10 20) rotate(45)"><rect x="1" y="2" width="30" height="40" rx="2" fill="#ff00aa"/>' +
      '<circle cx="5" cy="5" r="3" fill="rgba(1,2,3,0.5)" stroke="white" stroke-width="2px"/>' +
      '<path d="M0 0L10 10Z" fill="none" stroke-linecap="round"/>' +
      '<polygon points="0,0 10,0 5,5"/><line x1="0" y1="0" x2="1" y2="1"/>' +
      '<ellipse cx="1" cy="1" rx="2" ry="3" opacity=".5"/><polyline points="1 2 3 4"/></g>';
    expect(sanitizeSvg(src)).toBe(src);
  });

  test("strips dangerous elements with their content", () => {
    const src =
      '<script>alert(1)</script><style>*{}</style><image href="x"/><use href="#a"/>' +
      "<foreignObject><div>hi</div></foreignObject><a href='x'><rect width=\"1\"/></a>" +
      "<text>hello</text><defs><linearGradient><stop/></linearGradient></defs>" +
      '<radialGradient><stop/></radialGradient><path d="M0 0"/>';
    expect(sanitizeSvg(src)).toBe('<path d="M0 0"/>');
  });

  test("strips forbidden attributes", () => {
    const src =
      '<rect onclick="x()" onload="y" ONLOAD="z" href="a" xlink:href="b" style="fill:red" class="c" id="i" data-x="1" width="5"/>';
    expect(sanitizeSvg(src)).toBe('<rect width="5"/>');
  });

  test("drops unsafe values", () => {
    expect(sanitizeSvg('<rect fill="url(#x)" stroke="red"/>')).toBe('<rect stroke="red"/>');
    expect(sanitizeSvg('<rect fill="javascript:alert(1)"/>')).toBe("<rect/>");
    expect(sanitizeSvg('<rect fill="currentColor"/>')).toBe("<rect/>");
    expect(sanitizeSvg('<rect fill="CURRENTCOLOR"/>')).toBe("<rect/>");
    expect(sanitizeSvg('<rect width="abc" height="4"/>')).toBe('<rect height="4"/>');
    expect(sanitizeSvg('<rect fill="re&#100;"/>')).toBe("<rect/>");
    expect(sanitizeSvg('<path d="M0 0 L1 1 \\u0041"/>')).toBe("<path/>");
    expect(sanitizeSvg('<g transform="translate(1) foo(2)"/>')).toBe("<g></g>");
    expect(sanitizeSvg('<rect stroke-linecap="evil"/>')).toBe("<rect/>");
  });

  test("handles quoting styles, case, and > in values", () => {
    expect(sanitizeSvg("<rect width='5' height=6 fill=red/>")).toBe(
      '<rect width="5" height="6" fill="red"/>',
    );
    expect(sanitizeSvg('<RECT WIDTH="5"></RECT>')).toBe('<rect width="5"/>');
    expect(sanitizeSvg('<rect data-x="a>b" width="5"/><circle r="1"/>')).toBe(
      '<rect width="5"/><circle r="1"/>',
    );
  });

  test("unwraps outer svg and keeps nested g", () => {
    const out = sanitizeSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><g><g><rect width="1"/></g></g></svg>',
    );
    expect(out).toBe('<g><g><rect width="1"/></g></g>');
  });

  test("handles unbalanced tags, children of shapes, comments", () => {
    expect(sanitizeSvg("</g></g><g><rect/>")).toBe("<g><rect/></g>");
    expect(sanitizeSvg('<path d="M0 0"><animate attributeName="d"/></path><rect/>')).toBe(
      '<path d="M0 0"/><rect/>',
    );
    expect(sanitizeSvg("<!-- c --><![CDATA[x]]><?pi?><!DOCTYPE x>text<rect/>")).toBe("<rect/>");
  });

  test("caps depth and output size", () => {
    const deep = "<g>".repeat(100) + "<rect/>" + "</g>".repeat(100);
    const out = sanitizeSvg(deep);
    expect(out.match(/<g>/g)?.length).toBe(32);
    const big = '<rect width="1"/>'.repeat(50000);
    expect(sanitizeSvg(big).length).toBeLessThanOrEqual(200 * 1024);
    expect(sanitizeSvg("<g>" + big).endsWith("</g>")).toBe(true);
  });

  const adversarial = [
    '<script>alert(1)</script><rect onload="x"/>',
    '<rect fill="url(#a)" href="javascript:x" xlink:href="y"/>',
    '<svg onload=alert(1)><g onclick="a"><path d="M0 0" style="x"/></g></svg>',
    '<rect width="<script>" height=">"/>',
    '<<script>script>alert(1)<</script>/script>',
    '<a xlink:href="javascript:alert(1)"><rect/></a>',
    "<style>@import url(x)</style><rect/>",
    '<rect fill="  url( #x )"/>',
  ];

  test("adversarial inputs yield no dangerous substrings", () => {
    for (const src of adversarial) {
      const out = sanitizeSvg(src).toLowerCase();
      expect(out).not.toContain("<script");
      expect(out).not.toContain("on");
      expect(out).not.toContain("href");
      expect(out).not.toContain("url(");
      expect(out).not.toContain("javascript");
    }
  });

  test("is idempotent", () => {
    const inputs = [
      ...adversarial,
      "<rect width='5' height=6 fill=red/>",
      '<g transform="translate(1,2)"><path d="M0 0L1 1"><rect/></path></g>',
      "<g><g><rect/>",
    ];
    for (const src of inputs) {
      const once = sanitizeSvg(src);
      expect(sanitizeSvg(once)).toBe(once);
    }
  });

  test("never throws on random strings and stays idempotent", () => {
    const chars = `<>/="' abcdefghijklmnopqrstuvwxyz#()0123456789`;
    let seed = 12345;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    for (let k = 0; k < 500; k++) {
      let s = "";
      const len = Math.floor(rnd() * 200);
      for (let j = 0; j < len; j++) s += chars[Math.floor(rnd() * chars.length)];
      const out = sanitizeSvg(s);
      expect(typeof out).toBe("string");
      expect(sanitizeSvg(out)).toBe(out);
    }
    expect(sanitizeSvg("")).toBe("");
    expect(sanitizeSvg("<".repeat(100000))).toBe("");
  });
});
