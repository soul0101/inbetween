import { describe, expect, it } from "vitest";
import { animateKey, drawKey, noteKey } from "./departments/keys";
import { recordingKey } from "./providers";

const msg = (s: string) => [{ role: "user" as const, content: s }];

describe("semantic replay keys", () => {
  it("ignores the prompt text when a replay key is given, but not the attempt", () => {
    const k = drawKey({ id: "a", name: "A", kind: "character", features: ["red  scarf"] }, "Line one.\n");
    const a = recordingKey({ department: "drawing", messages: msg("one prompt"), replayKey: k, attempt: 1 });
    const b = recordingKey({ department: "drawing", messages: msg("another prompt"), replayKey: drawKey({ id: "a", name: "A", kind: "character", features: ["red scarf"] }, "Line one."), attempt: 1 });
    expect(a).toBe(b);
    expect(recordingKey({ department: "drawing", messages: msg("x"), replayKey: k, attempt: 2 })).not.toBe(a);
  });

  it("keys a scene note by scope id and text only", () => {
    expect(noteKey({ kind: "scene", sceneId: "s", castId: "x", clipId: "c1" }, "Faster. ")).toEqual(noteKey({ kind: "scene", sceneId: "s" }, "faster"));
  });

  it("keys animation by scene id and line plus the cast's meaning, not specs or status", () => {
    const cast = [{ id: "a", name: "A", kind: "character" as const, features: ["x"], count: 3 }];
    const m = [{ castId: "a" }];
    expect(animateKey({ id: "s", line: "Hi  there", mentions: m }, cast, "S")).toEqual(
      animateKey({ id: "s", line: "Hi there", mentions: m }, [{ ...cast[0] }, { id: "b", name: "B", kind: "prop", features: [] }], " S "),
    );
  });
});
