import { describe, expect, it } from "vitest";
import { applyOps, getAt, parsePointer, PatchError, toPointer, type Op } from "./patch";

const doc = () => ({
  name: "Founder",
  features: ["olive jacket", "laptop bag"],
  spec: { hair: { color: "#111111" }, extras: [{ id: "a" }, { id: "b" }] },
  "a/b": { "c~d": 1 },
});

describe("pointers", () => {
  it("parses and re-encodes escaped tokens", () => {
    expect(parsePointer("/a~1b/c~0d")).toEqual(["a/b", "c~d"]);
    expect(toPointer(["a/b", "c~d"])).toBe("/a~1b/c~0d");
    expect(parsePointer("")).toEqual([]);
    expect(toPointer([])).toBe("");
  });

  it("rejects a pointer without a leading slash", () => {
    expect(() => parsePointer("spec")).toThrow(PatchError);
  });

  it("getAt reads nested values and escaped keys", () => {
    expect(getAt(doc(), "/spec/hair/color")).toBe("#111111");
    expect(getAt(doc(), "/spec/extras/1/id")).toBe("b");
    expect(getAt(doc(), "/a~1b/c~0d")).toBe(1);
    expect(() => getAt(doc(), "/spec/nope")).toThrow(PatchError);
  });
});

describe("applyOps in objects", () => {
  it("adds a new key", () => {
    const r = applyOps(doc(), [{ op: "add", path: "/spec/skin", value: "#E5B595" }]);
    expect((r.doc.spec as Record<string, unknown>).skin).toBe("#E5B595");
    expect(r.inverse).toEqual([{ op: "remove", path: "/spec/skin" }]);
  });

  it("add over an existing key replaces it", () => {
    const r = applyOps(doc(), [{ op: "add", path: "/name", value: "Boss" }]);
    expect(r.doc.name).toBe("Boss");
    expect(r.inverse).toEqual([{ op: "replace", path: "/name", value: "Founder" }]);
  });

  it("replaces and removes existing keys", () => {
    const r = applyOps(doc(), [
      { op: "replace", path: "/spec/hair/color", value: "#222222" },
      { op: "remove", path: "/name" },
    ]);
    expect(r.doc.spec.hair.color).toBe("#222222");
    expect("name" in r.doc).toBe(false);
  });

  it("does not mutate the input or share structure with the result", () => {
    const original = doc();
    const copy = structuredClone(original);
    const value = { nested: [1] };
    const r = applyOps(original, [{ op: "add", path: "/extra", value }]);
    expect(original).toEqual(copy);
    value.nested.push(2);
    expect((r.doc as Record<string, unknown>).extra).toEqual({ nested: [1] });
  });

  it("can set a value to null", () => {
    expect(applyOps(doc(), [{ op: "replace", path: "/name", value: null }]).doc.name).toBeNull();
  });
});

describe("applyOps in arrays", () => {
  it("adds at an index, shifting later items", () => {
    const r = applyOps(doc(), [{ op: "add", path: "/features/1", value: "scarf" }]);
    expect(r.doc.features).toEqual(["olive jacket", "scarf", "laptop bag"]);
  });

  it('appends with "-" and resolves the index', () => {
    const r = applyOps(doc(), [{ op: "add", path: "/spec/extras/-", value: { id: "c" } }]);
    expect(r.doc.spec.extras.map((e) => e.id)).toEqual(["a", "b", "c"]);
    expect(r.resolved).toEqual([{ op: "add", path: "/spec/extras/2", value: { id: "c" } }]);
    expect(r.inverse).toEqual([{ op: "remove", path: "/spec/extras/2" }]);
  });

  it("allows adding at index == length", () => {
    expect(applyOps(doc(), [{ op: "add", path: "/features/2", value: "x" }]).doc.features).toHaveLength(3);
  });

  it("removes and replaces by index", () => {
    const r = applyOps(doc(), [
      { op: "remove", path: "/features/0" },
      { op: "replace", path: "/spec/extras/1", value: { id: "z" } },
    ]);
    expect(r.doc.features).toEqual(["laptop bag"]);
    expect(r.doc.spec.extras[1]).toEqual({ id: "z" });
  });

  it("applies ops in order, so a later op sees the earlier one", () => {
    const r = applyOps(doc(), [
      { op: "add", path: "/features/-", value: "x" },
      { op: "replace", path: "/features/2", value: "y" },
    ]);
    expect(r.doc.features).toEqual(["olive jacket", "laptop bag", "y"]);
  });
});

describe("applyOps errors", () => {
  const bad: [string, Op][] = [
    ["replace on a missing key", { op: "replace", path: "/spec/missing", value: 1 }],
    ["remove on a missing key", { op: "remove", path: "/spec/missing" }],
    ["missing parent", { op: "add", path: "/nope/deeper", value: 1 }],
    ["index past the end", { op: "replace", path: "/features/2", value: "x" }],
    ["add far past the end", { op: "add", path: "/features/9", value: "x" }],
    ["remove at length", { op: "remove", path: "/features/2" }],
    ["non-numeric index", { op: "replace", path: "/features/first", value: "x" }],
    ["leading-zero index", { op: "replace", path: "/features/01", value: "x" }],
    ["negative index", { op: "add", path: "/features/-1", value: "x" }],
    ['"-" on replace', { op: "replace", path: "/features/-", value: "x" }],
    ["no leading slash", { op: "add", path: "features/-", value: "x" }],
    ["add without a value", { op: "add", path: "/name" }],
    ["replace without a value", { op: "replace", path: "/name" }],
    ["remove the whole document", { op: "remove", path: "" }],
    ["descend into a string", { op: "add", path: "/name/first", value: 1 }],
  ];
  it.each(bad)("%s throws PatchError", (_n, op) => {
    expect(() => applyOps(doc(), [op])).toThrow(PatchError);
  });

  it("names the failing path in the message", () => {
    expect(() => applyOps(doc(), [{ op: "replace", path: "/spec/missing", value: 1 }])).toThrow(/\/spec\/missing/);
  });

  it("fails the whole batch and leaves the input intact", () => {
    const original = doc();
    const copy = structuredClone(original);
    expect(() =>
      applyOps(original, [
        { op: "replace", path: "/name", value: "ok" },
        { op: "remove", path: "/spec/missing" },
      ]),
    ).toThrow(PatchError);
    expect(original).toEqual(copy);
  });

  it("a whole-document replace works", () => {
    const r = applyOps(doc(), [{ op: "replace", path: "", value: { fresh: true } }]);
    expect(r.doc).toEqual({ fresh: true });
    expect(applyOps(r.doc, r.inverse).doc).toEqual(doc());
  });
});

describe("undo round trip", () => {
  const mixes: [string, Op[]][] = [
    [
      "objects and arrays together",
      [
        { op: "add", path: "/spec/skin", value: "#E5B595" },
        { op: "replace", path: "/spec/hair/color", value: "#222222" },
        { op: "add", path: "/spec/extras/-", value: { id: "c" } },
        { op: "add", path: "/features/0", value: "scarf" },
        { op: "remove", path: "/features/2" },
        { op: "remove", path: "/name" },
        { op: "add", path: "/name", value: "Back" },
      ],
    ],
    [
      "repeated edits to the same place",
      [
        { op: "replace", path: "/name", value: "A" },
        { op: "replace", path: "/name", value: "B" },
        { op: "add", path: "/features/-", value: "x" },
        { op: "add", path: "/features/-", value: "y" },
        { op: "remove", path: "/features/0" },
      ],
    ],
    ["add over an existing key then remove it", [{ op: "add", path: "/name", value: "Z" }, { op: "remove", path: "/name" }]],
    ["escaped keys", [{ op: "replace", path: "/a~1b/c~0d", value: { deep: [1, 2] } }]],
    ["nested object swap", [{ op: "replace", path: "/spec", value: { hair: null, extras: [] } }]],
  ];
  it.each(mixes)("%s", (_n, ops) => {
    const original = doc();
    const forward = applyOps(original, ops);
    const back = applyOps(forward.doc, forward.inverse);
    expect(back.doc).toEqual(original);
  });

  it("inverse of the inverse redoes the change", () => {
    const ops: Op[] = [
      { op: "add", path: "/spec/extras/-", value: { id: "c" } },
      { op: "replace", path: "/name", value: "N" },
    ];
    const forward = applyOps(doc(), ops);
    const back = applyOps(forward.doc, forward.inverse);
    const again = applyOps(back.doc, back.inverse);
    expect(again.doc).toEqual(forward.doc);
  });

  it("the resolved ops replay to the same result", () => {
    const ops: Op[] = [
      { op: "add", path: "/features/-", value: "x" },
      { op: "add", path: "/spec/extras/-", value: { id: "c" } },
    ];
    const r = applyOps(doc(), ops);
    expect(applyOps(doc(), r.resolved).doc).toEqual(r.doc);
  });
});
