import { describe, expect, test } from "vitest";
import { boneTransforms, partTransforms, jointWorld } from "./fk";
import { buildRig } from "./kit/character";
import { SAMPLE_SPECS } from "./kit/samples";
import { restPose } from "./motion";
import { YAW, YAW_L, YAW_R, setYaw, yawOffsets } from "./turn";
import { faceAt } from "./acting";
import type { ActorFrame, Pose } from "./types";

const rig = buildRig("founder", "Founder", SAMPLE_SPECS.founder);
const posed = (yaw: number): Pose => {
  const p = restPose();
  return { ...p, channels: setYaw(p.channels, yaw) };
};
const zOrder = (yaw: number) => partTransforms(rig, boneTransforms(rig, posed(yaw))).map((p) => p.part.id);

describe("three-quarter turns", () => {
  test("setYaw clamps and switches the turned drawings past half a turn", () => {
    expect(setYaw({}, 2).yaw).toBe(YAW.max);
    expect(setYaw({}, 0.7)[YAW_R]).toBe(1);
    expect(setYaw({}, 0.3)[YAW_R]).toBe(0);
    expect(setYaw({}, -0.7)[YAW_L]).toBe(1);
  });

  test("front-on poses are unchanged", () => {
    expect(yawOffsets(rig, 0)).toBeNull();
    expect(boneTransforms(rig, posed(0))).toEqual(boneTransforms(rig, restPose()));
  });

  test("shoulders draw in, the far one more, and the head leads toward the turn", () => {
    const rest = boneTransforms(rig, restPose());
    const turned = boneTransforms(rig, posed(1));
    const x = (bt: typeof rest, b: string) => jointWorld(rig, bt, b).x;
    const farIn = x(rest, "arm.R.upper") - x(turned, "arm.R.upper");
    const nearIn = x(turned, "arm.L.upper") - x(rest, "arm.L.upper");
    expect(farIn).toBeGreaterThan(nearIn);
    expect(nearIn).toBeGreaterThan(0);
    expect(x(turned, "head")).toBeGreaterThan(x(rest, "head"));
  });

  test("past half a turn the far arm goes behind the torso and the far leg behind the near one", () => {
    const front = zOrder(0);
    const right = zOrder(0.8);
    expect(front.indexOf("upperarm.R")).toBeGreaterThan(front.indexOf("torso"));
    expect(right.indexOf("upperarm.R")).toBeLessThan(right.indexOf("torso"));
    expect(right.indexOf("upperarm.L")).toBeGreaterThan(right.indexOf("torso"));
    expect(right.indexOf("thigh.R")).toBeLessThan(right.indexOf("thigh.L"));
    // Turned left, the mirror: the left arm is the far one.
    const left = zOrder(-0.8);
    expect(left.indexOf("upperarm.L")).toBeLessThan(left.indexOf("torso"));
  });

  test("the torso has turned drawings toward each side", () => {
    const torso = rig.parts.find((p) => p.id === "torso")!;
    expect(torso.variants?.map((v) => v.channel).sort()).toEqual([YAW_L, YAW_R].sort());
  });

  test("the face turns with the body but stays readable (never a profile)", () => {
    const a = { id: "a", pose: posed(1) } as unknown as ActorFrame;
    const face = faceAt(a, [], 1, () => null);
    expect(face.turn).toBeGreaterThan(0.5);
    expect(face.turn).toBeLessThan(1);
  });
});
