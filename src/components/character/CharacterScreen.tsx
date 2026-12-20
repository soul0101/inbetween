"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { CastArt, PartialArt, memberRigs, useClock, useRig } from "@/components/art/Art";
import { RigFigure } from "@/components/StageView";
import { LayersList } from "@/components/layers/LayersList";
import { focusOf } from "@/components/layers/layers";
import { ScenePicture } from "@/components/scenes/SceneArt";
import { DescInput } from "@/components/script/ScriptScreen";
import { useShell } from "@/components/shell/uiStore";
import { GhostButton, IconButton, InlineInput, colorClass, cx, ui } from "@/components/ui";
import { IconPlus, IconX, Ring } from "@/components/ui/icons";
import { EMOTIONS, EMOTION_IDS } from "@/engine/acting";
import { MOTION_CATALOG } from "@/engine/catalog";
import { aimParentAt, apply, boneTransforms, parentOf, solveLimbIK } from "@/engine/fk";
import { restPose, sampleMotion } from "@/engine/motion";
import { getMotion, hasMotion } from "@/engine/motions";
import type { Emotion } from "@/engine/spec";
import type { BoneId, Pose, Rig, Vec2 } from "@/engine/types";
import type { CastItem, PlaceItem } from "@/studio/contract";
import { beforeProject, useStudio } from "@/studio/store";
import { useStudioKeys } from "@/components/useStudioKeys";
import { stillTime, urlParam } from "@/studio/url";
import { Skeleton, revealLength, skeletonOf, type Seg } from "./Skeleton";
import ChipRow from "./ChipRow";
import { motionTitle } from "./motionTitle";
import PropCanvas from "./PropCanvas";
import PlaceView, { usePlaceScene } from "./PlaceView";
import s from "./character.module.css";

const HOLD = 0.6;
/** Characters whose reveal and screen test already ran this session. */
const SEEN_KEY = "inbetween.screenTested";
const seenIds = (): string[] => {
  try {
    return JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
};

/** The screen test after the reveal: a wave, a few steps in place, back to idle (ms). */
const TEST: { motion: string; ms: number }[] = [
  { motion: "wave", ms: 1300 },
  { motion: "walk", ms: 1250 },
  { motion: "idle", ms: 550 },
];
const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Edit = { kind: "ik"; end: BoneId; target: Vec2 } | { kind: "aim"; joint: BoneId; target: Vec2 };

function applyEdits(rig: Rig, base: Pose, edits: Edit[]): Pose {
  let pose = base;
  for (const e of edits) {
    try {
      if (e.kind === "ik") pose = solveLimbIK(rig, pose, e.end, e.target).pose;
      else {
        const r = aimParentAt(rig, pose, e.joint, e.target);
        pose = { ...pose, rot: { ...pose.rot, [r.bone]: r.rot } };
      }
    } catch {
      /* a joint this rig cannot move */
    }
  }
  return pose;
}

const isEnd = (rig: Rig, b: BoneId) => /^(hand|foot)\./.test(b) && !!parentOf(rig, b) && !!parentOf(rig, parentOf(rig, b)!);

/** Angle at the middle joint of the chain the grabbed joint drives, in degrees. */
function jointAngle(rig: Rig, pose: Pose, bone: BoneId): number | null {
  const bt = boneTransforms(rig, pose);
  const mid = parentOf(rig, bone);
  const top = mid ? parentOf(rig, mid) : null;
  if (!mid || !top || !bt[mid] || !bt[top] || !bt[bone]) return null;
  const a = apply(bt[top], rig.joints[top]);
  const m = apply(bt[mid], rig.joints[mid]);
  const e = apply(bt[bone], rig.joints[bone]);
  const v1 = Math.atan2(a.y - m.y, a.x - m.x);
  const v2 = Math.atan2(e.y - m.y, e.x - m.x);
  let d = Math.abs(((v1 - v2) * 180) / Math.PI);
  if (d > 180) d = 360 - d;
  return d;
}

function RigCanvas({ item, rig }: { item: CastItem; rig: Rig }) {
  const motions = useMemo(
    () => MOTION_CATALOG.filter((m) => m.for === "character" && hasMotion(rig.template, m.id)),
    [rig.template],
  );
  const [motionId, setMotionId] = useState(() => motions.find((m) => m.id === "idle")?.id ?? motions[0]?.id ?? "");
  const [still] = useState(stillTime);
  const [feel, setFeel] = useState<Emotion>("neutral");
  const [mode, setMode] = useState<"art" | "skeleton">(() => (urlParam("view") === "skeleton" ? "skeleton" : "art"));
  const [t, setT] = useState(still ?? 0);
  const [edits, setEdits] = useState<Edit[]>([]);
  const [grab, setGrab] = useState<BoneId | null>(null);
  const [focusJoint, setFocusJoint] = useState<BoneId | null>(() => urlParam("joint"));
  const [ghost, setGhost] = useState<Seg[] | null>(null);
  const [frozenReveal] = useState(() => (urlParam("reveal") ? Number(urlParam("reveal")) : undefined));
  const [reveal, setReveal] = useState<number | undefined>(frozenReveal);
  const [frozenTest] = useState(() => (urlParam("test") ? Number(urlParam("test")) : undefined));
  const [test, setTest] = useState<number | undefined>(frozenTest);
  const testSteps = useMemo(() => TEST.filter((x) => hasMotion(rig.template, x.motion)), [rig.template]);
  const testAt = (ms: number) => {
    let at = ms;
    for (const step of testSteps) {
      if (at < step.ms) return { motion: step.motion, t: at / 1000 };
      at -= step.ms;
    }
    return null;
  };
  const busy = reveal !== undefined || test !== undefined;
  const skipAll = () => {
    setReveal(undefined);
    setTest(undefined);
  };
  const figRef = useRef<SVGGElement>(null);
  const testing = test !== undefined ? testAt(test) : null;
  const shownMotion = testing?.motion ?? motionId;
  const motion = shownMotion ? getMotion(rig.template, shownMotion) : null;
  const paused = still !== null || edits.length > 0 || grab !== null || busy;

  // Loop the preset (non-looping motions hold briefly, then repeat).
  useEffect(() => {
    if (!motion || paused) return;
    const cycle = motion.loop ? motion.duration : motion.duration + HOLD;
    const t0 = performance.now();
    let raf = 0;
    const tick = () => {
      setT(((performance.now() - t0) / 1000) % cycle);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [motion, paused]);

  // The one choreographed moment: skippable, under 2.5 s, skipped with reduced motion.
  const maxDepth = useMemo(() => skeletonOf(rig, boneTransforms(rig, restPose())).maxDepth, [rig]);
  useEffect(() => {
    if (reveal === undefined || frozenReveal !== undefined) return;
    const total = revealLength(maxDepth);
    const start = performance.now() - reveal;
    let raf = 0;
    const tick = () => {
      const el = performance.now() - start;
      if (el >= total) {
        setReveal(undefined);
        // The reveal ends by proving the rig works.
        if (testSteps.length) setTest(0);
      } else {
        setReveal(el);
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    const skip = () => skipAll();
    window.addEventListener("keydown", skip, { once: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", skip);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- start once per reveal
  }, [reveal === undefined, maxDepth]);

  // The screen test: about three seconds, then back to the chosen preset.
  const testTotal = testSteps.reduce((a, x) => a + x.ms, 0);
  useEffect(() => {
    if (test === undefined || frozenTest !== undefined) return;
    const start = performance.now() - test;
    let raf = 0;
    const tick = () => {
      const el = performance.now() - start;
      if (el >= testTotal) {
        setTest(undefined);
        setMotionId((m) => m || "idle");
      } else {
        setTest(el);
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    const skip = () => skipAll();
    window.addEventListener("keydown", skip, { once: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", skip);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- start once per test
  }, [test === undefined, testTotal]);

  const switchMode = (m: "art" | "skeleton") => {
    setMode(m);
    if (m === "skeleton" && !reducedMotion() && !seenIds().includes(item.id)) {
      sessionStorage.setItem(SEEN_KEY, JSON.stringify([...seenIds(), item.id]));
      setReveal(0);
    }
    if (m === "art") {
      setEdits([]);
      setGhost(null);
    }
  };

  const tm = testing ? testing.t % (motion?.duration || 1) : t;
  const base = motion ? sampleMotion(motion, Math.min(tm, motion.duration)) : restPose();
  const acted = feel === "neutral" ? base : { ...base, channels: { ...base.channels, ...EMOTIONS[feel] } };
  const pose = applyEdits(rig, acted, edits);
  const bones = boneTransforms(rig, pose);
  const selected = grab ?? focusJoint ?? (edits.length ? (edits[edits.length - 1].kind === "ik" ? (edits[edits.length - 1] as { end: BoneId }).end : (edits[edits.length - 1] as { joint: BoneId }).joint) : null);
  const angle = selected ? jointAngle(rig, pose, selected) : null;

  const toLocal = useCallback((x: number, y: number): Vec2 | null => {
    const ctm = figRef.current?.getScreenCTM();
    if (!ctm) return null;
    const p = new DOMPoint(x, y).matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  }, []);

  const moveJoint = useCallback(
    (bone: BoneId, target: Vec2) => {
      const e: Edit = isEnd(rig, bone) ? { kind: "ik", end: bone, target } : { kind: "aim", joint: bone, target };
      setEdits((cur) => [...cur.filter((x) => (x.kind === "ik" ? x.end : x.joint) !== bone), e]);
    },
    [rig],
  );

  const onGrab = (bone: BoneId, e: ReactPointerEvent<SVGCircleElement>) => {
    e.preventDefault();
    if (bone === "hips" || !parentOf(rig, bone)) return;
    setReveal(undefined);
    const { segs } = skeletonOf(rig, bones);
    const chain = new Set([bone, parentOf(rig, bone), parentOf(rig, parentOf(rig, bone) ?? "") ?? ""]);
    setGhost(segs.filter((sg) => chain.has(sg.bone) && sg.bone !== bone));
    setGrab(bone);
  };

  useEffect(() => {
    if (!grab) return;
    const move = (e: PointerEvent) => {
      const p = toLocal(e.clientX, e.clientY);
      if (p) moveJoint(grab, p);
    };
    const up = () => setGrab(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [grab, toLocal, moveJoint]);

  const onNudge = (bone: BoneId, dx: number, dy: number) => {
    if (bone === "hips" || !parentOf(rig, bone)) return;
    const p = apply(bones[bone], rig.joints[bone]);
    moveJoint(bone, { x: p.x + dx, y: p.y + dy });
  };

  const b = rig.bounds;
  const vh = b.h * 1.3;
  const skeleton = mode === "skeleton";
  // A group shows its other members beside member 1 in the art view; the skeleton is member 1's.
  const others = memberRigs(item, item.kind === "character" ? Math.min(3, Math.max(1, item.count ?? 1)) : 1).slice(1);
  const step = b.w * 1.08;
  const vw = Math.max(vh * 0.82, b.w + step * others.length + b.h * 0.3);
  const viewBox = `${b.x + (b.w + step * others.length) / 2 - vw / 2} ${b.y - b.h * 0.18} ${vw} ${vh}`;

  return (
    <>
      <div className={s.art}>
        <div className={s.tabs} role="radiogroup" aria-label="View">
          {(["art", "skeleton"] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} className={cx(mode === m && s.on)} onClick={() => switchMode(m)}>
              {m === "art" ? "Drawing" : "Skeleton"}
            </button>
          ))}
        </div>
        <svg
          className={s.stage}
          viewBox={viewBox}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label={`${item.name}, ${shownMotion ? motionTitle(shownMotion) : "standing"}`}
          onPointerDown={() => busy && skipAll()}
        >
          {others.length ? (
            <g className={s.fig} style={{ opacity: skeleton ? 0 : 1 }} transform={`translate(0 ${-b.h * 0.06})`} aria-hidden="true">
              {others.map((r, i) => (
                <g key={r.id} transform={`translate(${(i + 1) * step} 0)`}>
                  <RigFigure rig={r} pose={pose} />
                </g>
              ))}
            </g>
          ) : null}
          <g ref={figRef} transform={`translate(0 ${-b.h * 0.06})`}>
            <g className={s.fig} style={{ opacity: skeleton ? 0.45 : 1 }}>
              <RigFigure rig={rig} pose={pose} />
            </g>
            {skeleton ? (
              <Skeleton
                rig={rig}
                bones={bones}
                selected={busy ? null : selected}
                reveal={reveal}
                angle={angle}
                ghost={ghost}
                onGrab={busy ? undefined : onGrab}
                onNudge={onNudge}
                onFocusJoint={setFocusJoint}
              />
            ) : null}
          </g>
        </svg>
        {busy ? (
          <GhostButton className={s.skip} onClick={skipAll}>
            Skip
          </GhostButton>
        ) : null}
      </div>
      <div className={s.try}>
        {motions.length ? (
          <ChipRow
            label="Moves"
            value={shownMotion}
            options={motions.map((m) => ({ value: m.id, label: motionTitle(m.id) }))}
            onChange={(v) => {
              skipAll();
              setMotionId(v);
              setEdits([]);
              setGhost(null);
              setT(0);
            }}
          />
        ) : null}
        <ChipRow label="Feels" value={feel} options={EMOTION_IDS.map((e) => ({ value: e, label: motionTitle(e) }))} onChange={setFeel} />
      </div>
    </>
  );
}

export default function CharacterScreen({ id }: { id: string }) {
  const hydrated = useStudio((x) => x.hydrated);
  const item = useStudio((x) => x.project.cast.find((c) => c.id === id));
  const rig = useRig(item);
  useStudioKeys({});
  if (!hydrated) return null;
  if (!item) {
    return (
      <div className={s.missing}>
        Not in the cast
        <Link href="/cast" className={ui.ghost}>
          Back to Cast
        </Link>
      </div>
    );
  }
  if (item.kind === "place") return <PlaceScreen key={item.id} item={item} />;
  return (
    <section className={cx(s.screen, item.kind !== "import" && colorClass(item.color))}>
      <div className={s.card}>
        {rig ? (
          <RigCanvas key={item.id} item={item} rig={rig} />
        ) : item.spec && !(item.kind === "import" && item.format === "lottie") ? (
          <PropCanvas key={item.id} item={item} />
        ) : item.spec || (item.kind === "import" && item.lottie) ? (
          <div className={s.art}>
            <LottieView item={item} />
          </div>
        ) : (
          <div className={s.art}>{item.kind === "character" && item.status !== "failed" ? <PartialArt className={s.big} /> : null}</div>
        )}
        <DrawState item={item} />
      </div>
      <Info item={item} />
    </section>
  );
}

/** Drawing in progress, or why it failed, over the art. */
function DrawState({ item }: { item: CastItem }) {
  const retryDraw = useStudio((x) => x.retryDraw);
  if (item.status === "drawing")
    return (
      <div className={s.state} role="status" aria-label="Drawing">
        <Ring size={22} />
      </div>
    );
  if (item.status === "failed")
    return (
      <div className={s.state} role="alert">
        {item.error ?? "The drawing failed"}
        <GhostButton onClick={() => retryDraw(item.id)}>Retry</GhostButton>
      </div>
    );
  return null;
}

/** A place: its stage in the frame, its planes and pieces in the card; picking one points the agent at it. */
function PlaceScreen({ item }: { item: PlaceItem }) {
  const { composed, rows } = usePlaceScene(item);
  const setTime = useStudio((x) => x.setTime);
  const setPage = useShell((x) => x.setPage);
  const [hover, setHover] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ plane: string; piece?: string } | undefined>();
  const focus = focusOf(rows, picked?.plane, picked?.piece);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && setPicked(undefined);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const focusKey = focus ? `${focus.plane}/${focus.piece ?? ""}/${focus.label}` : "";
  useEffect(() => {
    setPage({
      scope: { kind: "character", castId: item.id, ...(focus ? { focus } : {}) },
      title: item.name,
      chip: item.name,
      narrow: focus?.label,
      clear: () => setPicked(undefined),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the focus is keyed by its label
  }, [item.id, item.name, focusKey, setPage]);
  useEffect(() => () => setPage(null), [setPage]);

  return (
    <section className={s.screen}>
      <div className={s.card}>
        <div className={cx(s.art, s.placeArt)}>
          {item.spec ? <PlaceView item={item} composed={composed} rows={rows} hover={hover} picked={picked} /> : null}
        </div>
        <DrawState item={item} />
      </div>
      <Info item={item}>
        {composed && rows.length && item.spec ? (
          <div>
            <h2 className={s.h2}>Layers</h2>
            <LayersList
              scene={composed.scene}
              rigs={composed.rigs}
              rows={rows}
              hover={hover}
              onHover={setHover}
              selected={picked}
              onSelect={(plane, piece) => setPicked((p) => (p && p.plane === plane && p.piece === piece ? undefined : { plane, piece }))}
              time={item.spec.time}
              onTime={(v) => setTime({ kind: "cast", id: item.id }, v)}
            />
          </div>
        ) : null}
      </Info>
    </section>
  );
}

/** The side card: name, description, features, where it appears. */
function Info({ item, children }: { item: CastItem; children?: React.ReactNode }) {
  const router = useRouter();
  const updateCast = useStudio((x) => x.updateCast);
  const removeCast = useStudio((x) => x.removeCast);
  const select = useStudio((x) => x.select);
  const project = useStudio((x) => x.project);
  const [renaming, setRenaming] = useState(false);
  const [describing, setDescribing] = useState(false);
  const before = useMemo(() => beforeProject(project).cast.find((c) => c.id === item.id), [project, item.id]);
  const appears = project.scenes
    .map((sc, i) => ({ sc, n: i + 1 }))
    .filter(({ sc }) => sc.place === item.id || sc.mentions.some((m) => m.castId === item.id) || sc.actors.some((a) => a.rig === item.id || a.prop === item.id));
  return (
    <aside className={cx(s.card, s.info)}>
      <div className={s.nmRow}>
        {renaming ? (
          <InlineInput
            initial={item.name}
            label={`Rename ${item.name}`}
            className={s.nmInput}
            onCommit={(v) => {
              updateCast(item.id, { name: v });
              setRenaming(false);
            }}
            onCancel={() => setRenaming(false)}
          />
        ) : (
          <button type="button" className={s.nm} aria-label={`Rename ${item.name}`} onClick={() => setRenaming(true)}>
            {item.name}
          </button>
        )}
        <IconButton
          label={`Remove ${item.name}`}
          className={s.remove}
          onClick={() => {
            removeCast(item.id);
            router.push("/cast");
          }}
        >
          <IconX size={12} />
        </IconButton>
      </div>
      {describing ? (
        <DescInput
          className={s.descEdit}
          initial={item.description ?? ""}
          label={`Describe ${item.name}`}
          onCommit={(v) => {
            setDescribing(false);
            if (v !== (item.description ?? "")) updateCast(item.id, { description: v || undefined });
          }}
          onCancel={() => setDescribing(false)}
        />
      ) : (
        <p className={cx(s.desc, !item.description && s.descEmpty)} role="button" tabIndex={0} aria-label={`Edit the description of ${item.name}`} onClick={() => setDescribing(true)} onKeyDown={(e) => e.key === "Enter" && setDescribing(true)}>
          {item.description || "Describe"}
        </p>
      )}
      {item.kind === "import" ? (
        <div>
          <h2 className={s.h2}>File</h2>
          <ul className={s.ft}>
            <li>{item.fileName}</li>
            {item.dropped.map((d) => (
              <li key={d} className={s.quiet}>
                {d}
              </li>
            ))}
          </ul>
        </div>
      ) : item.kind !== "place" ? (
        <Features item={item} fresh={before ? item.features.filter((f) => !before.features.includes(f)) : []} onChange={(features) => updateCast(item.id, { features })} />
      ) : null}
      {children}
      {appears.length ? (
        <div>
          <h2 className={s.h2}>Appears in</h2>
          <div className={s.in}>
            {appears.map(({ sc, n }) => (
              <button
                key={sc.id}
                type="button"
                aria-label={`Scene ${n}: ${sc.line}`}
                onClick={() => {
                  select({ sceneId: sc.id });
                  router.push("/scenes");
                }}
              >
                <ScenePicture doc={sc} cast={project.cast} t="poster" noCaption noGrain />
                <span>{n}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </aside>
  );
}

function Features({ item, fresh, onChange }: { item: CastItem; fresh: string[]; onChange: (next: string[]) => void }) {
  const [editing, setEditing] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const tags = item.features;
  return (
    <div>
      <h2 className={s.h2}>Features</h2>
      <ul className={s.ft}>
        {tags.map((t, i) =>
          editing === i ? (
            <li key={`e${i}`}>
              <InlineInput
                initial={t}
                label={`Rename ${t}`}
                className={s.ftInput}
                onCommit={(v) => {
                  onChange(tags.map((x, j) => (j === i ? v : x)));
                  setEditing(null);
                }}
                onCancel={() => setEditing(null)}
              />
            </li>
          ) : (
            <li key={`${t}${i}`} className={cx(fresh.includes(t) && s.fresh)}>
              <button type="button" className={s.ftText} onClick={() => setEditing(i)} aria-label={`Edit ${t}`}>
                {t}
              </button>
              <IconButton label={`Remove ${t}`} className={s.ftX} onClick={() => onChange(tags.filter((_, j) => j !== i))}>
                <IconX size={10} />
              </IconButton>
            </li>
          ),
        )}
        <li className={s.quiet}>
          {adding ? (
            <InlineInput
              label={`Add a feature to ${item.name}`}
              className={s.ftInput}
              onCommit={(v) => {
                onChange([...tags, v]);
                setAdding(false);
              }}
              onCancel={() => setAdding(false)}
            />
          ) : (
            <button type="button" className={s.ftText} onClick={() => setAdding(true)}>
              <IconPlus size={11} />
              Add a feature
            </button>
          )}
        </li>
      </ul>
    </div>
  );
}

/** A Lottie import, playing in a loop (or held at ?t=). */
function LottieView({ item }: { item: CastItem }) {
  const [still] = useState(stillTime);
  const clock = useClock(still === null);
  return <CastArt item={item} t={still ?? clock} className={s.big} />;
}
