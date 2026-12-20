import { describe, expect, it } from "vitest";
import { normaliseHex, paleAtLeast, lightness } from "./color";
import { extractJson, stripReasoning } from "./json";

const value = (text: string | null | undefined) => {
  const r = extractJson(text);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

describe("extractJson", () => {
  it("parses plain JSON", () => {
    expect(value('{"a":1,"b":[true,null]}')).toEqual({ a: 1, b: [true, null] });
  });

  it("parses a top-level array", () => {
    expect(value("[1,2,3]")).toEqual([1, 2, 3]);
  });

  it("reads a ```json fence", () => {
    expect(value('Sure:\n```json\n{"a":1}\n```\nDone.')).toEqual({ a: 1 });
  });

  it("reads a bare fence and an upper-case JSON fence", () => {
    expect(value('```\n{"a":2}\n```')).toEqual({ a: 2 });
    expect(value('```JSON\n{"a":3}\n```')).toEqual({ a: 3 });
  });

  it("drops <think> preambles, even ones holding braces", () => {
    expect(value('<think>maybe {"wrong": true} first</think>\n{"right": true}')).toEqual({ right: true });
    expect(value('<thinking>hm</thinking>{"x":1}')).toEqual({ x: 1 });
  });

  it("keeps what follows a closing tag when the opening tag is missing", () => {
    expect(stripReasoning('half a thought {"no":1}</think>{"yes":1}')).toBe('{"yes":1}');
    expect(value('half a thought</think>{"yes":1}')).toEqual({ yes: 1 });
  });

  it("finds the object between prose before and after", () => {
    expect(value('Here you go! {"a":{"b":2}} Let me know if that helps.')).toEqual({ a: { b: 2 } });
  });

  it("repairs trailing commas", () => {
    expect(value('{"a":[1,2,],"b":{"c":1,},}')).toEqual({ a: [1, 2], b: { c: 1 } });
  });

  it("strips line and block comments", () => {
    expect(value('{\n // the colour\n "a": 1, /* inline */ "b": 2\n}')).toEqual({ a: 1, b: 2 });
  });

  it("leaves comment-like text and commas inside strings alone", () => {
    expect(value('{"url":"http://x.test/a, ]","note":"/* keep */"}')).toEqual({ url: "http://x.test/a, ]", note: "/* keep */" });
  });

  it("handles braces and escaped quotes inside strings when balancing", () => {
    expect(value('prefix {"s":"a } b \\" { c"} suffix')).toEqual({ s: 'a } b " { c' });
  });

  it("skips an unbalanced start and finds a later object", () => {
    expect(value('oops { not closed. {"a":1}')).toEqual({ a: 1 });
  });

  it.each([["empty", ""], ["spaces", "   \n "], ["null", null], ["undefined", undefined]])("fails on %s input", (_n, input) => {
    const r = extractJson(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/empty/i);
  });

  it("fails on text without JSON", () => {
    const r = extractJson("I would rather not.");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/JSON/);
  });

  it("fails on only a reasoning block", () => {
    expect(extractJson("<think>{}</think>").ok).toBe(false);
  });
});

describe("normaliseHex", () => {
  it.each([
    ["#abc", "#AABBCC"],
    ["abc", "#AABBCC"],
    ["#a1b2c3", "#A1B2C3"],
    ["a1b2c3", "#A1B2C3"],
    ["  #A1B2C3  ", "#A1B2C3"],
    ["#a1b2c3ff", "#A1B2C3"],
    ["Red", "#C8553D"],
    ["navy", "#34465F"],
    ["GREY", "#8C8C8C"],
    ["rgb(255, 0, 10)", "#FF000A"],
    ["rgba(1, 2, 3, 0.5)", "#010203"],
    ["rgb(300,0,0)", "#FF0000"],
  ])("%s -> %s", (input, out) => {
    expect(normaliseHex(input)).toBe(out);
  });

  it.each([["banana"], [""], ["#12"], ["#GGGGGG"], [42], [null], [undefined], [{}]])("rejects %j", (input) => {
    expect(normaliseHex(input)).toBeNull();
  });
});

describe("paleAtLeast", () => {
  it("lifts a dark colour to at least the minimum lightness", () => {
    for (const hex of ["#000000", "#1F1F1F", "#34465F", "#7A7A4A"]) {
      const out = paleAtLeast(hex, 0.86);
      expect(out).toMatch(/^#[0-9A-F]{6}$/);
      expect(lightness(out)).toBeGreaterThanOrEqual(0.86);
    }
  });

  it("leaves an already pale colour unchanged", () => {
    expect(paleAtLeast("#F4EFE6", 0.86)).toBe("#F4EFE6");
    expect(paleAtLeast("#FFFFFF", 0.99)).toBe("#FFFFFF");
  });

  it("does not exceed white", () => {
    expect(paleAtLeast("#000000", 1.5)).toMatch(/^#[0-9A-F]{6}$/);
  });

  it("keeps hue order: mixing towards white never darkens a channel", () => {
    const before = [0x34, 0x46, 0x5f];
    const out = paleAtLeast("#34465F", 0.7);
    const after = [1, 3, 5].map((i) => parseInt(out.slice(i, i + 2), 16));
    after.forEach((c, i) => expect(c).toBeGreaterThanOrEqual(before[i]));
  });
});
