/**
 * Presenter layout. Every moment of the film is one of a few MODES, each a target geometry for
 *  - the CONTENT layer: the part's full 1920x1080 frame, scaled into a rounded paper card (or left full frame);
 *  - the PRESENTER layer: the cutout take, placed by its bbox (head at a fixed screen line, sized by height);
 *  - the SUBTITLES: where the caption sits so it never covers the face and stays under the content.
 * A schedule (src/data/presenter.ts) moves between modes; each move interpolates every number of the geometry
 * under one inOut (bezier 0.65,0,0.35,1) progress, so card corners, shadow, scale and position travel together.
 * Pure (no React), so scripts can sample it.
 */
import { inOut, lerp } from "./anim";

export type Box = { x: number; y: number; w: number; h: number };
export type BBox = Box;

/** Source frame of the stand-in silhouette (and the default take framing): 1920x1080, person centred. */
export const STAND_IN_BBOX: BBox = { x: 600, y: 150, w: 720, h: 930 };

export type ContentGeo = { x: number; y: number; s: number; r: number; card: number; o: number };
export type PresenterSpec = {
  /** Clip box on screen (rounded); a free cutout uses the whole frame. */
  box: Box;
  r: number;
  /** 0 = free cutout standing on the page, 1 = framed in a paper card. */
  card: number;
  /** Screen x of the bbox's horizontal centre. */
  cx: number;
  /** Screen y of the bbox top (the top of the head). */
  top: number;
  /** Screen height that the top `vis` of the bbox fills, measured from `top` (so chest-up = vis ~0.55-0.7). */
  span: number;
  vis: number;
  o: number;
};
export type SubGeo = { cx: number; y: number; ay: number; maxW: number };
export type ModeGeo = { content: ContentGeo; presenter: PresenterSpec; sub: SubGeo };

const FULL: Box = { x: 0, y: 0, w: 1920, h: 1080 };
const CONTENT_FULL: ContentGeo = { x: 0, y: 0, s: 1, r: 0, card: 0, o: 1 };
const SUB_DEFAULT: SubGeo = { cx: 960, y: 1032, ay: 1, maxW: 1240 };

/** Split: the content card, 62% wide, on the left; the caption centred under it. */
export const SPLIT_CARD = { x: 64, y: 168, s: 0.62 };
const splitW = 1920 * SPLIT_CARD.s, splitH = 1080 * SPLIT_CARD.s;
/** Inset (dense frames, e.g. the two ledgers): the content card at 80%, a presenter card in the right column. */
export const INSET_CARD = { x: 44, y: 48, s: 0.8 };
const insetW = 1920 * INSET_CARD.s, insetH = 1080 * INSET_CARD.s;

const card = (b: Box, headroom = 30, vis = 0.52): PresenterSpec => ({
  box: b, r: 18, card: 1, cx: b.x + b.w / 2, top: b.y + headroom, span: b.h - headroom, vis, o: 1,
});

/** Pip corners. The walkthrough one lives in the left margin beside the browser window (window x >= 246 even mid-push). */
export const PIP_BR: Box = { x: 1920 - 36 - 240, y: 1080 - 36 - 300, w: 240, h: 300 };
export const PIP_WALK: Box = { x: 30, y: 1080 - 40 - 280, w: 196, h: 280 };
export const PIP_INSET: Box = { x: INSET_CARD.x + insetW + 28, y: INSET_CARD.y + insetH - 340, w: 1920 - (INSET_CARD.x + insetW + 28) - 36, h: 340 };

export const MODES = {
  /** Presenter large and centred, chest-up ~80% of the frame; content hidden (waiting, small, where split puts it). */
  host: {
    content: { x: SPLIT_CARD.x + splitW * 0.04, y: SPLIT_CARD.y + splitH * 0.04, s: SPLIT_CARD.s * 0.92, r: 18, card: 1, o: 0 },
    presenter: { box: FULL, r: 0, card: 0, cx: 960, top: 120, span: 960, vis: 0.78, o: 1 },
    sub: SUB_DEFAULT,
  },
  /** Content card on the left, presenter cutout large in the right third, cut by the bottom edge. */
  split: {
    content: { ...SPLIT_CARD, r: 18, card: 1, o: 1 },
    presenter: { box: FULL, r: 0, card: 0, cx: 1640, top: 196, span: 884, vis: 0.95, o: 1 },
    sub: { cx: SPLIT_CARD.x + splitW / 2, y: SPLIT_CARD.y + splitH + 26, ay: 0, maxW: splitW - 40 },
  },
  /** Split, presenter in a card instead of a free cutout (kept for comparison). */
  splitCard: {
    content: { ...SPLIT_CARD, r: 18, card: 1, o: 1 },
    presenter: card({ x: SPLIT_CARD.x + splitW + 40, y: SPLIT_CARD.y, w: 1920 - (SPLIT_CARD.x + splitW + 40) - 64, h: splitH }, 48, 0.8),
    sub: { cx: SPLIT_CARD.x + splitW / 2, y: SPLIT_CARD.y + splitH + 26, ay: 0, maxW: splitW - 40 },
  },
  /** Content full frame, presenter small in a card, bottom right. */
  pip: { content: CONTENT_FULL, presenter: card(PIP_BR), sub: SUB_DEFAULT },
  /** Walkthrough: presenter card in the left margin, bottom-left, clear of the window, its title and the caption. */
  pipWalk: { content: CONTENT_FULL, presenter: card(PIP_WALK, 26, 0.5), sub: SUB_DEFAULT },
  /** Dense frames: content at 80% in a card, presenter card in the right column, caption under the content. */
  inset: {
    content: { ...INSET_CARD, r: 16, card: 1, o: 1 },
    presenter: card(PIP_INSET),
    sub: { cx: INSET_CARD.x + insetW / 2, y: INSET_CARD.y + insetH + 22, ay: 0, maxW: insetW - 60 },
  },
  /** End card: the page slides left (no card: the end card is plain page) so the logo sits beside the presenter. */
  end: {
    content: { x: -280, y: 0, s: 1, r: 0, card: 0, o: 1 },
    presenter: { box: FULL, r: 0, card: 0, cx: 1440, top: 196, span: 884, vis: 0.95, o: 1 },
    sub: { cx: 680, y: 1032, ay: 1, maxW: 1000 },
  },
  /** Content only; the presenter fades where it was. */
  off: { content: CONTENT_FULL, presenter: { box: FULL, r: 0, card: 0, cx: 1640, top: 196, span: 884, vis: 0.95, o: 0 }, sub: SUB_DEFAULT },
} satisfies Record<string, ModeGeo>;
export type Mode = keyof typeof MODES;

export type Cue = {
  at: number;
  mode: Mode;
  dur?: number;
  /** Jump the content to its target at the move's start. Only where the content is blank at that frame (a part that
   * opens on an empty page), so a part that only shows in a later mode does not flash while the presenter moves. */
  snapContent?: boolean;
};
export const DEFAULT_DUR = 1.0;

const lerpBox = (a: Box, b: Box, p: number): Box => ({ x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p), w: lerp(a.w, b.w, p), h: lerp(a.h, b.h, p) });
const lerpObj = <T extends Record<string, number>>(a: T, b: T, p: number) =>
  Object.fromEntries(Object.keys(a).map((k) => [k, lerp(a[k], b[k], p)])) as T;

/** Geometry of a mode; "off" keeps the presenter where its neighbour had it, faded, sinking a little. */
const geo = (m: Mode, neighbour: Mode | null): ModeGeo => {
  if (m !== "off" || !neighbour || neighbour === "off") return MODES[m];
  const n = MODES[neighbour].presenter;
  return { ...MODES.off, presenter: { ...n, top: n.top + 28, o: 0 } };
};

/** Things that appear (opacity, a card's paper) arrive late in a move; things that leave go early. */
const fadeMix = (a: number, b: number, p: number) =>
  lerp(a, b, b > a ? Math.max(0, Math.min(1, (p - 0.4) / 0.6)) : Math.max(0, Math.min(1, p / 0.6)));

const mixGeo = (a: ModeGeo, b: ModeGeo, p: number): ModeGeo => {
  const pa = a.presenter, pb = b.presenter;
  return {
    content: { ...lerpObj(a.content, b.content, p), o: fadeMix(a.content.o, b.content.o, p), card: fadeMix(a.content.card, b.content.card, p) },
    presenter: {
      ...lerpObj({ r: pa.r, cx: pa.cx, top: pa.top, span: pa.span, vis: pa.vis }, { r: pb.r, cx: pb.cx, top: pb.top, span: pb.span, vis: pb.vis }, p),
      card: fadeMix(pa.card, pb.card, p),
      o: fadeMix(pa.o, pb.o, p),
      box: lerpBox(pa.box, pb.box, p),
    },
    sub: lerpObj(a.sub, b.sub, p),
  };
};

/** The layout at absolute time t (seconds). */
export const layoutAt = (schedule: Cue[], t: number): ModeGeo & { mode: Mode; moving: boolean } => {
  let i = 0;
  while (i + 1 < schedule.length && schedule[i + 1].at <= t) i++;
  const cur = schedule[i];
  const prev = i > 0 ? schedule[i - 1] : null;
  const dur = cur.dur ?? DEFAULT_DUR;
  if (!prev || t >= cur.at + dur) return { ...geo(cur.mode, prev?.mode ?? schedule[i + 1]?.mode ?? null), mode: cur.mode, moving: false };
  const p = inOut(Math.max(0, Math.min(1, (t - cur.at) / dur)));
  const g = mixGeo(geo(prev.mode, cur.mode), geo(cur.mode, prev.mode), p);
  if (cur.snapContent) g.content = geo(cur.mode, prev.mode).content;
  return { ...g, mode: cur.mode, moving: true };
};

/**
 * Where the take's 1920x1080 source frame goes on screen, from the presenter geometry and the take's bbox:
 * the top `vis` of the bbox fills `span` px below `top`, centred on `cx`.
 */
export const placeTake = (p: PresenterSpec, bbox: BBox, srcW = 1920, srcH = 1080) => {
  const k = p.span / (bbox.h * p.vis);
  const left = p.cx - (bbox.x + bbox.w / 2) * k;
  const top = p.top - bbox.y * k;
  return { left, top, w: srcW * k, h: srcH * k, k };
};
