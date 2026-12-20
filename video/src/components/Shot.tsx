import React from "react";
import { AbsoluteFill, Sequence, useCurrentFrame } from "remotion";
import { inOut, outExpo, tw } from "../lib/anim";

/** A shot with a short push-in entrance and push-out exit. `from`/`dur` in frames. */
export const Shot: React.FC<{ from: number; dur: number; enter?: number; exit?: number; children: React.ReactNode; name?: string; dir?: 1 | -1 }> = ({
  from, dur, enter = 14, exit = 10, children, name, dir = 1,
}) => (
  <Sequence from={from} durationInFrames={dur} name={name}>
    <ShotInner dur={dur} enter={enter} exit={exit} dir={dir}>
      {children}
    </ShotInner>
  </Sequence>
);

const ShotInner: React.FC<{ dur: number; enter: number; exit: number; children: React.ReactNode; dir: 1 | -1 }> = ({ dur, enter, exit, children, dir }) => {
  const frame = useCurrentFrame();
  const i = enter ? tw(frame, 0, enter, 0, 1, outExpo) : 1;
  const o = exit ? tw(frame, dur - exit, dur, 0, 1, inOut) : 0;
  const y = (1 - i) * 48 * dir - o * 48 * dir;
  const s = 1 + (1 - i) * 0.02 - o * 0.015;
  return (
    <AbsoluteFill style={{ opacity: Math.min(i, 1 - o), transform: `translateY(${y}px) scale(${s})` }}>{children}</AbsoluteFill>
  );
};

export const Card: React.FC<{ style?: React.CSSProperties; children?: React.ReactNode }> = ({ style, children }) => (
  <div
    style={{
      position: "absolute",
      background: "#FFFDF8",
      border: "1px solid #E4DCCD",
      borderRadius: 16,
      boxShadow: "0 1px 0 rgba(28,27,25,0.04), 0 24px 48px -24px rgba(28,27,25,0.22)",
      ...style,
    }}
  >
    {children}
  </div>
);
