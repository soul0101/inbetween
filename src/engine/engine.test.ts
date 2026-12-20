import { describe, expect, test } from "vitest";
import { EASINGS } from "./easing";
import { apply, boneTransforms, jointWorld, solveLimbIK, aimParentAt, multiply, rotateAbout, translate } from "./fk";
import { blendPoses, restPose, sampleMotion, sampleRaw } from "./motion";
import { bipedMotions } from "./motions/biped";
import { referenceRig } from "./rigs/reference";
import { evaluateScene } from "./scene";
import { demoRigs, demoScene } from "./scenes/demo";
import { screenTest } from "./screentest";
import type { EaseName, Rig } from "./types";

const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe("easing", () => {
  test("every easing starts at 0 and ends at 1", () => {
    for (const [name, fn] of Object.entries(EASINGS)) {
      close(fn(0), 0);
      close(fn(1), 1);
      expect(Number.isFinite(fn(0.5)), name).toBe(true);
    }
  });
  test("back overshoots, settle does not", () => {
    const samples = (n: EaseName) => Array.from({ length: 101 }, (_, i) => EASINGS[n](i / 100));
    expect(Math.max(...samples("outBack"))).toBeGreaterThan(1.05);
    expect(Math.max(...samples("settle"))).toBeLessThanOrEqual(1 + 1e-9);
    expect(EASINGS.step(0.99)).toBe(0);
  });
});

describe("forward kinematics", () => {
  test("rest pose leaves joints where they were drawn", () => {
    const bt = boneTransforms(referenceRig, restPose());
    for (const id of Object.keys(referenceRig.joints)) {
      const p = jointWorld(referenceRig, bt, id);
      close(p.x, referenceRig.joints[id].x);
      close(p.y, referenceRig.joints[id].y);
    }
  });
  test("child transform composes parent rotation with its own about its pivot", () => {
    const pose = restPose();
    pose.rot["arm.L.upper"] = 30;
    pose.rot["arm.L.lower"] = -45;
    pose.root.dx = 12;
    const bt = boneTransforms(referenceRig, pose);
    const J = referenceRig.joints;
    const expected = multiply(
      translate(12, 0),
      multiply(rotateAbout(30, J["arm.L.upper"]), rotateAbout(-45, J["arm.L.lower"])),
    );
    bt["arm.L.lower"].forEach((v, i) => close(v, expected[i]));
    // Elbow moved by the shoulder only; wrist by both.
    const elbow = jointWorld(referenceRig, bt, "arm.L.lower");
    const e2 = apply(multiply(translate(12, 0), rotateAbout(30, J["arm.L.upper"])), J["arm.L.lower"]);
    close(elbow.x, e2.x);
    close(elbow.y, e2.y);
    // Bone length is preserved.
    const wrist = jointWorld(referenceRig, bt, "hand.L");
    close(Math.hypot(wrist.x - elbow.x, wrist.y - elbow.y), Math.hypot(J["hand.L"].x - J["arm.L.lower"].x, J["hand.L"].y - J["arm.L.lower"].y), 1e-6);
  });
  test("single-bone drag points the parent bone at the target", () => {
    const target = { x: 80, y: -250 };
    const { bone, rot } = aimParentAt(referenceRig, restPose(), "arm.L.lower", target);
    expect(bone).toBe("arm.L.upper");
    const pose = restPose();
    pose.rot[bone] = rot;
    const bt = boneTransforms(referenceRig, pose);
    const s = jointWorld(referenceRig, bt, "arm.L.upper");
    const e = jointWorld(referenceRig, bt, "arm.L.lower");
    close(Math.atan2(e.y - s.y, e.x - s.x), Math.atan2(target.y - s.y, target.x - s.x), 1e-9);
  });
});

describe("inverse kinematics", () => {
  test("two-bone IK reaches a reachable target with the requested bend", () => {
    const base = restPose();
    base.rot["spine"] = 10;
    base.root.sy = 1.05;
    for (const [end, target] of [
      ["hand.L", { x: 50, y: -200 }],
      ["hand.R", { x: -40, y: -170 }],
      ["foot.L", { x: 40, y: -40 }],
      ["foot.R", { x: -30, y: -20 }],
    ] as const) {
      const { pose, reached } = solveLimbIK(referenceRig, base, end, target);
      expect(reached).toBe(true);
      const p = jointWorld(referenceRig, boneTransforms(referenceRig, pose), end);
      close(p.x, target.x, 1e-6);
      close(p.y, target.y, 1e-6);
      const lower = end.startsWith("hand") ? `arm.${end.slice(-1)}.lower` : `leg.${end.slice(-1)}.lower`;
      // Knees bend forward (positive), elbows backward (negative) with the default bend.
      if (end.startsWith("foot")) expect(pose.rot[lower]).toBeGreaterThan(0);
      else expect(pose.rot[lower]).toBeLessThan(0);
    }
  });
  test("unreachable targets clamp to a straight limb pointing at the target", () => {
    const { pose, reached } = solveLimbIK(referenceRig, restPose(), "hand.L", { x: 400, y: -250 });
    expect(reached).toBe(false);
    close(pose.rot["arm.L.lower"], 0, 0.05);
  });
});

describe("motion sampling", () => {
  test("determinism: same t gives deep-equal output", () => {
    for (const m of Object.values(bipedMotions)) {
      for (const t of [0, 0.123, 0.5, 1.37, 7.9]) {
        expect(sampleMotion(m, t, { speed: 1.3, amplitude: 0.8 })).toEqual(sampleMotion(m, t, { speed: 1.3, amplitude: 0.8 }));
      }
    }
    for (const t of [0, 2.5, 6.1, 9.75, 14.2]) {
      expect(evaluateScene(demoScene, demoRigs, t)).toEqual(evaluateScene(demoScene, demoRigs, t));
    }
  });
  test("looping motions are continuous across the loop point", () => {
    for (const m of Object.values(bipedMotions).filter((m) => m.loop)) {
      const a = sampleMotion(m, 0);
      const b = sampleMotion(m, m.duration - 1e-4);
      const c = sampleMotion(m, m.duration);
      for (const bone of Object.keys(a.rot)) {
        expect(Math.abs(a.rot[bone] - b.rot[bone]), `${m.id} ${bone}`).toBeLessThan(0.1);
        close(a.rot[bone], c.rot[bone], 1e-9);
      }
      expect(Math.abs(a.root.dy - b.root.dy)).toBeLessThan(0.1);
    }
  });
  test("non-looping motions clamp at both ends", () => {
    const j = bipedMotions.jump;
    expect(sampleMotion(j, -1)).toEqual(sampleMotion(j, 0));
    expect(sampleMotion(j, 99)).toEqual(sampleMotion(j, j.duration));
  });
  test("amplitude scales rotation, speed scales time", () => {
    const w = bipedMotions.wave;
    close(sampleRaw(w, 0.4, 0.5).rot["arm.L.upper"], sampleRaw(w, 0.4).rot["arm.L.upper"] * 0.5);
    expect(sampleMotion(w, 0.5, { speed: 2 }).rot["arm.L.upper"]).toBeCloseTo(sampleMotion(w, 1).rot["arm.L.upper"], 9);
  });
  test("blend endpoints and midpoint", () => {
    const a = sampleMotion(bipedMotions.idle, 1);
    const b = sampleMotion(bipedMotions.wave, 1);
    expect(blendPoses(a, b, 0)).toEqual(a);
    expect(blendPoses(a, b, 1)).toEqual(b);
    const m = blendPoses(a, b, 0.5);
    close(m.rot["arm.L.upper"], (a.rot["arm.L.upper"] + b.rot["arm.L.upper"]) / 2);
  });
  test("follow-through: appendage trails its parent, derived from earlier samples", () => {
    // Head nods in talk; the ponytail (hair.1, appendage) gets an extra rotation equal to
    // gain * (headWorld(t - lag) - headWorld(t)).
    const m = bipedMotions.talk;
    const t = 0.7;
    const p = sampleMotion(m, t);
    const w = (s: number) => {
      const r = sampleMotion(m, s).rot;
      return ["hips", "spine", "chest", "neck", "head"].reduce((acc, b) => acc + (r[b] ?? 0), 0);
    };
    close(p.rot["hair.1"], 0.85 * (w(t - 0.09) - w(t)), 1e-9);
    expect(Math.abs(p.rot["hair.1"])).toBeGreaterThan(0);
  });
});

describe("scene", () => {
  test("enter interpolates position and the held prop changes hands at the give midpoint", () => {
    const f0 = evaluateScene(demoScene, demoRigs, 0);
    const start = f0.actors.find((a) => a.id === "mia")!;
    // Entrances start just outside the framed view.
    expect(start.x).toBeLessThan(f0.camera.x - 960 / f0.camera.zoom);
    const arrived = evaluateScene(demoScene, demoRigs, 3.3).actors.find((a) => a.id === "mia")!;
    expect(arrived.x).toBe(960);
    const before = evaluateScene(demoScene, demoRigs, 4.8);
    const after = evaluateScene(demoScene, demoRigs, 5.0);
    expect(before.actors.find((a) => a.id === "mia")!.prop).toBe("coffee");
    expect(after.actors.find((a) => a.id === "theo")!.prop).toBe("coffee");
    expect(after.actors.find((a) => a.id === "mia")!.prop).toBeNull();
  });
  test("layers parallax by camera offset times depth", () => {
    const f = evaluateScene(demoScene, demoRigs, 6);
    const wall = f.layers.find((l) => l.id === "set.wall")!;
    const floor = f.layers.find((l) => l.id === "set.floor")!;
    expect(wall.dx).toBeCloseTo(-(f.camera.x - 960) * 0.85, 9);
    expect(floor.dx).toBeCloseTo(-(f.camera.x - 960), 9);
  });
});

describe("screen test", () => {
  test("passes on a house rig", () => {
    const r = screenTest(demoRigs.founder);
    expect(r.failures).toEqual([]);
    expect(r.pass).toBe(true);
  });
  test("fails on a deliberately broken copy, with reasons", () => {
    const good = demoRigs.founder;
    const broken: Rig = {
      ...good,
      joints: { ...good.joints },
      parts: good.parts.map((p) => (p.id === "hand.R" ? { ...p, svg: '<circle cx="200" cy="-137" r="11"/>' } : p)),
    };
    delete broken.joints["leg.R.lower"];
    const r = screenTest(broken);
    expect(r.pass).toBe(false);
    const failed = new Set(r.results.filter((x) => !x.pass).map((x) => x.check));
    expect(failed.has("joints")).toBe(true);
    expect(failed.has("parts-bound")).toBe(true);
    expect(failed.has("part-pivot")).toBe(true);
    expect(r.failures.some((f) => f.includes("leg.R.lower"))).toBe(true);
  });
  test("catches a motion that over-bends a knee and a broken loop", () => {
    const bad = {
      ...bipedMotions.idle,
      id: "bad",
      tracks: { ...bipedMotions.idle.tracks, "leg.L.lower": [{ t: 0, value: 0 }, { t: 0.5, value: -175 }, { t: 1, value: 5 }] },
    };
    const r = screenTest(demoRigs.founder, { motions: { bad } });
    expect(r.results.find((x) => x.check === "joint-limits")!.pass).toBe(false);
    expect(r.results.find((x) => x.check === "loop")!.pass).toBe(false);
  });
});
