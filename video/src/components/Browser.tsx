import React from "react";
import { Img, staticFile } from "remotion";
import { C, MONO, shadowLg } from "../theme";
import { inOut, lerp } from "../lib/anim";

export const BROWSER_BAR = 48;

/** A quiet browser window showing a cropped dashboard capture. Geometry is in screen px; the image fills the width. */
export const Browser: React.FC<{ x: number; y: number; w: number; url: string; src: string; srcW: number; srcH: number; children?: React.ReactNode; style?: React.CSSProperties }> = ({
  x, y, w, url, src, srcW, srcH, children, style,
}) => {
  const h = (srcH / srcW) * w;
  return (
    <div style={{ position: "absolute", left: x, top: y, width: w, height: h + BROWSER_BAR, borderRadius: 14, overflow: "hidden", background: "#FFFFFF", border: `1px solid ${C.line2}`, boxShadow: shadowLg, ...style }}>
      <div style={{ position: "relative", height: BROWSER_BAR, background: C.well, borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center", gap: 8, paddingLeft: 18 }}>
        {[0, 1, 2].map((i) => <div key={i} style={{ width: 12, height: 12, borderRadius: 6, background: C.line2 }} />)}
        <div style={{ position: "absolute", left: "50%", top: 9, transform: "translateX(-50%)", height: 30, padding: "0 22px", borderRadius: 8, background: C.paper, border: `1px solid ${C.line}`, display: "flex", alignItems: "center", fontFamily: MONO, fontSize: 18, color: C.ink2, whiteSpace: "nowrap" }}>
          {url}
        </div>
      </div>
      <div style={{ position: "relative", width: w, height: h }}>
        <Img src={staticFile(src)} style={{ position: "absolute", inset: 0, width: w, height: h }} />
        {children}
      </div>
    </div>
  );
};

/**
 * A calm camera over a screen-space rectangle (same rules as src/lib/camera.ts): one eased move at a time,
 * a move interpolates the focus point and 1/zoom under the same inOut progress, still between moves,
 * and the frame never leaves `bounds`. Keys: { at, dur, fx, fy, z } in frames and screen px.
 */
export type ScreenCam = { fx: number; fy: number; z: number };
export type ScreenKey = ScreenCam & { at: number; dur: number };
export const camTrack = (keys: ScreenKey[], t: number, bounds: { x: number; y: number; w: number; h: number }): ScreenCam => {
  const clamp = (c: ScreenCam): ScreenCam => {
    if (c.z <= 1.0001) return c;
    const ax = (lo: number, hi: number, half: number, v: number) => Math.max(lo + half / c.z, Math.min(hi - half / c.z, v));
    return { z: c.z, fx: ax(bounds.x, bounds.x + bounds.w, 960, c.fx), fy: ax(bounds.y, bounds.y + bounds.h, 540, c.fy) };
  };
  let cur = clamp(keys[0]);
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i];
    if (t <= k.at) break;
    const next = clamp(k);
    if (t >= k.at + k.dur) { cur = next; continue; }
    const p = inOut((t - k.at) / k.dur);
    const w = lerp(1 / cur.z, 1 / next.z, p);
    return { fx: lerp(cur.fx, next.fx, p), fy: lerp(cur.fy, next.fy, p), z: 1 / w };
  }
  return cur;
};
export const camApply = (c: ScreenCam, x: number, y: number): [number, number] => [960 + (x - c.fx) * c.z, 540 + (y - c.fy) * c.z];
export const camStyle = (c: ScreenCam): React.CSSProperties => ({ transform: `translate(${960 - c.fx * c.z}px, ${540 - c.fy * c.z}px) scale(${c.z})`, transformOrigin: "0 0" });
