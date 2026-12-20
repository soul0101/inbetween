import { describe, expect, it } from "vitest";
import type { Change, PatchOp, Project } from "./contract";
import { applyChange, applyOps, PatchError, redoChange, undoChange } from "./patch";
import { demoProject } from "./fixtures";

const READY = demoProject("ready");
const S1 = READY.scenes[0].id;
/** A scene with at least five clips, for independent-change tests. */
const BIG = READY.scenes.find((s) => s.clips.length >= 5)!.id;
const S = { kind: "scene", id: S1 } as const;
const C = { kind: "cast", id: READY.cast[0].id } as const;

function project(): Project {
  return demoProject("ready");
}

function frozenCopy<T>(v: T): T {
  return structuredClone(v);
}

describe("applyOps", () => {
  it("adds, replaces and removes object keys", () => {
    const p = project();
    const before = frozenCopy(p);
    const r = applyOps(p, [
      { target: S, op: "add", path: "/caption", value: { text: "Hi", position: "bottom" } },
      { target: S, op: "replace", path: "/duration", value: 9 },
      { target: C, op: "remove", path: "/features/2" },
    ]);
    const s1 = r.project.scenes.find((s) => s.id === S1)!;
    expect(s1.caption).toEqual({ text: "Hi", position: "bottom" });
    expect(s1.duration).toBe(9);
    expect(r.project.cast[0].features).toEqual(p.cast[0].features.filter((_, i) => i !== 2));
    expect(p).toEqual(before);
    expect(applyOps(r.project, r.inverse).project).toEqual(before);
  });

  it("appends with - and inverts to a remove at the concrete index", () => {
    const p = project();
    const n = p.scenes[0].clips.length;
    const clip = { id: "x", actor: "founder", verb: "wait", t0: 5, t1: 6 };
    const r = applyOps(p, [{ target: S, op: "add", path: "/clips/-", value: clip }]);
    expect(r.project.scenes[0].clips[n]).toEqual(clip);
    expect(r.inverse).toEqual([{ target: S, op: "remove", path: `/clips/${n}` }]);
    expect(applyOps(r.project, r.inverse).project).toEqual(p);
  });

  it("inserts into and removes from arrays by index", () => {
    const p = project();
    const r = applyOps(p, [{ target: C, op: "add", path: "/features/0", value: "tired" }]);
    expect(r.project.cast[0].features[0]).toBe("tired");
    const r2 = applyOps(r.project, [{ target: S, op: "remove", path: "/clips/0" }]);
    expect(r2.inverse[0]).toEqual({ target: S, op: "add", path: "/clips/0", value: p.scenes[0].clips[0] });
    expect(applyOps(applyOps(r2.project, r2.inverse).project, r.inverse).project).toEqual(p);
  });

  it("replace of a missing key inverts to remove", () => {
    const p = project();
    const r = applyOps(p, [{ target: S, op: "replace", path: "/clips/0/params/speed", value: 2 }]);
    expect(r.inverse).toEqual([{ target: S, op: "remove", path: "/clips/0/params/speed" }]);
    expect(applyOps(r.project, r.inverse).project).toEqual(p);
  });

  it("handles ~0 and ~1 escapes", () => {
    const p = project();
    const r = applyOps(p, [{ target: S, op: "add", path: "/clips/0/params/a~1b~0c", value: 1 }]);
    expect((r.project.scenes[0].clips[0].params as Record<string, unknown>)["a/b~c"]).toBe(1);
    expect(r.inverse[0].path).toBe("/clips/0/params/a~1b~0c");
    expect(applyOps(r.project, r.inverse).project).toEqual(p);
  });

  it("returns inverses in undo order for several ops on the same array", () => {
    const p = project();
    const ops: PatchOp[] = [
      { target: C, op: "add", path: "/features/-", value: "a" },
      { target: C, op: "add", path: "/features/-", value: "b" },
      { target: C, op: "remove", path: "/features/0" },
    ];
    const r = applyOps(p, ops);
    expect(r.project.cast[0].features).toEqual([...p.cast[0].features.slice(1), "a", "b"]);
    expect(applyOps(r.project, r.inverse).project).toEqual(p);
  });

  it("throws PatchError and leaves the input untouched", () => {
    const p = project();
    const before = frozenCopy(p);
    const bad: PatchOp[][] = [
      [{ target: { kind: "scene", id: "nope" }, op: "replace", path: "/duration", value: 1 }],
      [{ target: { kind: "cast", id: "nope" }, op: "replace", path: "/name", value: "x" }],
      [{ target: S, op: "replace", path: "/missing/deep", value: 1 }],
      [{ target: S, op: "remove", path: "/nothere" }],
      [{ target: S, op: "replace", path: "/clips/99/t0", value: 1 }],
      [{ target: S, op: "add", path: "/clips/01", value: 1 }],
      [{ target: S, op: "replace", path: "duration", value: 1 }],
      [
        { target: S, op: "replace", path: "/duration", value: 1 },
        { target: S, op: "remove", path: "/clips/50" },
      ],
    ];
    for (const ops of bad) expect(() => applyOps(p, ops)).toThrow(PatchError);
    expect(p).toEqual(before);
  });

  it("does not share structure with the op value", () => {
    const p = project();
    const value = { text: "x", position: "top" };
    const r = applyOps(p, [{ target: S, op: "add", path: "/caption", value }]);
    value.text = "changed";
    expect(r.project.scenes[0].caption?.text).toBe("x");
  });
});

describe("changes", () => {
  const a: Change = { id: "a", summary: "first", ops: [{ target: { kind: "scene", id: BIG }, op: "replace", path: "/clips/2/t0", value: 1.5 }] };
  const b: Change = { id: "b", summary: "second", ops: [{ target: { kind: "scene", id: BIG }, op: "replace", path: "/clips/4/t0", value: 2.5 }] };

  it("undoes the earlier of two independent changes and keeps the later", () => {
    const p0 = project();
    const ra = applyChange(p0, a);
    const rb = applyChange(ra.project, b);
    expect(ra.change.inverse).toBeDefined();
    const undone = undoChange(rb.project, ra.change);
    const s4 = undone.scenes.find((s) => s.id === BIG)!;
    expect(s4.clips[2].t0).toBe(p0.scenes.find((s) => s.id === BIG)!.clips[2].t0);
    expect(s4.clips[4].t0).toBe(2.5);
    const redone = redoChange(undone, ra.change);
    expect(redone.project).toEqual(rb.project);
    expect(undoChange(undoChange(redone.project, redone.change), rb.change)).toEqual(p0);
  });

  it("refuses to undo a change that was never applied", () => {
    expect(() => undoChange(project(), a)).toThrow(PatchError);
  });
});
