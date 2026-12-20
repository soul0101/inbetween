import { memo, useId, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref } from "react";
import {
  anchorWorld,
  apply,
  boneTransforms,
  matToSvg,
  multiply,
  partTransforms,
  skeletonGeometry,
  translate,
  type BoneTransforms,
  type Mat,
} from "@/engine/fk";
import { BACK_ROW, evaluateScene, FORE_ROW, frameBoxes } from "@/engine/scene";
import { PLANE_ORDER, planeOf, type StagePlane } from "@/engine/planes";
import { SHADE } from "@/engine/look/ink";
import { FINISH, grainPixels, vignetteSvg } from "@/engine/look/grain";
import { CAPTION_V2 } from "@/engine/captions";
import type { AccentMark, ActorFrame, BoneId, PieceFit, Pose, Prop, Rig, RigPart, Scene, SceneFrame, SceneLayer, Vec2 } from "@/engine/types";
import { STAGE } from "@/engine/types";
import { ease } from "@/engine/easing";
import { faceSvg } from "@/engine/look/face";

const INK = "#1C1B19";
const PAPER = "#FFFDF8";
/** Contact shadows lean violet (film look v5). */
const SHADOW = "#1B0730";
/** Draw order of a held prop: above the body and head, below the arms (so the hands grip it). */
const PROP_Z = 48;

/* ------------------------------------------------------------------ */
/* Parts: markup is set once; per frame only transforms change         */
/* ------------------------------------------------------------------ */

/** Rounds numbers written to SVG so server and client render identical attributes (their Math differs in the last digit). */
const n = (v: number) => Math.round(v * 1000) / 1000;

const Markup = memo(function Markup({ svg, hidden }: { svg: string; hidden?: boolean }) {
  return <g display={hidden ? "none" : undefined} dangerouslySetInnerHTML={{ __html: svg }} />;
});

function partMatrix(part: RigPart, m: Mat, pose: Pose): Mat {
  if (!part.shift?.length) return m;
  let dx = 0;
  let dy = 0;
  for (const s of part.shift) {
    const v = pose.channels[s.channel] ?? 0;
    dx += s.x * v;
    dy += (s.y ?? 0) * v;
  }
  return dx || dy ? multiply(m, translate(dx, dy)) : m;
}

/** The variant a part shows for this pose: the highest channel at or above 0.5, else none (the base drawing). */
function activeVariant(part: RigPart, pose: Pose): number {
  if (!part.variants?.length) return -1;
  let best = -1;
  let bv = 0.5;
  part.variants.forEach((v, i) => {
    const c = pose.channels[v.channel] ?? 0;
    if (c >= bv) {
      best = i;
      bv = c + 1e-9;
    }
  });
  return best;
}

function PartNode({ part, m, pose, uid }: { part: RigPart; m: Mat; pose: Pose; uid: string }) {
  const tf = matToSvg(partMatrix(part, m, pose));
  if (part.face) return <g transform={tf} dangerouslySetInnerHTML={{ __html: faceSvg(part.face, pose.channels, uid) }} />;
  const alt = part.alt && (pose.channels[part.alt.channel] ?? 0) >= (part.alt.threshold ?? 0.5);
  const v = activeVariant(part, pose);
  const fade = part.fade ? Math.max(0, Math.min(1, pose.channels[part.fade] ?? 0)) : 0;
  if (fade >= 0.999) return null;
  return (
    <g transform={tf} opacity={fade > 0.001 ? n(1 - fade) : undefined}>
      <Markup svg={part.svg} hidden={!!alt || v >= 0} />
      {part.alt ? <Markup svg={part.alt.svg} hidden={!alt} /> : null}
      {part.variants?.map((p, i) => <Markup key={p.channel} svg={p.svg} hidden={i !== v} />)}
    </g>
  );
}

/** Outline pass of a limb chain: every part's ink silhouette, drawn before any of the chain's fills. */
function ChainOutline({ parts, pose }: { parts: { part: RigPart; m: Mat }[]; pose: Pose }) {
  return (
    <g>
      {parts.map(({ part, m }) => (
        <g key={part.id} transform={matToSvg(partMatrix(part, m, pose))}>
          <Markup svg={part.outline!} />
        </g>
      ))}
    </g>
  );
}

/** Thin tapered ink bones with small open joints (house overlay style). */
export function SkeletonOverlay({ rig, pose, bones, all }: { rig: Rig; pose: Pose; bones?: BoneTransforms; all?: boolean }) {
  const geo = skeletonGeometry(rig, pose, all, bones);
  return (
    <g pointerEvents="none">
      {geo.bones.map(({ id, a, b }) => {
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const w = Math.min(1.6, len * 0.08);
        const nx = (-(b.y - a.y) / len) * w;
        const ny = ((b.x - a.x) / len) * w;
        return <polygon key={id} points={`${n(a.x + nx)},${n(a.y + ny)} ${n(b.x)},${n(b.y)} ${n(a.x - nx)},${n(a.y - ny)}`} fill={INK} />;
      })}
      {geo.joints.map(({ id, p }) => (
        <circle key={id} cx={n(p.x)} cy={n(p.y)} r={2.1} fill={PAPER} stroke={INK} strokeWidth={0.9} />
      ))}
    </g>
  );
}

export interface FigureProps {
  rig: Rig;
  pose: Pose;
  bones?: boolean;
  prop?: Prop | null;
  /** Where the prop's origin goes, in character space. Default: the right hand. */
  propAt?: Vec2;
  /** Draggable effector handles (end bones such as "hand.L"). */
  handles?: BoneId[];
  onHandleDown?: (bone: BoneId, e: ReactPointerEvent<SVGCircleElement>) => void;
  /** Fixes the face's clip-path ids (one per figure on the page). Default: a React id. */
  uid?: string;
}

/** One rig in a pose, in character space. */
export function RigFigure({ rig, pose, bones, prop, propAt, handles, onHandleDown, uid }: FigureProps) {
  const own = useId();
  const faceUid = `f${(uid ?? own).replace(/[^a-zA-Z0-9]/g, "")}`;
  const bt = boneTransforms(rig, pose);
  const placed = partTransforms(rig, bt);
  const grip = prop ? (propAt ?? anchorWorld(rig, bt, rig.anchors.handR)) : null;
  const propEl =
    prop && grip ? (
      <g key="__prop" transform={`translate(${n(grip.x)} ${n(grip.y)}) scale(${n(prop.scale ?? 1)})`}>
        <Markup svg={prop.svg} />
      </g>
    ) : null;
  const items: ReactNode[] = [];
  let propDone = false;
  const chains = new Map<string, { part: RigPart; m: Mat }[]>();
  for (const pm of placed) if (pm.part.chain && pm.part.outline) chains.set(pm.part.chain, [...(chains.get(pm.part.chain) ?? []), pm]);
  const drawn = new Set<string>();
  for (const { part, m } of placed) {
    if (!propDone && part.z > PROP_Z && propEl) {
      items.push(propEl);
      propDone = true;
    }
    if (part.chain && part.outline && !drawn.has(part.chain)) {
      drawn.add(part.chain);
      items.push(<ChainOutline key={`${part.chain}.ink`} parts={chains.get(part.chain)!} pose={pose} />);
    }
    items.push(<PartNode key={part.id} part={part} m={m} pose={pose} uid={faceUid} />);
  }
  if (!propDone && propEl) items.push(propEl);
  return (
    <g>
      {bones ? <g opacity={0.45}>{items}</g> : items}
      {bones ? <SkeletonOverlay rig={rig} pose={pose} bones={bt} /> : null}
      {handles?.map((h) => {
        if (!bt[h]) return null;
        const p = apply(bt[h], rig.joints[h]);
        return (
          <circle
            key={`handle-${h}`}
            cx={n(p.x)}
            cy={n(p.y)}
            r={6.5}
            fill="transparent"
            stroke={INK}
            strokeWidth={0.8}
            style={{ cursor: "grab" }}
            onPointerDown={(e) => onHandleDown?.(h, e)}
          />
        );
      })}
    </g>
  );
}

/** Default framing for a single house rig (208 units tall). */
export const RIG_VIEWBOX = "-120 -250 240 270";

export interface RigStageProps extends FigureProps {
  viewBox?: string;
  figureRef?: Ref<SVGGElement>;
  className?: string;
  ground?: boolean;
  /** Backdrop colours. */
  wall?: string;
  floor?: string;
}

/** A single rig on a plain backdrop with the floor at y = 0. */
export function RigStage({ viewBox = RIG_VIEWBOX, figureRef, className, ground = true, wall = "#EFE9DC", floor = "#E3DAC8", ...fig }: RigStageProps) {
  const [x, y, w, h] = viewBox.split(/\s+/).map(Number);
  return (
    <svg viewBox={viewBox} className={className} style={{ width: "100%", height: "100%", display: "block", touchAction: "none" }}>
      <rect x={x} y={y} width={w} height={h} fill={wall} />
      {ground ? <rect x={x} y={-8} width={w} height={y + h + 8} fill={floor} /> : null}
      {ground ? <ellipse cx={0} cy={0} rx={26} ry={4.2} fill={INK} opacity={0.1} /> : null}
      <g ref={figureRef}>
        <RigFigure {...fig} />
      </g>
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Scenes                                                              */
/* ------------------------------------------------------------------ */

export interface SceneStageProps {
  scene: Scene;
  rigs: Record<string, Rig>;
  t: number;
  bones?: boolean;
  className?: string;
  /** Precomputed frame (skips evaluation). */
  frame?: SceneFrame;
  /** Hide the kinetic caption. */
  noCaption?: boolean;
  /** Planes not drawn (ids from scenePlanes: sky, far, mid, wall, floor, cast, front, light, captions, finish). */
  hiddenPlanes?: string[];
  /** Planes drawn faintly (about 15% opacity), to show what is on the others. */
  dimPlanes?: string[];
  /** One absolutely positioned <svg data-plane="<id>"> per plane, back to front, in a positioned wrapper. */
  split?: boolean;
  /**
   * The picked set piece or actor, marked on screen with a thin butter outline and a name tag (it
   * follows the camera). A plane without a piece gets no box (dim the other planes for that).
   * Editing aid only: leave it off for export.
   */
  highlight?: { plane: string; piece?: string };
  /** The tag's text for `highlight` (default: the piece's own label, else its id). */
  highlightLabel?: string;
  /** Skip the paper grain (thumbnails). */
  noGrain?: boolean;
  /**
   * Live playback: the same picture as the single SVG, drawn as stacked sheets (like `split`) so the
   * browser composites the blends, the fore-row blur and the finish on the GPU instead of
   * re-rasterising them inside one SVG every frame. Use for the player; leave off for export.
   */
  live?: boolean;
  /** "wide" keeps the wide framing (no cuts to medium or close), e.g. for the depth view. Default "auto". */
  shot?: "auto" | "wide";
}

/** A front piece moved aside for the cast (the engine's PieceFit): its outer group gets the transform. */
function fitPieces(svg: string, fits: PieceFit[]): string {
  let out = svg;
  for (const f of fits) {
    const pid = String(f.id).replace(/[^A-Za-z0-9_.:-]/g, "-");
    const tf = `translate(${n(f.dx)} ${n(f.dy)}) translate(${n(f.ox)} ${n(f.oy)}) scale(${n(f.scale)}) translate(${n(-f.ox)} ${n(-f.oy)})`;
    out = out.replace(`<g data-piece="${pid}">`, `<g data-piece="${pid}" transform="${tf}"${f.hidden ? ' display="none"' : ""}>`);
  }
  return out;
}

const LayerMarkup = memo(function LayerMarkup({ svg }: { svg: string }) {
  return <g dangerouslySetInnerHTML={{ __html: svg }} />;
});

function PropActor({ a, prop, filter }: { a: ActorFrame; prop: Prop; filter?: string }) {
  const s = a.scale;
  const r = a.pose.root;
  const body = (
    <g
      filter={filter}
      opacity={n(a.opacity ?? 1)}
      transform={`translate(${n(a.x + r.dx * s)} ${n(a.y + r.dy * s)}) rotate(${n(a.rotation ?? 0)}) scale(${n(s * r.sx)} ${n(s * r.sy)})`}
    >
      <Markup svg={prop.svg} />
    </g>
  );
  const puffs = smokePuffs(a, prop);
  return puffs ? (
    <g>
      {body}
      {puffs}
    </g>
  ) : (
    body
  );
}

/**
 * Smoke from a prop's top (the "break" motion's puff channels, each 0 to 1 over its life): soft
 * outlined clouds that rise, swell and fade, flat fill with a violet-leaning shadow.
 */
function smokePuffs(a: ActorFrame, prop: Prop) {
  const ch = a.pose.channels;
  const lives = [ch.puff1, ch.puff2, ch.puff3];
  if (!lives.some((u) => u !== undefined && u > 0 && u < 1)) return null;
  const s = a.scale;
  const r = a.pose.root;
  const b = prop.bounds;
  const w = b.w * s;
  const topX = a.x + (r.dx + (b.x + b.w * 0.62) * r.sx) * s;
  const topY = a.y + (r.dy + b.y * r.sy) * s;
  const out = lives.map((u, i) => {
    if (u === undefined || u <= 0 || u >= 1) return null;
    const rise = ease("outCubic", u);
    const k = Math.max(18, w * 0.11) * (0.7 + 0.6 * rise);
    const x = topX + (i - 1) * w * 0.14 + Math.sin(u * 5 + i * 2) * k * 0.25;
    const y = topY - k * 0.6 - rise * w * 0.55;
    const op = u < 0.15 ? u / 0.15 : 1 - ease("inQuad", (u - 0.15) / 0.85);
    const lobes = [
      [0, 0, 1],
      [-0.75, 0.25, 0.7],
      [0.75, 0.22, 0.75],
    ];
    return (
      <g key={i} opacity={n(op * 0.92)}>
        {lobes.map(([dx, dy, rr], j) => (
          <circle key={`o${j}`} cx={n(x + dx * k)} cy={n(y + dy * k)} r={n(rr * k + 2.6)} fill={INK} />
        ))}
        {lobes.map(([dx, dy, rr], j) => (
          <circle key={`f${j}`} cx={n(x + dx * k)} cy={n(y + dy * k)} r={n(rr * k)} fill="#ECE8F0" />
        ))}
        {lobes.map(([dx, dy, rr], j) => (
          <circle key={`s${j}`} cx={n(x + dx * k + rr * k * 0.22)} cy={n(y + dy * k + rr * k * 0.28)} r={n(rr * k * 0.62)} fill="#BFB5D3" opacity={0.75} />
        ))}
      </g>
    );
  });
  return <g data-smoke={a.id}>{out}</g>;
}

/**
 * Draw order: by feet y, prop actors carried overhead by several go just behind their first carrier,
 * a big load carried low by a crew just in front of the last of them.
 */
function drawOrder(actors: ActorFrame[]): ActorFrame[] {
  const main = actors.filter((a) => !a.hidden && !a.behind && !a.over?.length).map((a, i) => ({ a, i }));
  main.sort((p, q) => p.a.y - q.a.y || p.i - q.i);
  const out: ActorFrame[] = [];
  const placed = new Set<string>();
  for (const { a } of main) {
    for (const b of actors) if (b.behind === a.id && !b.hidden) out.push(b);
    out.push(a);
    placed.add(a.id);
    for (const b of actors) if (b.over?.length && !b.hidden && !out.includes(b) && b.over.every((id) => placed.has(id) || !actors.some((q) => q.id === id))) out.push(b);
  }
  for (const b of actors) if ((b.behind || b.over?.length) && !b.hidden && !out.includes(b)) out.push(b);
  return out;
}

/**
 * Captions v2: the chunk on screen, white uppercase words with an ink stroke; the spoken word on a
 * yellow tile tilted -1.6 degrees; the chunk pops in about its centre.
 */
function Caption({ caption }: { caption: NonNullable<SceneFrame["caption"]> }) {
  if (!caption.words.length) return null;
  const C = CAPTION_V2;
  const size = caption.size;
  const y = caption.words[0].y;
  const op = caption.words[0].opacity;
  const pop = caption.pop ?? 1;
  const k = C.popFrom + (1 - C.popFrom) * pop;
  const text = { fontFamily: C.font, fontWeight: C.weight, fontSize: size, textAnchor: "middle" as const, letterSpacing: C.letterSpacing };
  return (
    <g
      opacity={op < 1 ? n(op) : undefined}
      transform={k !== 1 ? `translate(${STAGE.width / 2} ${y - size * 0.3}) scale(${n(k)}) translate(${-STAGE.width / 2} ${-(y - size * 0.3)})` : undefined}
      pointerEvents="none"
    >
      {caption.words.map((w, i) => {
        const ww = w.w ?? 0;
        const cx = w.x + ww / 2;
        if (i === caption.on)
          return (
            <g key={i} transform={`rotate(${C.tilt} ${n(cx)} ${y})`}>
              <rect x={n(w.x - 4)} y={n(y - size * 0.86 + 7)} width={n(ww + 8)} height={n(size * 1.14)} rx={18} fill={C.ink} opacity={0.45} />
              <rect x={n(w.x - 4)} y={n(y - size * 0.86)} width={n(ww + 8)} height={n(size * 1.14)} rx={18} fill={C.tile} stroke={C.ink} strokeWidth={3} />
              <text x={n(cx)} y={y} {...text} fill={C.ink}>
                {w.text}
              </text>
            </g>
          );
        return (
          <g key={i}>
            <text x={n(cx)} y={y + 6} {...text} fill={C.ink} opacity={0.5} stroke={C.ink} strokeWidth={12} strokeLinejoin="round">
              {w.text}
            </text>
            <text x={n(cx)} y={y} {...text} fill="#fff" stroke={C.ink} strokeWidth={12} strokeLinejoin="round" paintOrder="stroke fill">
              {w.text}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** Accent marks: short ink strokes (zero-length strokes are dots). */
function AccentMarks({ marks }: { marks: AccentMark[] }) {
  return (
    <g fill="none" stroke={INK} strokeLinecap="round">
      {marks.map((m, i) => (
        <path
          key={i}
          d={m.strokes.map(([x1, y1, x2, y2]) => `M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}`).join("")}
          strokeWidth={n(m.width)}
          opacity={n(m.opacity)}
        />
      ))}
    </g>
  );
}

/** Wall colour of a composed set (first fill of the wall layer), for atmospheric perspective. */
function wallColour(scene: Scene): string {
  const wall = scene.layers.find((l) => l.id === "set.wall") ?? scene.layers[0];
  return wall?.svg.match(/fill="(#[0-9a-fA-F]{3,8})"/)?.[1] ?? "#EFE9DC";
}

/** Stable, document-safe id stem for a scene's filters (shared by every instance of the same scene). */
function sceneStem(scene: Scene): string {
  let h = 2166136261;
  for (let i = 0; i < scene.id.length; i++) {
    h ^= scene.id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `s${(h >>> 0).toString(36)}`;
}

const DIM = 0.15;
const HL_STROKE = 1.5;

/** Layer transform (zoom^depth about the frame centre, then the parallax offset). */
const layerTf = (o: { dx: number; dy: number; scale?: number }) =>
  `translate(${STAGE.width / 2} ${STAGE.height / 2}) scale(${n(o.scale ?? 1)}) translate(${-STAGE.width / 2} ${-STAGE.height / 2}) translate(${n(o.dx)} ${n(o.dy)})`;

const BUTTER = "#F0DC98";
const HL_TAG = { size: 22, padX: 10, h: 34, gap: 6 } as const;

/**
 * The picked thing on screen: a 1.5 px butter rounded rectangle over a hairline dark edge (reads on
 * light and dark sets), and a butter tag with its name at the top-left, flipped inside the frame when
 * it would leave it. Stage px, drawn above everything.
 */
function HighlightMark({ x, y, w, h, label }: { x: number; y: number; w: number; h: number; label?: string }) {
  const W = STAGE.width;
  const H = STAGE.height;
  const tw = label ? Math.round(label.length * HL_TAG.size * 0.58 + HL_TAG.padX * 2) : 0;
  let tx = x;
  let ty = y - HL_TAG.h - HL_TAG.gap;
  if (ty < 4) ty = y + HL_TAG.gap;
  if (ty + HL_TAG.h > H - 4) ty = H - 4 - HL_TAG.h;
  if (tx < 4) tx = Math.max(4, x + HL_TAG.gap);
  if (tx + tw > W - 4) tx = W - 4 - tw;
  const r = { x: n(x), y: n(y), width: n(w), height: n(h), rx: 10, fill: "none", vectorEffect: "non-scaling-stroke" as const };
  return (
    <g data-highlight="" pointerEvents="none">
      <rect {...r} stroke={INK} strokeOpacity={0.7} strokeWidth={HL_STROKE + 1.5} />
      <rect {...r} stroke={BUTTER} strokeWidth={HL_STROKE} />
      {label ? (
        <g data-highlight-tag="">
          <rect x={n(tx)} y={n(ty)} width={tw} height={HL_TAG.h} rx={8} fill={BUTTER} stroke={INK} strokeOpacity={0.55} strokeWidth={1} vectorEffect="non-scaling-stroke" />
          <text x={n(tx + HL_TAG.padX)} y={n(ty + HL_TAG.h / 2)} dominantBaseline="central" fontFamily="ui-sans-serif, system-ui, sans-serif" fontSize={HL_TAG.size} fontWeight={600} fill={INK}>
            {label}
          </text>
        </g>
      ) : null}
    </g>
  );
}

/** A whole scene at time t, as inline SVG in the 1920 x 1080 logical stage, drawn plane by plane. */
export function SceneStage({ scene, rigs, t, bones, className, frame: given, noCaption, hiddenPlanes, dimPlanes, split, highlight, highlightLabel, noGrain, live, shot }: SceneStageProps) {
  const layered = !!(split || live);
  const frame = given ?? evaluateScene(scene, rigs, t, { shot });
  const { camera } = frame;
  const stem = sceneStem(scene);
  const muteId = `${stem}mute`;
  const foreId = `${stem}fore`;
  const hidden = new Set(hiddenPlanes ?? []);
  const dim = new Set(dimPlanes ?? []);
  const castTf = `translate(${STAGE.width / 2} ${STAGE.height / 2}) scale(${n(camera.zoom)}) translate(${n(-camera.x)} ${n(-camera.y)})`;
  const hl = highlight;

  /* Layers by plane, back to front (stable within a plane). */
  const byPlane = new Map<StagePlane, SceneLayer[]>();
  for (const l of scene.layers) {
    const p = planeOf(l);
    byPlane.set(p, [...(byPlane.get(p) ?? []), l]);
  }
  for (const [p, ls] of byPlane) if (p !== "front" && p !== "light") byPlane.set(p, ls.filter((l) => !l.front).concat(ls.filter((l) => l.front)));
  const layerEl = (l: SceneLayer, outer = false) => {
    const off: SceneFrame["layers"][number] = frame.layers.find((o) => o.id === l.id) ?? { id: l.id, dx: 0, dy: 0 };
    const op = (off.opacity ?? 1) * (l.opacity ?? 1);
    const style: CSSProperties = {};
    // Layered: the sheet carries the blur and the blend (composited by the browser), not the group.
    if (l.blur && !outer) style.filter = `blur(${n(l.blur)}px)`;
    if (l.blend && l.blend !== "normal" && !outer) style.mixBlendMode = l.blend;
    const styled = !!style.filter || !!style.mixBlendMode;
    return (
      <g key={l.id} data-layer={l.id} transform={layerTf(off)} opacity={op < 1 ? n(op) : undefined} style={styled ? style : undefined}>
        <LayerMarkup svg={off.pieces?.length ? fitPieces(l.svg, off.pieces) : l.svg} />
      </g>
    );
  };

  const ordered = drawOrder(frame.actors);
  const backRow = frame.actors.some((a) => a.row === "back");
  const castActors = ordered.filter((a) => a.row !== "fore");
  const foreActors = ordered.filter((a) => a.row === "fore");
  const actorEl = (a: ActorFrame, filter?: string) => {
    if (a.kind === "prop") {
      const prop = scene.props?.[a.rig];
      if (!prop || (a.opacity ?? 1) <= 0) return null;
      return <PropActor key={a.id} a={a} prop={prop} filter={filter} />;
    }
    const rig = rigs[a.rig];
    if (!rig) return null;
    const prop = a.prop ? (scene.props?.[a.prop] ?? null) : null;
    const marks = frame.marks?.filter((m) => m.actor === a.id);
    return [
      <g key={a.id} transform={`translate(${n(a.x)} ${n(a.y)}) scale(${n(a.scale)})`} opacity={a.opacity === undefined || a.opacity >= 1 ? undefined : n(a.opacity)} filter={filter}>
        <RigFigure rig={rig} pose={a.pose} bones={bones} prop={prop} propAt={a.propAt} />
      </g>,
      // Accent marks sit right after their actor, so a front-row actor still covers back-row marks.
      marks?.length ? <AccentMarks key={`${a.id}.marks`} marks={marks} /> : null,
    ];
  };

  /* The picked piece or actor, in screen space (after the camera, the parallax and any front-piece fit). */
  const screenBox = (): { x: number; y: number; w: number; h: number; label?: string } | null => {
    if (!hl?.piece) return null;
    const pad = 8;
    if (hl.plane === "cast" || hl.plane === "front") {
      const b = frameBoxes(scene, rigs, frame).find((q) => q.id === hl.piece);
      if (b) return { x: b.l - pad, y: b.t - pad, w: b.r - b.l + pad * 2, h: b.b - b.t + pad * 2, label: hl.piece };
    }
    for (const l of byPlane.get(hl.plane as StagePlane) ?? []) {
      const pc = l.pieces?.find((q) => q.id === hl.piece);
      if (!pc) continue;
      const off = frame.layers.find((o) => o.id === l.id) ?? { id: l.id, dx: 0, dy: 0 };
      const fit = off.pieces?.find((f) => f.id === pc.id);
      if (fit?.hidden) return null;
      const k = fit?.scale ?? 1;
      const fx = (v: number) => (fit ? fit.dx + fit.ox + (v - fit.ox) * k : v);
      const fy = (v: number) => (fit ? fit.dy + fit.oy + (v - fit.oy) * k : v);
      const sc = off.scale ?? 1;
      const X = (v: number) => STAGE.width / 2 + sc * (v + off.dx - STAGE.width / 2);
      const Y = (v: number) => STAGE.height / 2 + sc * (v + off.dy - STAGE.height / 2);
      const x0 = X(fx(pc.x));
      const y0 = Y(fy(pc.y));
      const x1 = X(fx(pc.x + pc.w));
      const y1 = Y(fy(pc.y + pc.h));
      return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2, label: pc.label || pc.id };
    }
    return null;
  };
  const hlBox = screenBox();
  // Clipped to the frame, so the outline of a piece running off screen stays visible.
  const hlScreen = hlBox
    ? (() => {
        const l = Math.max(3, hlBox.x);
        const tp = Math.max(3, hlBox.y);
        const r = Math.min(STAGE.width - 3, hlBox.x + hlBox.w);
        const b = Math.min(STAGE.height - 3, hlBox.y + hlBox.h);
        return r - l > 4 && b - tp > 4 ? { x: l, y: tp, w: r - l, h: b - tp, label: highlightLabel ?? hlBox.label } : null;
      })()
    : null;
  const hlMark = hlScreen ? <HighlightMark {...hlScreen} /> : null;
  const fore = frame.fore ?? { dx: 0, dy: 0, scale: 1 };

  /** A sheet: one stacked <svg> in layered mode; the style (blend, blur) goes on the element. */
  type Sheet = { key: string; style?: CSSProperties; defs?: ReactNode; body: ReactNode };
  const planes: { id: StagePlane; defs?: ReactNode; body: ReactNode; sheets?: Sheet[] }[] = [];
  /** A blur in stage px, as CSS on a sheet (the wrapper is a size container). */
  const cssBlur = (px: number) => `blur(calc(${n(px)} * 100cqw / ${STAGE.width}))`;
  const sheetOf = (l: SceneLayer): Sheet => {
    const style: CSSProperties = {};
    if (l.blur) style.filter = cssBlur(l.blur);
    if (l.blend && l.blend !== "normal") style.mixBlendMode = l.blend;
    return { key: l.id, style: l.blur || style.mixBlendMode ? { ...style, willChange: "transform" } : undefined, body: layerEl(l, true) };
  };
  for (const p of PLANE_ORDER) {
    if (p === "cast") {
      planes.push({
        id: p,
        defs: backRow ? (
          <filter id={muteId} x="-10%" y="-10%" width="120%" height="120%" colorInterpolationFilters="sRGB">
            <feFlood floodColor={wallColour(scene)} floodOpacity={BACK_ROW.mute} />
            <feComposite in2="SourceAlpha" operator="in" />
            <feComposite in2="SourceGraphic" operator="over" />
          </filter>
        ) : undefined,
        body: (
          <g transform={castTf}>
            {frame.actors.map((a) =>
              a.shadow && a.shadow.opacity > 0.001 ? (
                <ellipse key={`sh-${a.id}`} cx={n(a.shadow.x)} cy={n(a.shadow.y)} rx={n(a.shadow.rx)} ry={n(a.shadow.ry)} fill={SHADOW} opacity={n(a.shadow.opacity * 1.6)} />
              ) : null,
            )}
            {castActors.map((a) => actorEl(a, a.row === "back" ? `url(#${muteId})` : undefined))}
          </g>
        ),
      });
      continue;
    }
    if (p === "front") {
      const ls = byPlane.get(p) ?? [];
      if (!ls.length && !foreActors.length) continue;
      const foreFilter = (blur: boolean) => (
        <filter id={foreId} x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
          <feFlood floodColor={SHADE} floodOpacity={FORE_ROW.tint} />
          <feComposite in2="SourceAlpha" operator="in" />
          <feComposite in2="SourceGraphic" operator="over" result="tint" />
          {blur ? <feGaussianBlur in="tint" stdDeviation={FORE_ROW.blur} /> : null}
        </filter>
      );
      const sheets: Sheet[] = [];
      if (foreActors.length)
        sheets.push({
          key: "fore",
          // Tint in the SVG (cheap), blur on the sheet (GPU).
          style: { filter: cssBlur(FORE_ROW.blur), willChange: "transform" },
          defs: foreFilter(false),
          body: (
            <g filter={`url(#${foreId})`}>
              <g transform={layerTf(fore)}>{foreActors.map((a) => actorEl(a))}</g>
            </g>
          ),
        });
      sheets.push(...ls.map(sheetOf));
      planes.push({
        id: p,
        sheets,
        defs: foreActors.length ? foreFilter(true) : undefined,
        body: (
          <>
            {foreActors.length ? (
              // Tint and blur on the plane (stage px), not per actor (character units).
              <g filter={`url(#${foreId})`}>
                <g transform={layerTf(fore)}>{foreActors.map((a) => actorEl(a))}</g>
              </g>
            ) : null}
            {ls.map((l) => layerEl(l))}
          </>
        ),
      });
      continue;
    }
    if (p === "captions") {
      if (noCaption || !frame.caption) continue;
      planes.push({ id: p, body: <Caption caption={frame.caption} /> });
      continue;
    }
    if (p === "finish") {
      if (!scene.look) continue;
      const look = scene.look;
      const sheets: Sheet[] = [{ key: "vignette", body: <g pointerEvents="none"><LayerMarkup svg={vignetteSvg(`${stem}f`, look.vignette)} /></g> }];
      if (!noGrain && look.grain > 0)
        sheets.push({ key: "grain", style: { mixBlendMode: FINISH.grainBlend, willChange: "transform" }, body: <GrainImage opacity={look.grain} blend={false} /> });
      planes.push({ id: p, sheets, body: <Finish id={stem} look={look} grain={!noGrain} /> });
      continue;
    }
    const ls = byPlane.get(p);
    if (ls?.length) planes.push({ id: p, body: <>{ls.map((l) => layerEl(l))}</>, sheets: p === "light" ? ls.map(sheetOf) : undefined });
  }

  const planeBody = (pl: (typeof planes)[number], body: ReactNode = pl.body) => (
    <g data-plane={pl.id} opacity={dim.has(pl.id) ? DIM : undefined}>
      {body}
    </g>
  );
  const visible = planes.filter((pl) => !hidden.has(pl.id));
  const bg = scene.look ? "#2B1A2E" : "#EFE9DC";
  if (layered) {
    // One <svg data-plane> per sheet; a plane may be several sheets (each light layer, the fore row,
    // each blurred front piece, vignette and grain), so blends and blurs are composited, not repainted.
    const sheet = { position: "absolute", inset: 0, width: "100%", height: "100%", display: "block" } as const;
    return (
      <div className={className} style={{ position: "relative", width: "100%", aspectRatio: `${STAGE.width} / ${STAGE.height}`, background: bg, overflow: "hidden", containerType: "inline-size", isolation: "isolate" }}>
        {visible.flatMap((pl) => {
          const sheets = pl.sheets ?? [{ key: "", defs: pl.defs, body: pl.body }];
          return sheets.map((sh) => (
            <svg key={`${pl.id}.${sh.key}`} data-plane={pl.id} data-sheet={sh.key || undefined} viewBox={`0 0 ${STAGE.width} ${STAGE.height}`} style={sh.style ? { ...sheet, ...sh.style } : sheet}>
              {sh.defs ? <defs>{sh.defs}</defs> : null}
              {planeBody(pl, sh.body)}
            </svg>
          ));
        })}
        {hlMark ? (
          <svg data-overlay="highlight" viewBox={`0 0 ${STAGE.width} ${STAGE.height}`} style={{ ...sheet, pointerEvents: "none" }}>
            {hlMark}
          </svg>
        ) : null}
      </div>
    );
  }
  return (
    <svg viewBox={`0 0 ${STAGE.width} ${STAGE.height}`} className={className} style={{ width: "100%", height: "auto", display: "block", background: bg }}>
      <defs>{visible.map((pl) => (pl.defs ? <g key={pl.id}>{pl.defs}</g> : null))}</defs>
      {visible.map((pl) => (
        <g key={pl.id}>{planeBody(pl)}</g>
      ))}
      {hlMark}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Finish: vignette and paper grain                                    */
/* ------------------------------------------------------------------ */

/** The grain image is made once per page on the client (a fixed-seed noise; see engine/look/grain). */
let grainUrl: string | null = null;
let grainBusy = false;
const grainSubs = new Set<() => void>();
function subscribeGrain(cb: () => void) {
  grainSubs.add(cb);
  if (!grainUrl && !grainBusy && typeof document !== "undefined") {
    grainBusy = true;
    setTimeout(() => {
      const cv = document.createElement("canvas");
      cv.width = STAGE.width;
      cv.height = STAGE.height;
      const ctx = cv.getContext("2d");
      if (!ctx) return;
      ctx.putImageData(new ImageData(grainPixels(STAGE.width, STAGE.height) as Uint8ClampedArray<ArrayBuffer>, STAGE.width, STAGE.height), 0, 0);
      cv.toBlob((b) => {
        if (!b) return;
        grainUrl = URL.createObjectURL(b);
        for (const f of grainSubs) f();
      });
    }, 0);
  }
  return () => {
    grainSubs.delete(cb);
  };
}

function GrainImage({ opacity, blend = true }: { opacity: number; blend?: boolean }) {
  const url = useSyncExternalStore(subscribeGrain, () => grainUrl, () => null);
  if (!url) return null;
  return (
    <image
      href={url}
      x={0}
      y={0}
      width={STAGE.width}
      height={STAGE.height}
      preserveAspectRatio="none"
      opacity={n(opacity)}
      style={blend ? { mixBlendMode: FINISH.grainBlend } : undefined}
      pointerEvents="none"
    />
  );
}

/** Vignette and grain over the finished frame (scene.look strengths). */
function Finish({ id, look, grain }: { id: string; look: NonNullable<Scene["look"]>; grain: boolean }) {
  return (
    <g pointerEvents="none">
      <LayerMarkup svg={vignetteSvg(`${id}f`, look.vignette)} />
      {grain && look.grain > 0 ? <GrainImage opacity={look.grain} /> : null}
    </g>
  );
}

/** Convenience wrapper: renders a scene when given one, otherwise a single rig in a pose. */
export default function StageView(props: ({ kind: "scene" } & SceneStageProps) | ({ kind: "rig" } & RigStageProps)) {
  if (props.kind === "scene") {
    const { kind: _kind, ...rest } = props;
    void _kind;
    return <SceneStage {...rest} />;
  }
  const { kind: _kind, ...rest } = props;
  void _kind;
  return <RigStage {...rest} />;
}
