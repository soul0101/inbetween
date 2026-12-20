import React from "react";
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from "remotion";
import { rnd } from "../lib/anim";

/** Paper grain over everything, re-seeded every 2 frames like film grain. */
export const Grain: React.FC<{ opacity?: number }> = ({ opacity = 0.16 }) => {
  const frame = useCurrentFrame();
  const k = Math.floor(frame / 2);
  const x = Math.floor(rnd(k) * 512);
  const y = Math.floor(rnd(k + 99) * 512);
  return (
    <AbsoluteFill style={{ pointerEvents: "none", mixBlendMode: "overlay", opacity }}>
      <div
        style={{
          position: "absolute",
          inset: -512,
          backgroundImage: `url(${staticFile("grain.png")})`,
          backgroundSize: "512px 512px",
          transform: `translate(${x}px, ${y}px)`,
        }}
      />
      {/* keep the asset in the bundle */}
      <Img src={staticFile("grain.png")} style={{ display: "none" }} />
    </AbsoluteFill>
  );
};
