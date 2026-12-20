import React from "react";
import { Img, staticFile } from "remotion";
import art from "../data/art.json";

/**
 * Real art captured from the app (scripts: scratchpad grab.mjs/build2.py; see public/art).
 * Character SVGs share one box in the character's own units, feet at (0,0): viewBox "-90 -240 180 244".
 */
export const CH_BOX = { x: -90, y: -240, w: 180, h: 244 };

/** A character cutout placed by its feet. `s` = px per character unit (Rosa is ~207 units tall). */
export const Cut: React.FC<{ name: string; x: number; y: number; s: number; style?: React.CSSProperties }> = ({ name, x, y, s, style }) => (
  <Img
    src={staticFile(`art/cast/${name}.svg`)}
    style={{ position: "absolute", left: x + CH_BOX.x * s, top: y + CH_BOX.y * s, width: CH_BOX.w * s, height: CH_BOX.h * s, ...style }}
  />
);

type PropName = keyof typeof art.props;
/** A prop cutout fitted inside a w x h box, bottom-centred. */
export const PropArt: React.FC<{ name: PropName; w: number; h: number; style?: React.CSSProperties }> = ({ name, w, h, style }) => {
  const [, , vw, vh] = art.props[name];
  const k = Math.min(w / vw, h / vh);
  return (
    <Img
      src={staticFile(`art/cast/${name}.svg`)}
      style={{ position: "absolute", left: (w - vw * k) / 2, top: h - vh * k, width: vw * k, height: vh * k, ...style }}
    />
  );
};

/** A full-frame image (scene background, plane, staging overlay) scaled into a w x h box. */
export const Frame: React.FC<{ src: string; w: number; h: number; style?: React.CSSProperties }> = ({ src, w, h, style }) => (
  <Img src={staticFile(src)} style={{ position: "absolute", left: 0, top: 0, width: w, height: h, ...style }} />
);

export const STAGE = art.stage as Record<string, { f: string; x: number; y: number; w: number }[]>;
export const ROSA_PARTS = art.parts as string[];
export const ROSA_PIECES = art.pieces as { name: string; ids: number[]; box: [number, number, number, number] }[];
