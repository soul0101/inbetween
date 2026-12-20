"use client";

/**
 * Lab sheets for kit v2 (film look v5):
 *   /lab?kit=1          every hair style, top, bottom, face option, emotion and hand shape
 *   /lab?look=1&t=2.4   a style-frame scene (interior morning) built from a place and the sample cast
 *   /lab?look=2&t=2.4   the same cast outdoors at golden hour
 *   /lab?perf=1[&live=1][&hide=light,…]  frame cost: seven characters in a full place (window.__perf())
 */
import { useEffect, useRef, useState } from "react";
import { RigStage, SceneStage } from "@/components/StageView";
import { evaluateScene } from "@/engine/scene";
import { EMOTION_IDS, EMOTIONS } from "@/engine/acting";
import { buildRig, handChannel } from "@/engine/kit";
import { SAMPLE_CAST, SAMPLE_SPECS } from "@/engine/kit/samples";
import { FACE_DEFAULT } from "@/engine/look/face";
import { sampleMotion } from "@/engine/motion";
import { bipedMotions } from "@/engine/motions/biped";
import { SAMPLE_PLACES } from "@/engine/sets";
import type { CharacterSpec, HairStyle, TopStyle } from "@/engine/spec";
import type { Pose } from "@/engine/types";
import { composeScene } from "@/studio/compose";
import type { CastItem, SceneDoc } from "@/studio/contract";
import styles from "./lab.module.css";

const BASE: CharacterSpec = {
  build: { height: 1, width: 1, head: 1, limb: 1 },
  skin: "#EDB98F",
  hair: { style: "short", color: "#3B2418" },
  face: { brows: true, glasses: "none", beard: "none" },
  eye: "#4A3024",
  top: { style: "tee", color: "#3F7CAC", sleeve: "long", trim: "#F4E8D0" },
  bottom: { style: "trousers", color: "#33405E" },
  shoes: "#3A2A2E",
  extras: [],
};
const HAIRS: HairStyle[] = ["short", "side-part", "curly", "afro", "bob", "long", "bun", "ponytail", "cap", "beanie", "bald"];
const TOPS: TopStyle[] = ["tee", "shirt", "sweater", "hoodie", "jacket", "coat", "dress", "apron"];
const SKINS = ["#EDB98F", "#B9774F", "#F0C29E", "#8E5A3C", "#D99A6C", "#E3AE86"];
const COLOURS = ["#3F7CAC", "#E6A93A", "#6D4C86", "#4E8F68", "#E2725B", "#2F4C6E", "#C8553A", "#F3E7CF"];

const rest = (channels: Record<string, number> = {}, rot: Record<string, number> = {}): Pose => {
  const p = sampleMotion(bipedMotions.idle, 0);
  return { ...p, rot: { ...p.rot, ...rot }, channels: { ...p.channels, ...FACE_DEFAULT, ...channels, blink: 0 } };
};

function Cell({ spec, pose, cap, view = "-60 -240 120 250", light = -1 }: { spec: CharacterSpec; pose: Pose; cap: string; view?: string; light?: 1 | -1 }) {
  const rig = buildRig(cap.replace(/\W/g, ""), cap, spec, { light, rim: light === 1 ? "#FFD08A" : undefined });
  return (
    <figure className={styles.sheetCell} style={{ width: 150 }}>
      <div style={{ height: 210 }}>
        <RigStage rig={rig} pose={pose} viewBox={view} wall="#F4ECDD" floor="#E6D9C2" />
      </div>
      <figcaption>{cap}</figcaption>
    </figure>
  );
}

function Row({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <p className={styles.sheetTitle}>{title}</p>
      <div className={styles.sheetRow} style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {children}
      </div>
    </>
  );
}

export function KitSheet() {
  const p = rest();
  return (
    <div className={styles.sheet}>
      <Row title="hair">
        {HAIRS.map((h, i) => (
          <Cell key={h} cap={h} pose={p} spec={{ ...BASE, skin: SKINS[i % SKINS.length], hair: { style: h, color: ["#3B2418", "#B3ACA4", "#2E1D18", "#A8552E", "#C8553A", "#231616"][i % 6] } }} view="-60 -250 120 140" />
        ))}
      </Row>
      <Row title="tops (long sleeves, then short)">
        {TOPS.map((tp, i) => (
          <Cell key={tp} cap={tp} pose={p} spec={{ ...BASE, top: { style: tp, color: COLOURS[i], sleeve: "long", trim: "#F4E8D0" } }} />
        ))}
        {TOPS.map((tp, i) => (
          <Cell key={`${tp}-s`} cap={`${tp} short`} pose={p} spec={{ ...BASE, top: { style: tp, color: COLOURS[i], sleeve: "short", trim: "#FFF3D6" } }} />
        ))}
      </Row>
      <Row title="bottoms and face options">
        {(["trousers", "shorts", "skirt"] as const).map((b) => (
          <Cell key={b} cap={b} pose={p} spec={{ ...BASE, bottom: { style: b, color: "#F0C75E" } }} />
        ))}
        <Cell cap="glasses round" pose={p} spec={{ ...BASE, face: { ...BASE.face, glasses: "round" } }} view="-60 -250 120 140" />
        <Cell cap="glasses square" pose={p} spec={{ ...BASE, face: { ...BASE.face, glasses: "square" } }} view="-60 -250 120 140" />
        <Cell cap="stubble" pose={p} spec={{ ...BASE, face: { ...BASE.face, beard: "stubble" } }} view="-60 -250 120 140" />
        <Cell cap="full beard" pose={p} spec={{ ...BASE, hair: { style: "beanie", color: "#B5473C" }, face: { ...BASE.face, beard: "full" } }} view="-60 -250 120 140" />
        <Cell cap="moustache" pose={p} spec={{ ...BASE, face: { ...BASE.face, moustache: true } }} view="-60 -250 120 140" />
        <Cell cap="green eyes" pose={p} spec={{ ...BASE, eye: "#3F6B4A" }} view="-60 -250 120 140" />
        <Cell cap="lit from right" pose={p} spec={BASE} light={1} />
      </Row>
      <Row title="emotions">
        {EMOTION_IDS.map((e) => (
          <Cell key={e} cap={e} pose={rest(EMOTIONS[e])} spec={{ ...BASE, hair: { style: "bob", color: "#C8553A" } }} view="-60 -250 120 140" />
        ))}
        <Cell cap="turn left" pose={rest({ turn: -0.55, eyeX: -0.5 })} spec={BASE} view="-60 -250 120 140" />
        <Cell cap="turn right" pose={rest({ turn: 0.55, eyeX: 0.5 })} spec={BASE} view="-60 -250 120 140" />
        <Cell cap="blink" pose={rest({ lids: 1 })} spec={BASE} view="-60 -250 120 140" />
        <Cell cap="talk" pose={rest({ open: 0.45 })} spec={BASE} view="-60 -250 120 140" />
      </Row>
      <Row title="hands (right hand raised)">
        {(["relaxed", "open", "point", "fist"] as const).map((h) => (
          <Cell
            key={h}
            cap={h}
            pose={rest(h === "relaxed" ? {} : { [handChannel("R", h)]: 1, [handChannel("L", h)]: 1 }, { "arm.R.upper": -70, "arm.R.lower": -30 })}
            spec={{ ...BASE, top: { ...BASE.top, sleeve: "short" } }}
          />
        ))}
      </Row>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Style-frame scenes                                                  */
/* ------------------------------------------------------------------ */

const LOOK_CAST: CastItem[] = [
  ...SAMPLE_CAST,
  {
    id: "watcher",
    name: "Watcher",
    kind: "character",
    features: [],
    color: null,
    status: "ready",
    spec: { ...SAMPLE_SPECS.founder, skin: "#F0C29E", hair: { style: "side-part", color: "#A8552E" }, top: { style: "sweater", color: "#2F4C6E", sleeve: "long" }, eye: "#3F6B4A", extras: [] },
  },
  { id: "home", name: "Home", kind: "place", features: [], color: null, status: "ready", spec: SAMPLE_PLACES.home ?? SAMPLE_PLACES.studio },
  { id: "park", name: "Park", kind: "place", features: [], color: null, status: "ready", spec: SAMPLE_PLACES.park ?? SAMPLE_PLACES.studio },
];

const lookDoc = (n: 1 | 2): SceneDoc => ({
  id: `look${n}`,
  line: "",
  mentions: [],
  status: "ready",
  set: { wall: "#EFE9DC", floor: "#E3DAC8", shape: "none", shapeColor: "#E6DCCB", shapeX: 960 },
  place: n === 1 ? "home" : "park",
  duration: 8,
  caption: { text: n === 1 ? "The master draws" : "They ship it", position: "bottom" },
  actors:
    n === 1
      ? [
          { id: "m", rig: "master", x: 780, facing: 1 },
          { id: "n", rig: "nexus", x: 1180, facing: -1 },
          { id: "w", rig: "watcher", x: 260, facing: 1, row: "fore" },
        ]
      : [
          { id: "e", rig: "editor", x: 660, facing: 1 },
          { id: "p", rig: "producer", x: 960, facing: 1 },
          { id: "f", rig: "founder", x: 1300, facing: -1 },
        ],
  clips:
    n === 1
      ? [
          { id: "c1", actor: "m", verb: "do", t0: 1.4, t1: 3.4, params: { motion: "talk" } },
          { id: "c2", actor: "n", verb: "emote", t0: 5.0, t1: 5.8, params: { emotion: "shocked" } },
        ]
      : [
          { id: "c1", actor: "e", verb: "do", t0: 1, t1: 3, params: { motion: "cheer" } },
          { id: "c2", actor: "p", verb: "do", t0: 0.8, t1: 4, params: { motion: "think" } },
          { id: "c3", actor: "f", verb: "emote", t0: 1.4, t1: 2.2, params: { emotion: "surprise" } },
          { id: "c4", actor: "f", verb: "do", t0: 3, t1: 5, params: { motion: "point" } },
        ],
  camera: [],
});

export function LookScene({ n, t, bones, live, split, shot }: { n: 1 | 2; t: number; bones: boolean; live?: boolean; split?: boolean; shot?: "auto" | "wide" }) {
  const { scene, rigs } = composeScene(lookDoc(n), LOOK_CAST);
  return <SceneStage scene={scene} rigs={rigs} t={t} bones={bones} live={live} split={split} shot={shot} />;
}

/* ------------------------------------------------------------------ */
/* Frame cost: seven characters in a full place, played live           */
/* ------------------------------------------------------------------ */

const PERF_DOC: SceneDoc = {
  id: "perf",
  line: "",
  mentions: [],
  status: "ready",
  set: { wall: "#EFE9DC", floor: "#E3DAC8", shape: "none", shapeColor: "#E6DCCB", shapeX: 960 },
  place: "home",
  duration: 8,
  caption: { text: "Seven of them talk at once, and nobody drops a frame", position: "bottom" },
  actors: [
    { id: "a1", rig: "founder", x: 260, facing: 1 },
    { id: "a2", rig: "master", x: 480, facing: 1 },
    { id: "a3", rig: "hand", x: 700, facing: 1 },
    { id: "a4", rig: "nexus", x: 920, facing: -1 },
    { id: "a5", rig: "editor", x: 1140, facing: -1 },
    { id: "a6", rig: "producer", x: 1360, facing: -1 },
    { id: "a7", rig: "watcher", x: 1600, facing: -1 },
  ],
  clips: [
    { id: "p1", actor: "a1", verb: "do", t0: 0, t1: 8, params: { motion: "talk" } },
    { id: "p2", actor: "a2", verb: "do", t0: 1, t1: 3, params: { motion: "wave" } },
    { id: "p3", actor: "a3", verb: "do", t0: 0.5, t1: 4, params: { motion: "write" } },
    { id: "p4", actor: "a4", verb: "do", t0: 2, t1: 4, params: { motion: "cheer" } },
    { id: "p5", actor: "a5", verb: "emote", t0: 1, t1: 2, params: { emotion: "shocked" } },
    { id: "p6", actor: "a6", verb: "do", t0: 3, t1: 6, params: { motion: "think" } },
    { id: "p7", actor: "a7", verb: "move", t0: 1, t1: 4, params: { x: 1750 } },
  ],
  camera: [],
};

export function PerfScene({ hide = [], live = false }: { hide?: string[]; live?: boolean }) {
  const { scene, rigs } = composeScene(PERF_DOC, LOOK_CAST);
  const [t, setT] = useState(0);
  const stats = useRef<{ start: number; frames: number[]; evals: number[] }>({ start: 0, frames: [], evals: [] });
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    stats.current.start = last;
    const tick = (now: number) => {
      stats.current.frames.push(now - last);
      last = now;
      const e0 = performance.now();
      evaluateScene(scene, rigs, ((now - stats.current.start) / 1000) % 8);
      stats.current.evals.push(performance.now() - e0);
      setT(((now - stats.current.start) / 1000) % 8);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    (window as unknown as { __perf: () => unknown }).__perf = () => {
      const f = stats.current.frames.slice(10).sort((a, b) => a - b);
      const e = stats.current.evals.slice(10).sort((a, b) => a - b);
      const q = (a: number[], p: number) => Math.round(a[Math.min(a.length - 1, Math.floor(a.length * p))] * 10) / 10;
      return { frames: f.length, fps: Math.round((1000 * f.length) / f.reduce((x, y) => x + y, 0)), frameMs: { p50: q(f, 0.5), p95: q(f, 0.95) }, evaluateMs: { p50: q(e, 0.5), p95: q(e, 0.95) } };
    };
    return () => cancelAnimationFrame(raf);
  }, [scene, rigs]);
  return <SceneStage scene={scene} rigs={rigs} t={t} hiddenPlanes={hide} live={live} />;
}
