import React from "react";
import { AbsoluteFill, OffthreadVideo, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Audio } from "@remotion/media";
import me from "../data/me.json";
import { PRESENTER } from "../data/presenter";
import { BBox, ContentGeo, layoutAt, MODES, placeTake, STAND_IN_BBOX } from "../lib/layout";
import { FPS } from "../lib/anim";
import { C } from "../theme";
import { f, PARTS, PartId, SPEECH_END, TAKE_TRIM } from "../timing";

type Take = { video: boolean; audio: boolean; meta: { w: number; h: number; bbox: BBox; duration: number } | null };
const TAKES = me as Record<PartId, Take>;
const PART_IDS = Object.keys(PARTS) as PartId[];

/** The current layout, sampled at the absolute frame. */
export const useLayout = (offsetFrames = 0) => layoutAt(PRESENTER, (useCurrentFrame() + offsetFrames) / FPS);

/** Flat stand-in for a take: an upper-body silhouette in source pixels (1920x1080), ink at 12%. */
const StandIn: React.FC = () => (
  <svg viewBox="0 0 1920 1080" width="100%" height="100%" style={{ display: "block" }}>
    <g fill={C.ink} opacity={0.12}>
      <ellipse cx={960} cy={290} rx={112} ry={140} />
      <path d="M905 395 L905 468 C905 498 862 506 792 521 C702 541 642 582 626 662 L600 1080 L1320 1080 L1294 662 C1278 582 1218 541 1128 521 C1058 506 1015 498 1015 468 L1015 395 Z" />
    </g>
  </svg>
);

/** One part's take, placed by the shared layout (frame is part-relative inside its Sequence). */
const TakeLayer: React.FC<{ part: PartId; standIn: boolean }> = ({ part, standIn }) => {
  const L = useLayout(f(PARTS[part].start));
  const take = TAKES[part];
  const real = !standIn && take.video && take.meta;
  const bbox = real ? take.meta!.bbox : STAND_IN_BBOX;
  const srcW = real ? take.meta!.w : 1920, srcH = real ? take.meta!.h : 1080;
  const p = L.presenter;
  if (p.o <= 0.001) return null;
  const at = placeTake(p, bbox, srcW, srcH);
  const cut = 1 - p.card;
  return (
    <AbsoluteFill style={{ opacity: p.o, pointerEvents: "none" }}>
      <div
        style={{
          position: "absolute",
          left: p.box.x,
          top: p.box.y,
          width: p.box.w,
          height: p.box.h,
          borderRadius: p.r,
          overflow: "hidden",
          background: `rgba(255,253,248,${p.card})`,
          boxShadow: `0 1px 0 rgba(28,27,25,${0.04 * p.card}), 0 18px 44px -14px rgba(28,27,25,${0.22 * p.card}), inset 0 0 0 1px rgba(28,27,25,${0.07 * p.card})`,
        }}
      >
        <div
          style={{
            position: "absolute",
            left: at.left - p.box.x,
            top: at.top - p.box.y,
            width: at.w,
            height: at.h,
            filter: real && cut > 0.01 ? `drop-shadow(0 18px 28px rgba(28,27,25,${0.12 * cut}))` : undefined,
          }}
        >
          {real ? (
            <OffthreadVideo src={staticFile(`me/${part}.webm`)} trimBefore={f(TAKE_TRIM[part])} transparent muted style={{ width: "100%", height: "100%", display: "block" }} />
          ) : (
            <StandIn />
          )}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Each part's take plays in its own Sequence (t=0 = part start). If the presenter is leaving (a move to "off" that
 * starts at the part's end), the take keeps playing until the move is done, so the fade uses the same take.
 */
const takeWindow = (part: PartId) => {
  const { start, dur } = PARTS[part];
  const end = start + dur;
  const leaving = PRESENTER.find((c) => c.mode === "off" && Math.abs(c.at - end) < 0.05);
  let tail = leaving ? leaving.dur ?? 1 : 0;
  const meta = TAKES[part].meta;
  if (TAKES[part].video && meta) tail = Math.min(tail, Math.max(0, meta.duration - TAKE_TRIM[part] - dur));
  return { from: f(start), dur: f(dur + tail) };
};

/** The voice plays from the part start to just after its speech ends (breaths and clicks after it are not heard). */
const voiceFrames = (part: PartId) => Math.min(f(PARTS[part].dur), f(SPEECH_END[part] + 0.45));
/** 2-frame fades at both ends, so a cut never clicks. */
const voiceGain = (part: PartId, fr: number) => Math.min(1, fr / 2, Math.max(0, (voiceFrames(part) - 1 - fr) / 2));

export const PresenterLayer: React.FC<{ standIn?: boolean }> = ({ standIn = false }) => (
  <>
    {PART_IDS.map((part) => {
      const w = takeWindow(part);
      return (
        <Sequence key={part} from={w.from} durationInFrames={w.dur} name={`Presenter ${part}`} layout="none">
          <TakeLayer part={part} standIn={standIn} />
        </Sequence>
      );
    })}
    {PART_IDS.filter((p) => TAKES[p].audio).map((part) => (
      <Sequence key={`a-${part}`} from={f(PARTS[part].start)} durationInFrames={voiceFrames(part)} name={`Voice ${part}`} layout="none">
        <Audio src={staticFile(`me/${part}.wav`)} trimBefore={f(TAKE_TRIM[part])} volume={(fr) => voiceGain(part, fr)} />
      </Sequence>
    ))}
  </>
);

/** The content layer: the part's 1920x1080 frame, scaled into a rounded paper card by the layout. */
export const ContentFrame: React.FC<{ children: React.ReactNode; show?: boolean }> = ({ children, show = false }) => {
  const layout = useLayout();
  // "show" (the live-presented cut): no presenter, so the content is always full frame
  const c: ContentGeo = show ? MODES.off.content : layout.content;
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <div
        style={{
          position: "absolute",
          left: c.x,
          top: c.y,
          width: 1920 * c.s,
          height: 1080 * c.s,
          borderRadius: c.r,
          overflow: "hidden",
          opacity: c.o,
          boxShadow: `0 1px 0 rgba(28,27,25,${0.04 * c.card}), 0 30px 70px -28px rgba(28,27,25,${0.26 * c.card})`,
        }}
      >
        <div style={{ position: "absolute", left: 0, top: 0, width: 1920, height: 1080, transform: `scale(${c.s})`, transformOrigin: "0 0" }}>
          {children}
        </div>
        <div style={{ position: "absolute", inset: 0, borderRadius: c.r, boxShadow: `inset 0 0 0 1px rgba(28,27,25,${0.08 * c.card})`, pointerEvents: "none" }} />
      </div>
    </AbsoluteFill>
  );
};
