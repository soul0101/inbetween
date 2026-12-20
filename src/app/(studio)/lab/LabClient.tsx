"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { RigStage, SceneStage } from "@/components/StageView";
import { solveLimbIK } from "@/engine/fk";
import { buildProp, buildRig } from "@/engine/kit";
import { SAMPLE_CAST, SAMPLE_FILM, SAMPLE_NAMES, SAMPLE_PROPS, SAMPLE_PROP_NAMES, SAMPLE_SPECS } from "@/engine/kit/samples";
import { sampleMotion } from "@/engine/motion";
import { bipedMotions, MOTION_IDS } from "@/engine/motions/biped";
import { demoRigs, demoScene } from "@/engine/scenes/demo";
import { screenTest } from "@/engine/screentest";
import type { BoneId, Prop, Rig, Scene, Vec2 } from "@/engine/types";

import { REVIEW } from "@/engine/scenes/review";
import { composeScene, filmTimeline } from "@/studio/compose";
import type { CastItem, SceneDoc } from "@/studio/contract";
import { KitSheet, LookScene, PerfScene } from "./KitSheet";
import styles from "./lab.module.css";

export interface LabQuery {
  /** Project scene view: the first character starts holding this prop actor and puts it down on its surface. */
  putOn?: string;
  /** A prop actor of the project scene to try the "break" motion on (1 s to 2.6 s). */
  breakProp?: string;
  /** The picked-piece mark (SceneStage highlight). */
  highlight?: { plane: string; piece?: string };
  cast?: boolean;
  spec?: string;
  motion?: string;
  scene?: string;
  film?: string;
  t?: number;
  bones: boolean;
  speed?: number;
  amplitude?: number;
  sheet?: boolean;
  review?: string;
  from?: number;
  to?: number;
  kit?: boolean;
  perf?: boolean;
  hide?: string[];
  live?: boolean;
  split?: boolean;
  wide?: boolean;
  /** Place time override for a project (morning, day, golden, dusk, night). */
  time?: string;
  look?: 1 | 2;
}

export interface LabProject {
  id: string;
  cast: CastItem[];
  scenes: SceneDoc[];
}

const SHEET_AT = [0.1, 0.4, 0.7, 0.95];

/** Every scene as a row of four frames (10/40/70/95% of its duration). */
function ContactSheet({ title, scenes }: { title: string; scenes: { id: string; scene: Scene; rigs: Record<string, Rig> }[] }) {
  return (
    <div className={styles.sheet}>
      <p className={styles.sheetTitle}>{title}</p>
      {scenes.map(({ id, scene, rigs }) => (
        <div key={id} className={styles.sheetRow}>
          {SHEET_AT.map((f) => {
            const t = Math.round(scene.duration * f * 100) / 100;
            return (
              <figure key={f} className={styles.sheetCell}>
                <SceneStage scene={scene} rigs={rigs} t={t} />
                <figcaption>
                  {id} · {t.toFixed(2)}s
                </figcaption>
              </figure>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** Twelve frames across a window: a film (scene boundaries) or one review scene. */
function Strip({ title, frame }: { title: string; frame: (t: number) => { scene: Scene; rigs: Record<string, Rig>; local: number; label: string } | null }) {
  return title ? (
    <div className={styles.sheet}>
      <p className={styles.sheetTitle}>{title}</p>
      <div className={styles.sheetRow}>
        {Array.from({ length: 12 }, (_, i) => {
          const f = frame(i);
          if (!f) return null;
          return (
            <figure key={i} className={styles.sheetCell}>
              <SceneStage scene={f.scene} rigs={f.rigs} t={f.local} />
              <figcaption>{f.label}</figcaption>
            </figure>
          );
        })}
      </div>
    </div>
  ) : null;
}

function windowAt(from: number, to: number, i: number) {
  return Math.round((from + ((to - from) * i) / 11) * 1000) / 1000;
}

function FilmStrip({ docs, cast, from, to, title }: { docs: SceneDoc[]; cast: CastItem[]; from: number; to: number; title: string }) {
  const tl = filmTimeline(docs);
  const scenes = docs.map((d) => composeScene(d, cast));
  return (
    <Strip
      title={`${title} · ${from}s to ${to}s`}
      frame={(i) => {
        const t = windowAt(from, to, i);
        const at = tl.locate(t);
        if (!at) return null;
        return { ...scenes[at.index], local: at.local, label: `${t.toFixed(2)}s · ${at.id} ${at.local.toFixed(2)}` };
      }}
    />
  );
}

function ReviewStripView({ id, t }: { id: string; t?: number }) {
  const strip = REVIEW.find((r) => r.id === id) ?? REVIEW[0];
  const composed = composeScene(strip.doc, SAMPLE_CAST);
  if (t !== undefined) return <SceneStage scene={composed.scene} rigs={composed.rigs} t={t} />;
  return (
    <Strip
      title={`review ${strip.id} · ${strip.from}s to ${strip.to}s`}
      frame={(i) => {
        const t = windowAt(strip.from, strip.to, i);
        return { ...composed, local: t, label: `${t.toFixed(2)}s` };
      }}
    />
  );
}

function composeProject(project: LabProject, time?: string, putOn?: string, breakProp?: string) {
  return project.scenes.map((doc) => ({ id: doc.id, ...composeScene(breakTry(putOnTry(time ? ({ ...doc, time } as typeof doc) : doc, putOn), breakProp), project.cast) }));
}

/** The "break" prop motion on one prop actor, in place of its own motions. */
function breakTry(doc: LabProject["scenes"][number], prop?: string): LabProject["scenes"][number] {
  if (!prop || !doc.actors.some((a) => a.id === prop)) return doc;
  return {
    ...doc,
    clips: [...doc.clips.filter((c) => !(c.actor === prop && c.verb === "do")), { id: "break-try", actor: prop, verb: "do", t0: 1, t1: 2.6, params: { motion: "break" } }],
  };
}

/** Lab try-out: the first character stands beside a surface prop holding it, and puts it down there. */
function putOnTry(doc: LabProject["scenes"][number], putOn?: string): LabProject["scenes"][number] {
  const prop = putOn ? doc.actors.find((a) => a.id === putOn && a.y !== undefined) : undefined;
  const who = doc.actors.find((a) => a.prop !== undefined || a.facing !== undefined);
  if (!prop || !who) return doc;
  const side = (prop.x ?? 960) < 960 ? 1 : -1;
  return {
    ...doc,
    actors: doc.actors.map((a) => (a === who ? { ...a, x: (prop.x ?? 960) + side * 80, facing: side === 1 ? -1 : 1, prop: prop.id, hand: undefined } : a)),
    clips: [{ id: "put", actor: who.id, verb: "do", t0: 1, t1: 2.9, params: { motion: "putdown" } }],
    camera: [],
  };
}

function ProjectView({ project, query }: { project: LabProject; query: LabQuery }) {
  if (query.from !== undefined && query.to !== undefined)
    return <FilmStrip docs={project.scenes.map((d) => breakTry(d, query.breakProp))} cast={project.cast} from={query.from} to={query.to} title={`project ${project.id}`} />;
  const scenes = composeProject(project, query.time, query.putOn, query.breakProp);
  if (query.scene) {
    const one = scenes.find((s) => s.id === query.scene) ?? scenes[0];
    if (!one) return null;
    return (
      <div className={styles.stillFull}>
        <SceneStage scene={one.scene} rigs={one.rigs} t={query.t ?? 0} bones={query.bones} hiddenPlanes={query.hide} split={query.split} live={query.live} shot={query.wide ? "wide" : undefined} highlight={query.highlight} />
      </div>
    );
  }
  return <ContactSheet title={`project ${project.id}`} scenes={scenes} />;
}

const EFFECTORS: BoneId[] = ["hand.L", "hand.R", "foot.L", "foot.R"];
const SPEC_IDS = Object.keys(SAMPLE_SPECS);
const RIGS: Record<string, Rig> = Object.fromEntries(SPEC_IDS.map((id) => [id, buildRig(id, SAMPLE_NAMES[id], SAMPLE_SPECS[id])]));
const PROPS: Record<string, Prop> = Object.fromEntries(Object.keys(SAMPLE_PROPS).map((id) => [id, buildProp(id, SAMPLE_PROP_NAMES[id], SAMPLE_PROPS[id])]));
const FILM = SAMPLE_FILM.map((doc) => composeScene(doc, SAMPLE_CAST));
const FILM_TL = filmTimeline(SAMPLE_FILM);

/** Prop shown with a motion in the rig view. */
function propForMotion(id: string): Prop | null {
  if (id === "hold" || id === "give") return PROPS.coffee;
  return null;
}

/** Wall-clock playback: t is derived from elapsed real time, never accumulated per frame. */
function usePlayback(duration: number, loop: boolean) {
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const origin = useRef<{ wall: number; t: number } | null>(null);
  useEffect(() => {
    if (!playing) return;
    origin.current = { wall: performance.now(), t };
    let raf = 0;
    const tick = () => {
      const o = origin.current!;
      let next = o.t + (performance.now() - o.wall) / 1000;
      if (loop) next = next % duration;
      else if (next >= duration) {
        next = duration;
        setPlaying(false);
      }
      setT(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart only on play/pause or clip change
  }, [playing, duration, loop]);
  return { playing, setPlaying, t, setT };
}

function FilmFrame({ t, bones }: { t: number; bones: boolean }) {
  const at = FILM_TL.locate(t);
  if (!at) return null;
  const { scene, rigs } = FILM[at.index];
  return <SceneStage scene={scene} rigs={rigs} t={at.local} bones={bones} />;
}

function Still({ query }: { query: LabQuery }) {
  const t = query.t ?? 0;
  if (query.film) {
    return (
      <div className={styles.stillFull}>
        <FilmFrame t={t} bones={query.bones} />
      </div>
    );
  }
  if (query.scene) {
    return (
      <div className={styles.stillFull}>
        <SceneStage scene={demoScene} rigs={demoRigs} t={t} bones={query.bones} />
      </div>
    );
  }
  const rig = RIGS[query.spec ?? "founder"] ?? RIGS.founder;
  const motion = bipedMotions[query.motion ?? "idle"] ?? bipedMotions.idle;
  const pose = sampleMotion(motion, t, { speed: query.speed, amplitude: query.amplitude });
  return (
    <div className={styles.stillRig}>
      <RigStage rig={rig} pose={pose} bones={query.bones} prop={propForMotion(motion.id)} />
      <p className={styles.caption}>
        spec={rig.id} motion={motion.id} t={t.toFixed(3)}s
      </p>
    </div>
  );
}

function CastGrid({ bones }: { bones: boolean }) {
  const pose = sampleMotion(bipedMotions.idle, 0);
  return (
    <div className={styles.grid}>
      {SPEC_IDS.map((id) => (
        <div key={id} className={styles.tile}>
          <div className={styles.tileArt}>
            <RigStage rig={RIGS[id]} pose={pose} bones={bones} viewBox="-90 -240 180 252" />
          </div>
          <div className={styles.tileCap}>
            {SAMPLE_NAMES[id]} · {SAMPLE_SPECS[id].top.style}, {SAMPLE_SPECS[id].hair.style} · {screenTest(RIGS[id], { samples: 8 }).pass ? "screen test pass" : "FAIL"}
          </div>
        </div>
      ))}
      {Object.keys(PROPS).map((id) => (
        <div key={id} className={styles.tile}>
          <div className={styles.tileArt} style={{ height: 160 }}>
            <svg viewBox="-130 -80 260 110" style={{ width: "100%", height: "100%" }}>
              <rect x={-130} y={-80} width={260} height={110} fill="#EFE9DC" />
              <rect x={-130} y={0} width={260} height={30} fill="#E3DAC8" />
              <g transform={PROPS[id].grip ? `translate(0 ${-(PROPS[id].bounds.y + PROPS[id].bounds.h)})` : undefined} dangerouslySetInnerHTML={{ __html: PROPS[id].svg }} />
            </svg>
          </div>
          <div className={styles.tileCap}>{SAMPLE_PROP_NAMES[id]} (prop)</div>
        </div>
      ))}
    </div>
  );
}

function RigLab({ initialMotion, initialSpec, initialBones }: { initialMotion: string; initialSpec: string; initialBones: boolean }) {
  const [specId, setSpecId] = useState(initialSpec);
  const [motionId, setMotionId] = useState(initialMotion);
  const [bones, setBones] = useState(initialBones);
  const [speed, setSpeed] = useState(1);
  const [amplitude, setAmplitude] = useState(1);
  const [ik, setIk] = useState<Record<BoneId, Vec2>>({});
  const [dragging, setDragging] = useState<BoneId | null>(null);
  const figureRef = useRef<SVGGElement>(null);
  const rig = RIGS[specId] ?? RIGS.founder;
  const motion = bipedMotions[motionId] ?? bipedMotions.idle;
  const { playing, setPlaying, t, setT } = usePlayback(motion.duration / speed, motion.loop);

  let pose = sampleMotion(motion, t, { speed, amplitude });
  for (const [end, target] of Object.entries(ik)) pose = solveLimbIK(rig, pose, end, target).pose;

  const toLocal = useCallback((clientX: number, clientY: number): Vec2 | null => {
    const g = figureRef.current;
    const ctm = g?.getScreenCTM();
    if (!g || !ctm) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  }, []);

  const onHandleDown = (bone: BoneId, e: ReactPointerEvent<SVGCircleElement>) => {
    e.preventDefault();
    setPlaying(false);
    setDragging(bone);
  };
  useEffect(() => {
    if (!dragging) return;
    const move = (e: PointerEvent) => {
      const p = toLocal(e.clientX, e.clientY);
      if (p) setIk((cur) => ({ ...cur, [dragging]: p }));
    };
    const up = () => setDragging(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [dragging, toLocal]);

  const report = useMemo(() => screenTest(rig), [rig]);
  const duration = motion.duration / speed;

  return (
    <section className={styles.row}>
      <div className={styles.stage}>
        <RigStage rig={rig} pose={pose} bones={bones} prop={propForMotion(motion.id)} handles={EFFECTORS} onHandleDown={onHandleDown} figureRef={figureRef} />
      </div>
      <div className={styles.panel}>
        <label>
          Character{" "}
          <select value={specId} onChange={(e) => setSpecId(e.target.value)}>
            {SPEC_IDS.map((id) => (
              <option key={id} value={id}>
                {SAMPLE_NAMES[id]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Motion{" "}
          <select
            value={motionId}
            onChange={(e) => {
              setMotionId(e.target.value);
              setT(0);
            }}
          >
            {MOTION_IDS.map((id) => (
              <option key={id} value={id}>
                {id} {bipedMotions[id].loop ? "(loop)" : ""}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.controls}>
          <button onClick={() => setPlaying(!playing)}>{playing ? "Pause" : "Play"}</button>
          <button onClick={() => setT(0)}>Rewind</button>
          <button onClick={() => setIk({})} disabled={Object.keys(ik).length === 0}>
            Clear IK
          </button>
        </div>
        <label>
          t = {t.toFixed(3)}s / {duration.toFixed(2)}s
          <input
            type="range"
            min={0}
            max={duration}
            step={0.001}
            value={Math.min(t, duration)}
            onChange={(e) => {
              setPlaying(false);
              setT(Number(e.target.value));
            }}
          />
        </label>
        <label>
          speed {speed.toFixed(2)}
          <input type="range" min={0.25} max={2} step={0.05} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
        </label>
        <label>
          amplitude {amplitude.toFixed(2)}
          <input type="range" min={0} max={1.5} step={0.05} value={amplitude} onChange={(e) => setAmplitude(Number(e.target.value))} />
        </label>
        <label>
          <input type="checkbox" checked={bones} onChange={(e) => setBones(e.target.checked)} /> Skeleton overlay
        </label>
        <p className={styles.hint}>Drag the rings (hands, feet) to pose with two-bone IK.</p>
        <h3>
          Screen test: {report.pass ? "PASS" : "FAIL"} ({report.results.length} checks, {report.samplesPerMotion} samples per motion)
        </h3>
        <div className={styles.report}>
          <table>
            <tbody>
              {report.results
                .filter((r) => !r.pass)
                .concat(report.results.filter((r) => r.pass).slice(0, 12))
                .map((r, i) => (
                  <tr key={i} className={r.pass ? styles.pass : styles.fail}>
                    <td>{r.pass ? "pass" : "FAIL"}</td>
                    <td>{r.check}</td>
                    <td>{r.motion ?? r.subject ?? ""}</td>
                    <td>{r.reason}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function FilmLab() {
  const { playing, setPlaying, t, setT } = usePlayback(FILM_TL.total, false);
  const [bones, setBones] = useState(false);
  return (
    <section className={styles.row}>
      <div className={styles.sceneStage}>
        <FilmFrame t={t} bones={bones} />
      </div>
      <div className={styles.panel}>
        <h2>Sample film</h2>
        <div className={styles.controls}>
          <button
            onClick={() => {
              if (!playing && t >= FILM_TL.total) setT(0);
              setPlaying(!playing);
            }}
          >
            {playing ? "Pause" : "Play"}
          </button>
          <button onClick={() => setT(0)}>Rewind</button>
        </div>
        <label>
          t = {t.toFixed(2)}s / {FILM_TL.total}s
          <input
            type="range"
            min={0}
            max={FILM_TL.total}
            step={0.01}
            value={t}
            onChange={(e) => {
              setPlaying(false);
              setT(Number(e.target.value));
            }}
          />
        </label>
        <label>
          <input type="checkbox" checked={bones} onChange={(e) => setBones(e.target.checked)} /> Skeleton overlay
        </label>
      </div>
    </section>
  );
}

export default function LabClient({ query, project = null }: { query: LabQuery; project?: LabProject | null }) {
  if (project) return <ProjectView project={project} query={query} />;
  if (query.review) return <ReviewStripView id={query.review} t={query.t} />;
  if (query.kit) return <KitSheet />;
  if (query.perf) return <PerfScene hide={query.hide} live={query.live} />;
  if (query.look) return <LookScene n={query.look} t={query.t ?? 2.4} bones={query.bones} live={query.live} split={query.split} shot={query.wide ? "wide" : "auto"} />;
  if (query.film && query.from !== undefined && query.to !== undefined) return <FilmStrip docs={SAMPLE_FILM} cast={SAMPLE_CAST} from={query.from} to={query.to} title="sample film" />;
  if (query.film && query.sheet) return <ContactSheet title="sample film" scenes={SAMPLE_FILM.map((d, i) => ({ id: d.id, ...FILM[i] }))} />;
  if (query.cast) return <CastGrid bones={query.bones} />;
  if (query.t !== undefined) return <Still query={query} />;
  return (
    <main className={styles.main}>
      <h1>Engine lab</h1>
      <p className={styles.hint}>
        Developer preview. Stills: <code>?cast=1</code>, <code>?spec=founder&amp;motion=wave&amp;t=0.6&amp;bones=1</code>, <code>?film=sample&amp;t=4</code>
      </p>
      <RigLab
        initialMotion={query.motion && bipedMotions[query.motion] ? query.motion : "walk"}
        initialSpec={query.spec && RIGS[query.spec] ? query.spec : "founder"}
        initialBones={query.bones}
      />
      <FilmLab />
    </main>
  );
}
