import { buildProp, buildRig, buildSet, GROUND_Y } from "../kit";
import { SAMPLE_PROPS, SAMPLE_SPECS } from "../kit/samples";
import type { Rig, Scene } from "../types";

/** Small hard-coded scene used by the lab page and tests: a cup changes hands. */
export const demoRigs: Record<string, Rig> = {
  founder: buildRig("founder", "Founder", SAMPLE_SPECS.founder),
  nexus: buildRig("nexus", "Nexus", { ...SAMPLE_SPECS.nexus, extras: [] }),
};

export const demoScene: Scene = {
  id: "demo",
  duration: 12,
  groundY: GROUND_Y,
  layers: buildSet({ wall: "#EFE9DC", floor: "#E3DAC8", shape: "disc", shapeColor: "#EADCC6", shapeX: 1040 }),
  camera: [
    { t: 0, x: 960, y: 540, zoom: 1 },
    { t: 4.8, x: 1040, y: 580, zoom: 1.12, ease: "inOutCubic" },
    { t: 9.2, x: 1040, y: 580, zoom: 1.12, ease: "inOutCubic" },
    { t: 11.5, x: 960, y: 540, zoom: 1 },
  ],
  actors: [
    { id: "mia", rig: "founder", prop: "coffee" },
    { id: "theo", rig: "nexus", x: 1250, facing: -1 },
  ],
  clips: [
    { id: "c1", actor: "mia", verb: "enter", t0: 0, t1: 3.2, params: { from: "left", x: 960 } },
    { id: "c2", actor: "theo", verb: "do", t0: 1.8, t1: 4.0, params: { motion: "wave" } },
    { id: "c3", actor: "mia", verb: "give", t0: 4.2, t1: 5.6, params: { to: "theo" } },
    { id: "c4", actor: "theo", verb: "emote", t0: 5.7, t1: 7.0, params: { emotion: "surprise" } },
    { id: "c5", actor: "theo", verb: "do", t0: 7.2, t1: 8.8, params: { motion: "jump" } },
    { id: "c6", actor: "mia", verb: "do", t0: 7.2, t1: 9.0, params: { motion: "talk" } },
    { id: "c8", actor: "mia", verb: "face", t0: 9.2, t1: 9.8, params: { dir: "left" } },
    { id: "c9", actor: "mia", verb: "exit", t0: 9.9, t1: 12, params: { to: "left" } },
  ],
  props: { coffee: buildProp("coffee", "Coffee", SAMPLE_PROPS.coffee) },
};
