import React from "react";
import { useCurrentFrame } from "remotion";
import subs from "../data/subtitles.json";
import { NARRATION_VARIANT } from "../data/constants";
import { C, FONT } from "../theme";
import { tw } from "../lib/anim";
import { f, PartId } from "../timing";
import type { SubGeo } from "../lib/layout";

type Cue = { part: string; at: number; end: number; text: string; variant?: string; onScreen?: boolean; top?: boolean };

/**
 * Burned-in narration subtitles for one part (frame is part-relative).
 * `place` (from the presenter layout) moves the caption: centred on cx, its top (ay 0) or bottom (ay 1) at y.
 */
export const Subtitles: React.FC<{ part: PartId; place?: SubGeo }> = ({ part, place }) => {
  const frame = useCurrentFrame();
  const cues = (subs.cues as Cue[]).filter((c) => c.part === part && !c.onScreen && (!c.variant || c.variant === NARRATION_VARIANT));
  const cue = cues.find((c) => frame >= f(c.at) && frame < f(c.end));
  if (!cue) return null;
  const a = f(cue.at), b = f(cue.end);
  const o = Math.min(tw(frame, a, a + 5), tw(frame, b - 5, b, 1, 0));
  const wrap: React.CSSProperties =
    place && !cue.top
      ? { position: "absolute", left: place.cx - 960, width: 1920, top: place.y, transform: `translateY(${-place.ay * 100}%)` }
      : { position: "absolute", left: 0, right: 0, ...(cue.top ? { top: 48 } : { bottom: 48 }) };
  return (
    <div style={{ ...wrap, display: "flex", justifyContent: "center", pointerEvents: "none" }}>
      <div
        style={{
          maxWidth: place && !cue.top ? place.maxW : 1240,
          padding: "10px 20px 12px",
          borderRadius: 10,
          background: "rgba(28,27,25,0.82)",
          color: C.paper,
          fontFamily: FONT,
          fontWeight: 500,
          fontSize: 30,
          lineHeight: 1.3,
          letterSpacing: "-0.005em",
          textAlign: "center",
          opacity: o,
        }}
      >
        {cue.text}
      </div>
    </div>
  );
};
