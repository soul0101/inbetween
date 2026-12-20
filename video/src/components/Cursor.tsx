import React from "react";
import { C } from "../theme";
import { tw } from "../lib/anim";

/** Pointer with a soft highlight and click ripple. `clickAge` = frames since the last click (or large). */
export const Cursor: React.FC<{ x: number; y: number; clickAge: number; arrow?: boolean; scale?: number; opacity?: number }> = ({
  x, y, clickAge, arrow = true, scale = 1, opacity = 1,
}) => {
  const press = clickAge < 10 ? 1 - Math.abs(clickAge - 4) / 6 : 0;
  const ripple = tw(clickAge, 0, 18);
  return (
    <div style={{ position: "absolute", left: x, top: y, width: 0, height: 0, opacity, transform: `scale(${scale})` }}>
      <div
        style={{
          position: "absolute", left: -28, top: -28, width: 56, height: 56, borderRadius: 28,
          background: "rgba(240,220,152,0.55)", transform: `scale(${1 - press * 0.25})`,
        }}
      />
      {clickAge < 18 ? (
        <div
          style={{
            position: "absolute", left: -28, top: -28, width: 56, height: 56, borderRadius: 28,
            border: `2px solid ${C.ink}`, opacity: (1 - ripple) * 0.5, transform: `scale(${0.6 + ripple * 0.9})`,
          }}
        />
      ) : null}
      {arrow ? (
        <svg width={28} height={34} viewBox="0 0 28 34" style={{ position: "absolute", left: -3, top: -2, transform: `scale(${1 - press * 0.12})`, transformOrigin: "3px 2px" }}>
          <path d="M3 2 L3 27 L9.5 21 L14 31 L18.5 29 L14 19.5 L23 19.5 Z" fill={C.ink} stroke={C.paper} strokeWidth={2} strokeLinejoin="round" />
        </svg>
      ) : null}
    </div>
  );
};
