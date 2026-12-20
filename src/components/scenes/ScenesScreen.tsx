"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { createPortal } from "react-dom";
import { useShallow } from "zustand/react/shallow";
import { GhostButton, IconButton, cx, ui } from "@/components/ui";
import { IconLayers, IconPause, IconPlay, Ring } from "@/components/ui/icons";
import { useStudioKeys } from "@/components/useStudioKeys";
import { Status, Thumb, sceneState } from "@/components/shell/Thumb";
import { useShell } from "@/components/shell/uiStore";
import type { Project, SceneDoc, Scope, TimeOfDay } from "@/studio/contract";
import { beforeProject, latestNote, useStudio } from "@/studio/store";
import { actorNames, buildTracks, changedClipIds, clipLabel, formatTime, rulerTicks, type Block, type Track } from "@/studio/timeline";
import { stillTime, urlParam } from "@/studio/url";
import { FilmStage } from "@/components/layers/FilmStage";
import { LayersList } from "@/components/layers/LayersList";
import { focusOf, layerRows } from "@/components/layers/layers";
import { advance, playFilm, replayNote, restOn, scrub, toggle } from "./player";
import { ScenePicture, useComposed } from "./SceneArt";
import { isBuilding, maybeBuild, startBuild, useBuild } from "./build";
import s from "./scenes.module.css";

const FRAME = 1 / 60;

/* ------------------------------------------------------------------ */

/** The scenes, then the open scene's layers: rendered into the sidebar. */
function SceneSide({
  project,
  selected,
  layers,
  depth,
  onDepth,
}: {
  project: Project;
  selected: string;
  layers: ReactNode;
  depth: boolean;
  onDepth: () => void;
}) {
  const slot = useShell((x) => x.sideSlot);
  const queued = useStudio((x) => Object.keys(x.running).some((k) => k.startsWith("animate:")));
  if (!slot) return null;
  return createPortal(
    <>
      <nav className={s.scenes} aria-label="Scenes">
        {project.scenes.map((sc, i) => (
          <button
            key={sc.id}
            type="button"
            className={cx(s.scn, sc.id === selected && s.on)}
            aria-current={sc.id === selected ? "true" : undefined}
            aria-label={`Scene ${i + 1}: ${sc.line}`}
            onClick={() => restOn(sc.id)}
          >
            <span className={s.num}>{i + 1}</span>
            <span className={cx(s.sc, sc.status !== "ready" && s.pending)} aria-hidden="true">
              <ScenePicture doc={sc} cast={project.cast} t="poster" noCaption noGrain />
            </span>
            <span className={s.t}>{sc.line}</span>
            <Status kind={sceneState(sc, queued)} title={sc.status === "failed" ? sc.error : undefined} />
          </button>
        ))}
      </nav>
      {layers ? (
        <div className={s.layers}>
          <div className={s.grp}>
            Layers
            <button type="button" className={cx(s.dkey, depth && s.on)} aria-pressed={depth} aria-label="Depth view (D)" title="Depth view (D)" onClick={onDepth}>
              D
            </button>
          </div>
          {layers}
        </div>
      ) : null}
    </>,
    slot,
  );
}

/** What the agent is narrowed to on this screen: "The Master · writes", "Wall · Window". */
function narrowOf(scope: Scope, project: Project, doc: SceneDoc | undefined, tracks: Track[]): string | undefined {
  if (scope.kind !== "scene") return undefined;
  const parts: string[] = [];
  if (scope.castId) {
    const c = project.cast.find((x) => x.id === scope.castId);
    const actorId = useStudio.getState().selection.actorId;
    const track = tracks.find((tr) => tr.actorId === actorId) ?? tracks.find((tr) => tr.castId === scope.castId);
    const block = scope.clipId ? track?.blocks.find((b) => b.clipId === scope.clipId) : undefined;
    const clip = scope.clipId ? doc?.clips.find((x) => x.id === scope.clipId) : undefined;
    const actorName = track?.name ?? (clip && doc ? actorNames(doc, project.cast)[clip.actor] : undefined);
    parts.push(actorName ?? c?.name ?? scope.castId);
    const label = block?.label ?? (clip ? clipLabel(clip) : null);
    if (label) parts.push(label);
  }
  if (scope.focus) parts.push(scope.focus.label);
  return parts.length ? parts.join(" · ") : undefined;
}

/* ------------------------------------------------------------------ */

let measureCtx: CanvasRenderingContext2D | null = null;
/** Width of a block label in px, in the block's own font. */
function labelWidth(text: string): number {
  if (typeof document === "undefined") return text.length * 7;
  if (!measureCtx) {
    measureCtx = document.createElement("canvas").getContext("2d");
    if (measureCtx) measureCtx.font = `500 12.5px ${getComputedStyle(document.body).fontFamily}`;
  }
  return measureCtx ? measureCtx.measureText(text).width : text.length * 7;
}
const BLOCK_PAD = 16;
/** One sub-row of a track: a 26px block and a 4px gap. */
const ROW = 28;
/** The card never gets shorter than this, so a one-track scene still reads as a timeline. */
const TL_MIN = 132;
const HEAD = 38;

/** Sub-rows a track needs so that no two blocks share space. */
function trackRows(blocks: Block[]): number {
  return Math.max(1, ...stack(blocks).map((b) => b.row + 1));
}

/** The timeline card's height for these tracks, before any scrolling. */
function naturalHeight(tracks: Track[]): number {
  return 24 + HEAD + tracks.reduce((n, tr) => n + trackRows(tr.blocks) * ROW + 4, 0);
}

/** Greedy sub-rows so overlapping actions never hide each other; the face goes on rows under the body. */
function stack(blocks: Block[]): (Block & { row: number })[] {
  const lay = (bs: Block[], from: number) => {
    const ends: number[] = [];
    return bs.map((b) => {
      let row = ends.findIndex((e) => e <= b.t0 + 1e-6);
      if (row < 0) row = ends.length;
      ends[row] = b.t1;
      return { ...b, row: from + row };
    });
  };
  const body = lay(blocks.filter((b) => !b.face), 0);
  const rows = body.length ? Math.max(...body.map((b) => b.row)) + 1 : 0;
  return [...body, ...lay(blocks.filter((b) => b.face), rows)];
}

function Timeline({ doc, tracks }: { doc: SceneDoc; tracks: Track[] }) {
  const { t, playing } = useStudio(useShallow((x) => x.playback));
  const selection = useStudio((x) => x.selection);
  const select = useStudio((x) => x.select);
  const cast = useStudio((x) => x.project.cast);
  const castOf = (id: string) => cast.find((c) => c.id === id);
  const rulerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  useEffect(() => {
    const el = rulerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const stacked = useMemo(() => tracks.map((tr) => stack(tr.blocks)), [tracks]);
  const step = ROW;
  const D = Math.max(doc.duration, 0.001);
  const ticks = rulerTicks(D, width);
  const pct = (v: number) => `${(Math.min(Math.max(v, 0), D) / D) * 100}%`;

  const scrubTo = (clientX: number) => {
    const r = rulerRef.current?.getBoundingClientRect();
    if (!r) return;
    scrub(Math.min(Math.max(((clientX - r.left) / r.width) * D, 0), D));
  };
  const onScrub = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    scrubTo(e.clientX);
  };

  return (
    <section className={s.tl} aria-label="Timeline">
      <div className={s.grid}>
        <div className={s.gridlines} aria-hidden="true">
          {ticks.map((v) => (
            <i key={v} style={{ left: pct(v) }} />
          ))}
        </div>
        <div className={s.transport}>
          <IconButton variant="send" label={playing ? "Pause" : "Play"} onClick={toggle}>
            {playing ? <IconPause /> : <IconPlay />}
          </IconButton>
          <span className={s.time} aria-live="off">
            {formatTime(t)} <span>/ {formatTime(D)}</span>
          </span>
        </div>
        <div
          ref={rulerRef}
          className={s.ruler}
          role="slider"
          tabIndex={0}
          aria-label="Playhead"
          aria-valuemin={0}
          aria-valuemax={Math.round(D * 100) / 100}
          aria-valuenow={Math.round(t * 100) / 100}
          aria-valuetext={`${formatTime(t)} of ${formatTime(D)}`}
          onPointerDown={onScrub}
          onPointerMove={(e) => e.buttons & 1 && scrubTo(e.clientX)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              e.stopPropagation();
              const step = e.shiftKey ? 1 : FRAME;
              scrub(Math.min(Math.max(t + (e.key === "ArrowRight" ? step : -step), 0), D));
            }
          }}
        >
          {ticks.map((v) => (
            <span key={v} style={{ left: pct(v) }}>
              {formatTime(v)}
            </span>
          ))}
        </div>
        {tracks.map((tr, ti) => {
          const on = selection.actorId === tr.actorId;
          const blocks = stacked[ti];
          const rows = Math.max(1, ...blocks.map((b) => b.row + 1));
          return [
            <button
              key={`${tr.actorId}-who`}
              type="button"
              className={cx(s.who, on && s.on)}
              style={{ minHeight: step }}
              aria-pressed={on}
              onClick={() => select(on ? { sceneId: doc.id } : { sceneId: doc.id, castId: tr.castId, actorId: tr.actorId })}
            >
              {castOf(tr.castId) ? <Thumb item={castOf(tr.castId)!} className={s.whoHead} /> : null}
              <span className={s.whoName}>{tr.name}</span>
            </button>,
            <div key={`${tr.actorId}-lane`} className={cx(s.lane, on && s.on)} style={{ height: rows * step - 4 }}>
              {blocks.map((b) => {
                const bon = selection.actorId === tr.actorId && selection.clipId === b.clipId;
                const px = ((b.t1 - b.t0) / D) * width - 2;
                const fits = labelWidth(b.label) + BLOCK_PAD <= px;
                return (
                  <button
                    key={b.key}
                    type="button"
                    className={cx(s.blk, b.face && s.face, b.changed && s.changed, bon && s.on)}
                    style={{ left: pct(b.t0), width: `calc(${pct(b.t1 - b.t0)} - 2px)`, top: b.row * step, height: step - 4 }}
                    aria-pressed={bon}
                    aria-label={`${tr.name} ${b.label}`}
                    title={`${tr.name} ${b.label}`}
                    onClick={() =>
                      select(
                        bon
                          ? { sceneId: doc.id, castId: tr.castId, actorId: tr.actorId }
                          : { sceneId: doc.id, castId: tr.castId, actorId: tr.actorId, clipId: b.clipId },
                      )
                    }
                  >
                    {fits ? b.label : null}
                  </button>
                );
              })}
            </div>,
          ];
        })}
        <div className={s.heads} aria-hidden="true">
          <span className={s.playhead} style={{ left: pct(t) }} />
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function usePlayback(sceneId: string | undefined) {
  const playing = useStudio((x) => x.playback.playing);
  useEffect(() => {
    if (!playing || !sceneId) return;
    let origin = performance.now();
    let last = origin;
    const t0 = useStudio.getState().playback.t;
    let raf = 0;
    const tick = () => {
      const now = performance.now();
      // Time holds while the scene builds in.
      if (isBuilding(sceneId)) origin += now - last;
      last = now;
      if (advance(sceneId, t0 + (now - origin) / 1000)) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, sceneId]);
}

/** Set while scenes are being animated; the finished film then plays once. */
let awaitingFilm = false;

export default function ScenesScreen() {
  const hydrated = useStudio((x) => x.hydrated);
  const project = useStudio((x) => x.project);
  const selection = useStudio((x) => x.selection);
  const compare = useStudio((x) => x.compare);
  const t = useStudio((x) => x.playback.t);
  const select = useStudio((x) => x.select);
  const setT = useStudio((x) => x.setT);
  const setCompare = useStudio((x) => x.setCompare);
  const animateAll = useStudio((x) => x.animateAll);
  const retryAnimate = useStudio((x) => x.retryAnimate);
  const queued = useStudio((x) => Object.keys(x.running).some((k) => k.startsWith("animate:")));

  const sceneId = project.scenes.some((x) => x.id === selection.sceneId) ? selection.sceneId! : project.scenes[0]?.id;
  const shown = useMemo(() => (compare === "before" ? beforeProject(project) : project), [compare, project]);
  const doc = shown.scenes.find((x) => x.id === sceneId);
  const afterDoc = project.scenes.find((x) => x.id === sceneId);
  const changed = useMemo(() => (afterDoc ? changedClipIds(latestNote(project), afterDoc) : new Set<string>()), [project, afterDoc]);
  const duration = doc?.duration ?? 1;
  const tracks = useMemo(
    () => (doc ? buildTracks(doc, shown.cast, compare === "before" ? new Set() : changed) : []),
    [doc, shown.cast, compare, changed],
  );
  // The frame gives way to the tallest timeline in the film, so it keeps one size while playing
  // through scenes; only the card's own height changes between scenes.
  const tlHeight = useMemo(
    () =>
      Math.max(
        TL_MIN,
        naturalHeight(tracks),
        ...project.scenes.filter((x) => x.status === "ready").map((x) => naturalHeight(buildTracks(x, project.cast))),
      ),
    [tracks, project.scenes, project.cast],
  );

  usePlayback(sceneId);

  // Layers of the scene at the playhead.
  const composed = useComposed(doc, shown.cast);
  const rows = useMemo(() => (composed && doc ? layerRows(composed.scene, actorNames(doc, shown.cast)) : []), [composed, doc, shown.cast]);
  const [hover, setHover] = useState<string | null>(null);
  const [depth, setDepth] = useState(false);
  const setTime = useStudio((x) => x.setTime);
  const build = useBuild();
  const myBuild = build && build.sceneId === sceneId ? build : null;

  // D toggles the depth view.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== "d") return;
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      setDepth((d) => !d);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  // A scene just animated builds in the first time it is shown.
  const readyHere = doc?.status === "ready";
  useEffect(() => {
    if (hydrated && readyHere && sceneId) maybeBuild(sceneId);
  }, [hydrated, readyHere, sceneId]);

  // When Animate finishes, play the finished film once from the start.
  const pending = project.scenes.some((x) => x.status === "animating" || (x.status === "empty" && queued));
  useEffect(() => {
    if (!hydrated) return;
    if (pending) {
      awaitingFilm = true;
      return;
    }
    if (awaitingFilm && project.scenes.some((x) => x.status === "ready")) {
      awaitingFilm = false;
      playFilm();
    }
  }, [hydrated, pending, project.scenes]);

  // After a note applies, replay the stretch it changed, then rest on the poster.
  const note = latestNote(project);
  const noteKey = note ? `${note.id}:${note.status}` : "";
  const seenNote = useRef<string | null>(null);
  useEffect(() => {
    if (!hydrated) return;
    const first = seenNote.current === null;
    seenNote.current = noteKey;
    if (first || !note || note.status !== "applied" || note.scope.kind !== "scene") return;
    // A relight shows at once; there is nothing to replay.
    if (note.changes.every((c) => c.ops.every((o) => o.path === "/time"))) return;
    const target = useStudio.getState().project.scenes.find((x) => x.id === (note.scope as { sceneId: string }).sceneId);
    if (target?.status === "ready") replayNote(note, target);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- react to the note's status changing only
  }, [hydrated, noteKey]);

  // Arrive with un-animated scenes: animate them (up to five at once). Frozen ?t= states stay as loaded.
  const started = useRef(false);
  useEffect(() => {
    if (!hydrated || started.current) return;
    started.current = true;
    const sc = urlParam("scene");
    const known = sc && useStudio.getState().project.scenes.some((x) => x.id === sc) ? sc : undefined;
    if (known && useStudio.getState().selection.sceneId !== known) select({ sceneId: known });
    const held = urlParam("build");
    if (held !== null && Number.isFinite(Number(held))) startBuild(useStudio.getState().selection.sceneId ?? useStudio.getState().project.scenes[0]?.id, Number(held));
    const frozen = stillTime();
    if (frozen !== null) {
      setT(frozen);
      if (urlParam("compare") === "before") setCompare("before");
      return;
    }
    const st = useStudio.getState();
    const anyRunning = Object.keys(st.running).some((k) => k.startsWith("animate:"));
    if (!anyRunning && st.project.scenes.some((x) => x.status === "empty") && st.project.cast.some((c) => c.status === "ready")) animateAll();
    // At rest on the selected scene's poster, never on a bare set.
    restOn(useStudio.getState().selection.sceneId ?? st.project.scenes[0]?.id);
  }, [hydrated, animateAll, setT, setCompare, select]);

  useStudioKeys({
    onSpace: toggle,
    onStep: (dir, big) => {
      const cur = useStudio.getState().playback.t;
      scrub(Math.min(Math.max(cur + dir * (big ? 1 : FRAME), 0), duration));
    },
  });

  // Point the agent at this scene, narrowed by what is picked.
  const setPage = useShell((x) => x.setPage);
  const pageHere = selection.sceneId === sceneId;
  const pageFocus = pageHere ? focusOf(rows, selection.plane, selection.piece) : undefined;
  const pageScope: Scope | null = sceneId
    ? {
        kind: "scene",
        sceneId,
        ...(pageHere && selection.castId ? { castId: selection.castId } : {}),
        ...(pageHere && selection.clipId ? { clipId: selection.clipId } : {}),
        ...(pageFocus ? { focus: pageFocus } : {}),
      }
    : null;
  const n = project.scenes.findIndex((x) => x.id === sceneId) + 1;
  const placeItem = afterDoc?.place ? project.cast.find((c) => c.id === afterDoc.place) : undefined;
  const lightAt = afterDoc?.time ?? (placeItem?.kind === "place" ? placeItem.spec?.time : undefined);
  const sub = placeItem ? `${placeItem.name}${lightAt ? `, ${TIME_WORDS[lightAt]}` : ""}` : undefined;
  const narrow = pageScope ? narrowOf(pageScope, project, afterDoc, tracks) : undefined;
  const pageKey = pageScope ? `${JSON.stringify(pageScope)}|${n}|${sub}|${narrow}` : "";
  useEffect(() => {
    if (!pageScope) return setPage(null);
    setPage({
      scope: pageScope,
      title: `Scene ${n}`,
      sub,
      chip: `Scene ${n}`,
      narrow,
      clear: () => useStudio.getState().select({ sceneId: pageScope.kind === "scene" ? pageScope.sceneId : undefined }),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by its content
  }, [pageKey, setPage]);
  useEffect(() => () => setPage(null), [setPage]);

  if (!hydrated) return null;
  if (!project.scenes.length || !sceneId || !doc) {
    return (
      <div className={s.empty}>
        No scenes yet
        <Link href="/script" className={ui.ghost}>
          Go to Script
        </Link>
      </div>
    );
  }

  const here = selection.sceneId === sceneId;
  const picked = here && selection.plane ? { plane: selection.plane, piece: selection.piece } : undefined;
  const pick = (plane: string, piece?: string) => {
    if (picked && picked.plane === plane && picked.piece === piece) return select({ sceneId });
    const actor = piece ? doc.actors.find((a) => a.id === piece) : undefined;
    select(actor ? { sceneId, castId: actor.rig, actorId: actor.id, plane, piece } : { sceneId, plane, piece });
  };
  const place = doc.place ? shown.cast.find((c) => c.id === doc.place) : undefined;
  const time = doc.time ?? (place?.kind === "place" ? place.spec?.time : undefined);

  return (
    <section className={s.screen} style={{ ["--tlh" as string]: `${tlHeight}px` }}>
      <SceneSide
        project={project}
        selected={sceneId}
        depth={depth}
        onDepth={() => setDepth((d) => !d)}
        layers={
          composed && rows.length && doc.status === "ready" ? (
            <LayersList
              rows={rows}
              hover={hover}
              onHover={setHover}
              selected={picked}
              onSelect={pick}
              time={time}
              onTime={compare === "after" ? (v) => setTime({ kind: "scene", id: sceneId }, v) : undefined}
              build={myBuild}
            />
          ) : null
        }
      />
      <div className={s.say}>
        <p>{doc.line}</p>
        {afterDoc?.description ? <span>{afterDoc.description}</span> : null}
      </div>
      <div className={s.fit}>
        <div className={cx(s.pic, depth && s.deepFrame)}>
          {composed ? (
            <FilmStage
              scene={composed.scene}
              rigs={composed.rigs}
              cast={shown.cast}
              t={Math.min(t, doc.duration)}
              rows={rows}
              depth={depth}
              hover={hover}
              highlight={picked}
              build={myBuild}
            />
          ) : null}
          {doc.status === "ready" ? (
            <IconButton label="Depth view (D)" variant="square" className={cx(s.depthBtn, depth && s.on)} aria-pressed={depth} onClick={() => setDepth((d) => !d)}>
              <IconLayers />
            </IconButton>
          ) : null}
          {doc.status === "animating" || (doc.status === "empty" && queued) ? (
            <div className={s.frameState} role="status" aria-label="Animating">
              <Ring size={22} />
            </div>
          ) : doc.status === "failed" ? (
            <div className={s.frameState} role="alert">
              {doc.error ?? "This scene could not be animated"}
              <GhostButton onClick={() => retryAnimate(doc.id)}>Retry</GhostButton>
            </div>
          ) : null}
        </div>
      </div>
      <Timeline doc={doc} tracks={tracks} />
    </section>
  );
}

const TIME_WORDS: Record<TimeOfDay, string> = { morning: "morning", day: "day", golden: "golden hour", dusk: "dusk", night: "night" };
