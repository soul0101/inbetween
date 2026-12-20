"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { SceneStage } from "@/components/StageView";
import { cx } from "@/components/ui";
import { evaluateScene, layerTransform } from "@/engine/scene";
import { STAGE, type Rig, type Scene, type SceneFrame } from "@/engine/types";
import type { CastItem } from "@/studio/contract";
import { lottieProps, useLottie } from "@/studio/lottie";
import { ARRIVE, PIECES_AT, PIECE_STEP } from "@/components/scenes/build";
import { reducedMotion } from "@/components/scenes/player";
import { depthLayout, TAB_H, TILT } from "./depth";
import type { LayerRow } from "./layers";
import s from "./layers.module.css";

/**
 * The scene drawn plane by plane (SceneStage `split`). Flat, it is the film. In depth view the
 * planes stand apart in perspective, each with a soft shadow and its name; playback goes on, so
 * the parallax shows. Hovering a layer dims the others (and lifts it in depth view). A build-in
 * brings the planes in back to front.
 */
export const FilmStage = memo(function FilmStage({
  scene,
  rigs,
  cast,
  t,
  rows,
  depth,
  hover,
  highlight,
  build,
  noCaption,
  className,
}: {
  scene: Scene;
  rigs: Record<string, Rig>;
  cast: CastItem[];
  t: number;
  rows: LayerRow[];
  depth: boolean;
  hover?: string | null;
  highlight?: { plane: string; piece?: string };
  /** A build-in in progress; `freeze` holds it at that moment (ms). */
  build?: { freeze?: number } | null;
  noCaption?: boolean;
  className?: string;
}) {
  useLottie(cast);
  const ref = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  // The stack stays in 3D until it has flattened (about 400 ms), then the blends come back.
  const [space, setSpace] = useState(depth);
  useEffect(() => {
    const id = setTimeout(() => setSpace(depth), depth || reducedMotion() ? 0 : FLATTEN_MS);
    return () => clearTimeout(id);
  }, [depth]);

  // The camera opens to the whole set as the planes pull apart, and closes back as they flatten.
  const [wide, setWide] = useState(depth ? 1 : 0);
  const wideRef = useRef(wide);
  useEffect(() => {
    const from = wideRef.current;
    const to = depth ? 1 : 0;
    const ms = reducedMotion() ? 0 : depth ? ENTER_MS : FLATTEN_MS;
    const t0 = performance.now();
    let raf = 0;
    const tick = () => {
      const k = ms ? Math.min(1, (performance.now() - t0) / ms) : 1;
      const e = 1 - Math.pow(1 - k, 3);
      wideRef.current = from + (to - from) * e;
      setWide(wideRef.current);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [depth]);

  // The box size, for fitting the projected stack.
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const order = [...rows].reverse().map((r) => r.id);
  const planes = [...rows].reverse().map((r) => ({ id: r.id, label: r.label }));
  const layout = useMemo(() => (size && size.w > 0 && planes.length ? depthLayout(planes, size.w, size.h, hover) : null), [size, hover, planes.map((p) => p.id + p.label).join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const vars: Record<string, string | number> = {};
  if (layout) {
    order.forEach((id, i) => {
      vars[`--z-${id}`] = `${layout.z[id]}px`;
      // Entering, the planes pull apart back to front.
      if (depth) vars[`--dl-${id}`] = `${i * STAGGER}ms`;
    });
    vars["--z-finish"] = `${Math.max(...Object.values(layout.z))}px`;
    if (hover) vars[`--lift-${hover}`] = `${layout.lift}px`;
  }
  if (build) {
    vars["--bf"] = `${build.freeze ?? 0}ms`;
    for (const [id, ms] of Object.entries(ARRIVE)) vars[`--d-${id}`] = `${ms}ms`;
  }

  // Set pieces pop in one by one (when the set marks them with data-piece).
  const building = !!build;
  useLayoutEffect(() => {
    if (!building || !ref.current) return;
    // One by one after the wall lands, but never before their own plane arrives.
    ref.current.querySelectorAll<SVGElement>("[data-piece]").forEach((el, i) => {
      const plane = el.closest<SVGElement>("svg[data-plane]")?.dataset.plane ?? "";
      el.style.setProperty("--d", `${Math.max(PIECES_AT + i * PIECE_STEP, (ARRIVE[plane] ?? 0) + 80)}ms`);
    });
  }, [building, scene]);

  let picture = null;
  try {
    const props = lottieProps(scene.props, cast, t);
    const sc = props === scene.props ? scene : { ...scene, props };
    picture = SceneStage({
      scene: sc,
      rigs,
      t,
      frame: wide > 0 ? wideFrame(sc, rigs, t, wide) : undefined,
      split: true,
      live: true,
      noCaption,
      className: s.split,
      highlight,
      highlightLabel: highlight?.piece
        ? rows.find((r) => r.id === highlight.plane)?.pieces.find((x) => x.id === highlight.piece)?.label
        : undefined,
      dimPlanes: hover ? [...order, "finish"].filter((id) => id !== hover) : undefined,
    });
  } catch {
    picture = null;
  }

  const on = depth && layout;
  return (
    <div ref={boxRef} className={cx(s.box, className)}>
      <div
        className={cx(s.view, depth && s.deepView)}
        style={{
          perspective: layout ? `${layout.perspective}px` : undefined,
          transform: on ? `translate(${layout.fit.tx}px, ${layout.fit.ty}px) scale(${layout.fit.k})` : undefined,
        }}
      >
        <div
          ref={ref}
          className={cx(s.rig, depth && s.deep, (depth || space) && s.space, build && s.build, build?.freeze !== undefined && s.frozen)}
          style={{ ...(vars as CSSProperties), transform: on ? `rotateX(${TILT.x}deg) rotateY(${TILT.y}deg)` : undefined }}
        >
          {picture}
          <div className={s.sheets} aria-hidden="true">
            {order
              .filter((id) => !SOLID.has(id))
              .map((id) => (
                <div
                  key={id}
                  className={s.sheet}
                  style={{ transform: `translate3d(0, calc(var(--lift-${id}, 0px) * -0.5), calc(var(--z-${id}, 0px) + var(--lift-${id}, 0px)))`, transitionDelay: `var(--dl-${id}, 0ms)` }}
                >
                  <svg viewBox="0 0 100 100" preserveAspectRatio="none">
                    <path d={TICKS} vectorEffect="non-scaling-stroke" />
                  </svg>
                </div>
              ))}
          </div>
        </div>
      </div>
      {layout ? (
        <div className={cx(s.tabs, depth && s.tabsOn)} aria-hidden="true">
          <svg className={s.leaders}>
            {layout.tabs.map((tb) => (
              <path key={tb.id} d={`M${tb.x + tb.w / 2} ${layout.tabY + TAB_H} L${tb.ax} ${tb.ay}`} className={hover === tb.id ? s.leaderOn : undefined} />
            ))}
          </svg>
          {layout.tabs.map((tb) => (
            <span key={tb.id} className={cx(s.tab, hover === tb.id && s.lifted)} style={{ left: tb.x, top: layout.tabY, height: TAB_H }}>
              {rows.find((r) => r.id === tb.id)?.label}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
});

/** Planes that are pictures edge to edge need no corner marks. */
const SOLID = new Set(["sky", "wall"]);
/** Ticks at the plane's two bottom corners, in a 100 x 100 box stretched over it. */
const TICKS = "M96 100H100V94M4 100H0V94";
const ENTER_MS = 500;
const FLATTEN_MS = 420;
const STAGGER = 22;

/** The frame at t with the camera eased toward the whole set (w = 1: zoom 1, centred). */
function wideFrame(scene: Scene, rigs: Record<string, Rig>, t: number, w: number): SceneFrame {
  const f = evaluateScene(scene, rigs, t);
  const c = f.camera;
  const cam = { x: c.x + (STAGE.width / 2 - c.x) * w, y: c.y + (STAGE.height / 2 - c.y) * w, zoom: c.zoom + (1 - c.zoom) * w };
  const byId = new Map(scene.layers.map((l) => [l.id, l]));
  return {
    ...f,
    camera: cam,
    layers: f.layers.map((o) => {
      const l = byId.get(o.id);
      return !l || l.screen ? o : { ...o, ...layerTransform(l.depth, cam) };
    }),
    ...(f.fore ? { fore: { dx: f.fore.dx * (1 - w), dy: f.fore.dy * (1 - w), scale: f.fore.scale + (1 - f.fore.scale) * w } } : {}),
  };
}

/** When each plane arrives in the build-in (ms), for rows that appear in step. */
export const arriveAt = (plane: string) => ARRIVE[plane] ?? 0;
