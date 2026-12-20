import React from "react";
import { useCurrentFrame } from "remotion";
import { outExpo, inOut, tw } from "../lib/anim";

/** Word-by-word masked rise. `at` and `out` are frames in the parent's timeline. */
export const MaskText: React.FC<{
  text: string;
  at: number;
  out?: number;
  stagger?: number;
  dur?: number;
  style?: React.CSSProperties;
  wordStyle?: (i: number, word: string) => React.CSSProperties | undefined;
}> = ({ text, at, out, stagger = 3, dur = 24, style, wordStyle }) => {
  const frame = useCurrentFrame();
  const words = text.split(" ");
  return (
    <span style={{ display: "inline", ...style }}>
      {words.map((w, i) => {
        const pIn = tw(frame, at + i * stagger, at + i * stagger + dur, 0, 1, outExpo);
        const pOut = out === undefined ? 0 : tw(frame, out + i * (stagger * 0.5), out + i * (stagger * 0.5) + 14, 0, 1, inOut);
        const y = (1 - pIn) * 110 - pOut * 110;
        return (
          <span
            key={i}
            style={{
              display: "inline-block",
              overflow: "hidden",
              verticalAlign: "top",
              paddingBottom: "0.12em",
              marginBottom: "-0.12em",
              marginRight: i < words.length - 1 ? "0.26em" : 0,
            }}
          >
            <span style={{ display: "inline-block", transform: `translateY(${y}%)`, ...wordStyle?.(i, w) }}>{w}</span>
          </span>
        );
      })}
    </span>
  );
};
