import React from "react";
import { AbsoluteFill, Sequence, useCurrentFrame } from "remotion";
import { C, FONT, MONO } from "../theme";
import { inOut, outExpo, rnd, spr, sprSoft, track, tw, lerp, money } from "../lib/anim";
import { BEATS, f, PARTS } from "../timing";
import { Card, Shot } from "../components/Shot";
import { Cut, Frame, ROSA_PARTS, ROSA_PIECES } from "../components/Art";
import { Cursor } from "../components/Cursor";
import { PaperCut, PaperWorld } from "../components/Wow";
import { Subtitles } from "../components/Subtitles";
import { AI_GEN_COST, STUDIO_QUOTE } from "../data/constants";

const B = BEATS.pain;
const label: React.CSSProperties = { fontFamily: MONO, fontSize: 18, letterSpacing: "0.06em", textTransform: "uppercase", color: C.ink3 };

/* ---------- (a) the animator's desk: keyframes added one by one ---------- */

const Roll: React.FC<{ values: string[]; at: number[]; style?: React.CSSProperties }> = ({ values, at, style }) => {
  const frame = useCurrentFrame();
  let idx = 0;
  at.forEach((a, i) => { if (frame >= a) idx = i; });
  const p = tw(frame, at[idx], at[idx] + 12, 0, 1, outExpo);
  return (
    <span style={{ display: "inline-block", overflow: "hidden", height: "1.15em", verticalAlign: "top", position: "relative", ...style }}>
      <span style={{ display: "block", transform: `translateY(${(1 - p) * 100}%)` }}>{values[idx]}</span>
      {idx > 0 && p < 1 ? (
        <span style={{ position: "absolute", top: 0, left: 0, transform: `translateY(${-p * 100}%)` }}>{values[idx - 1]}</span>
      ) : null}
    </span>
  );
};

const CV = { x: 408, y: 56, w: 1104, h: 621 };
const TL = { x: 408, y: 700, w: 1104, h: 236, labelW: 132, rulerH: 44, rowH: 42 };
const TL_AREA = TL.w - TL.labelW - 40;
const TL_TRACKS = ["arm.R", "arm.L", "head", "body"];
const POSES = ["rosa_pose0", "rosa_pose1", "rosa_pose2", "rosa_pose4", "rosa_pose5", "rosa_pose3"];
// keyframes land quickly: the desk only has the first line ("Animation is slow, expensive and skilled work.", 3.3 s)
const KEYS = [8, 24, 40, 56, 72, 88];
const KEY_X = [0.06, 0.2, 0.34, 0.48, 0.62, 0.78];
const KEY_TRACKS = [[0, 1, 2, 3], [0], [0, 2], [0, 3], [0, 2], [0, 1, 2]];

const poseAt = (frame: number) => KEYS.filter((k) => frame >= k).length - 1;

const Desk: React.FC<{ dur: number }> = ({ dur }) => {
  const frame = useCurrentFrame();
  const idx = Math.max(0, poseAt(frame));
  const age = idx >= 0 && frame >= KEYS[0] ? frame - KEYS[Math.max(0, poseAt(frame))] : 99;
  const jerk = age < 6 ? 1 - age / 6 : 0;
  const s = (CV.h * 0.82) / 207;
  const fx = CV.w * 0.42, fy = CV.h * 0.93;
  // playhead glides to the next key just before it lands
  const headKeys = [{ at: 0, v: 0.01 }];
  KEYS.forEach((k, i) => { headKeys.push({ at: k - 14, v: headKeys[headKeys.length - 1].v }); headKeys.push({ at: k - 2, v: KEY_X[i] }); });
  const head = track(frame, headKeys);
  const zoom = 1 + tw(frame, 0, dur, 0, 0.03, (t) => t);
  const days = ["Day 1", "Day 2", "Day 3", "Day 4"];
  // the very first frame is already mid-build: the cards are nearly in and the bakery is assembling from its planes
  const cIn = sprSoft(frame + 14, 0);
  const hx = TL.x + TL.labelW + head * TL_AREA;
  const lastKey = KEYS.filter((k) => frame >= k).pop() ?? -99;
  const ghost: React.CSSProperties = { filter: "grayscale(1) sepia(1) hue-rotate(170deg) saturate(1.6)", mixBlendMode: "multiply" };
  return (
    <AbsoluteFill style={{ transform: `scale(${zoom})` }}>
      <div style={{ position: "absolute", left: 96, top: 64 }}>
        <Roll values={days} at={[-12, 30, 62, 88]} style={{ fontFamily: MONO, fontSize: 60, color: C.ink, letterSpacing: "-0.02em" }} />
        <div style={{ marginTop: 14, fontFamily: MONO, fontSize: 20, color: C.ink3 }}>
          Frame {String(Math.round(head * 240)).padStart(3, "0")} / 240
        </div>
      </div>
      {/* the canvas: Rosa in her bakery, previous poses ghosted underneath */}
      <Card style={{ left: CV.x, top: CV.y, width: CV.w, height: CV.h, overflow: "hidden", opacity: cIn, transform: `translateY(${(1 - cIn) * 20}px)` }}>
        <PaperWorld w={CV.w} h={CV.h} at={-12} />
        {idx >= 2 ? <Cut name={POSES[idx - 2]} x={fx} y={fy} s={s} style={{ ...ghost, opacity: 0.3 }} /> : null}
        {idx >= 1 ? <Cut name={POSES[idx - 1]} x={fx} y={fy} s={s} style={{ ...ghost, opacity: 0.55 }} /> : null}
        <Cut name={POSES[idx]} x={fx + jerk * 5} y={fy - jerk * 8 + (1 - tw(frame, 2, KEYS[0] + 2, 0, 1, outExpo)) * 24} s={s} style={{ opacity: tw(frame, 2, KEYS[0]) }} />
      </Card>
      {/* timeline */}
      <Card style={{ left: TL.x, top: TL.y, width: TL.w, height: TL.h, opacity: cIn }}>
        <div style={{ position: "absolute", left: TL.labelW, top: 14, width: TL_AREA, height: TL.rulerH - 14, borderBottom: `1px solid ${C.line}` }}>
          {[...Array(11)].map((_, i) => (
            <div key={i} style={{ position: "absolute", left: (i / 10) * TL_AREA, top: 0, fontFamily: MONO, fontSize: 14, color: C.ink3, transform: "translateX(-50%)" }}>{i * 24}</div>
          ))}
        </div>
        {TL_TRACKS.map((t, r) => {
          const top = TL.rulerH + 8 + r * TL.rowH;
          return (
            <div key={t} style={{ position: "absolute", left: 0, top, width: TL.w, height: TL.rowH }}>
              <div style={{ position: "absolute", left: 32, top: 11, fontFamily: MONO, fontSize: 17, color: r === 0 ? C.ink : C.ink2 }}>{t}</div>
              <div style={{ position: "absolute", left: TL.labelW, top: TL.rowH / 2, width: TL_AREA, height: 1, background: C.line }} />
              {KEYS.map((k, i) => {
                if (!KEY_TRACKS[i].includes(r)) return null;
                const sp = spr(frame, k, { damping: 11, stiffness: 260 });
                if (sp <= 0.001) return null;
                const fresh = frame - k < 10;
                return (
                  <div key={i} style={{
                    position: "absolute", left: TL.labelW + KEY_X[i] * TL_AREA - 9, top: TL.rowH / 2 - 9, width: 18, height: 18,
                    background: fresh ? C.caption : C.ink, border: `2px solid ${fresh ? C.ink : C.paper}`, borderRadius: 3,
                    transform: `rotate(45deg) scale(${sp})`,
                  }} />
                );
              })}
            </div>
          );
        })}
        <div style={{ position: "absolute", left: TL.labelW + head * TL_AREA - 1, top: 12, width: 2, bottom: 14, background: C.ink }}>
          <div style={{ position: "absolute", left: -9, top: -2, width: 20, height: 14, background: C.caption, border: `2px solid ${C.ink}`, borderRadius: 3 }} />
        </div>
      </Card>
      <Cursor x={hx + 10} y={TL.y + TL.rulerH + 8 + TL.rowH / 2 + 6} clickAge={frame - lastKey} opacity={tw(frame, 4, 12)} />
    </AbsoluteFill>
  );
};

/* ---------- (b) rigging by hand: Rosa's drawing in pieces, bones placed one at a time ---------- */

const RIG = { x: 720, y: 770, s: 2.4 };
type RigBone = [string, number, number, number, number];
const RIG_BONES: RigBone[] = [
  ["torso", 3, -70, 3, -134],
  ["neck", 1, -128, 1, -148],
  ["head", 0, -150, 0, -186],
  ["armF", 20, -130, 21, -101],
  ["armF", 21, -101, 19, -72],
  ["handF", 18, -74, 18, -62],
  ["armB", -20, -130, -21, -101],
  ["armB", -21, -101, -19, -72],
  ["legF", 9, -84, 9, -46],
  ["legF", 9, -46, 10, -10],
  ["legB", -8, -84, -8, -46],
  ["legB", -8, -46, -9, -10],
];
const BONE_AT = (k: number) => 34 + k * 8;

const pieceOffsets = (frame: number) => {
  const p = sprSoft(frame, 6, 34);
  const m: Record<string, { dx: number; dy: number; r: number; cx: number; cy: number }> = {};
  ROSA_PIECES.forEach((pc, i) => {
    const [bx, by, bw, bh] = pc.box;
    const cx = bx + bw / 2, cy = by + bh / 2;
    const side = pc.name.startsWith("arm") || pc.name.startsWith("hand") ? 1.9 : pc.name.startsWith("leg") || pc.name.startsWith("shoe") ? 1.5 : 1.1;
    const dx = cx * side * 2.1 * p;
    const dy = (cy + 100) * 0.68 * p + Math.sin(frame / 22 + i * 1.7) * 1.6 * p;
    const r = (rnd(i * 7 + 3) - 0.5) * 16 * p;
    m[pc.name] = { dx, dy, r, cx, cy };
  });
  return m;
};
const movePt = (o: { dx: number; dy: number; r: number; cx: number; cy: number }, x: number, y: number) => {
  const a = (o.r * Math.PI) / 180;
  const rx = o.cx + (x - o.cx) * Math.cos(a) - (y - o.cy) * Math.sin(a);
  const ry = o.cy + (x - o.cx) * Math.sin(a) + (y - o.cy) * Math.cos(a);
  return [RIG.x + (rx + o.dx) * RIG.s, RIG.y + (ry + o.dy) * RIG.s];
};

const Rig: React.FC<{ dur: number }> = () => {
  const frame = useCurrentFrame();
  const off = pieceOffsets(frame);
  const pieceOf: string[] = [];
  ROSA_PIECES.forEach((pc) => pc.ids.forEach((id) => (pieceOf[id] = pc.name)));
  const count = RIG_BONES.filter((_, k) => frame >= BONE_AT(k) + 6).length;
  let cursor = [1100, 760];
  let clickAge = 99;
  RIG_BONES.forEach((b, k) => {
    const t = BONE_AT(k);
    if (frame >= t - 8) {
      const [sx, sy] = movePt(off[b[0]], b[1], b[2]);
      const prev = k === 0 ? [1100, 760] : movePt(off[RIG_BONES[k - 1][0]], RIG_BONES[k - 1][3], RIG_BONES[k - 1][4]);
      const q = tw(frame, t - 8, t, 0, 1, inOut);
      cursor = [lerp(prev[0], sx, q), lerp(prev[1], sy, q)];
      if (frame >= t) {
        const [ex, ey] = movePt(off[b[0]], b[3], b[4]);
        const g = tw(frame, t, t + 6, 0, 1, outExpo);
        cursor = [lerp(sx, ex, g), lerp(sy, ey, g)];
        clickAge = frame - t;
      }
    }
  });
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 1220, top: 330 }}>
        <Roll values={["Day 1", "Day 2", "Day 3"]} at={[0, 58, 104]} style={{ fontFamily: MONO, fontSize: 120, color: C.ink, letterSpacing: "-0.04em", lineHeight: 1 }} />
        <div style={{ marginTop: 28, fontFamily: FONT, fontSize: 36, color: C.ink2, fontWeight: 500 }}>
          {count} of 24 bones, placed by hand
        </div>
      </div>
      <svg width={1920} height={1080} viewBox="0 0 1920 1080" style={{ position: "absolute", inset: 0, overflow: "visible" }}>
        <g transform={`translate(${RIG.x} ${RIG.y}) scale(${RIG.s})`}>
          {ROSA_PARTS.map((html, id) => {
            const o = off[pieceOf[id]];
            if (!o) return null;
            return <g key={id} transform={`translate(${o.dx} ${o.dy}) rotate(${o.r} ${o.cx} ${o.cy})`} dangerouslySetInnerHTML={{ __html: html }} />;
          })}
        </g>
        {RIG_BONES.map((b, k) => {
          const t = BONE_AT(k);
          if (frame < t) return null;
          const [sx, sy] = movePt(off[b[0]], b[1], b[2]);
          const [ex, ey] = movePt(off[b[0]], b[3], b[4]);
          const g = tw(frame, t, t + 6, 0, 1, outExpo);
          return <BoneShape key={k} b={[sx, sy, lerp(sx, ex, g), lerp(sy, ey, g)]} />;
        })}
      </svg>
      <Cursor x={cursor[0]} y={cursor[1]} clickAge={clickAge} opacity={tw(frame, 24, 32)} />
    </AbsoluteFill>
  );
};

type Bone = [number, number, number, number];
const BoneShape: React.FC<{ b: Bone; o?: number }> = ({ b, o = 1 }) => {
  const [x1, y1, x2, y2] = b;
  const len = Math.max(1, Math.hypot(x2 - x1, y2 - y1));
  const ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  const w = Math.max(5, len * 0.11);
  return (
    <g transform={`translate(${x1} ${y1}) rotate(${ang})`} opacity={o}>
      <path d={`M0,0 L${len * 0.2},${-w} L${len},0 L${len * 0.2},${w} Z`} fill="rgba(255,253,248,0.5)" stroke={C.ink} strokeWidth={2} strokeLinejoin="round" />
      <circle cx={0} cy={0} r={7} fill={C.caption} stroke={C.ink} strokeWidth={2.2} />
      <circle cx={len} cy={0} r={4.5} fill={C.paper} stroke={C.ink} strokeWidth={2} />
    </g>
  );
};

/* ---------- (c) studio price: the five shots of Rosa's film, quoted ---------- */

const Price: React.FC<{ dur: number }> = () => {
  const frame = useCurrentFrame();
  const cols = [STUDIO_QUOTE.item, STUDIO_QUOTE.price, STUDIO_QUOTE.time];
  const start = [22, 52, 70];
  const cps = 1.4;
  const typed = cols.map((c, i) => Math.max(0, Math.min(c.length, Math.floor((frame - start[i]) * cps))));
  const active = typed.findIndex((n, i) => n < cols[i].length);
  const caretOn = Math.floor(frame / 8) % 2 === 0;
  const doneAt = start[2] + Math.ceil(cols[2].length / cps);
  const bar = tw(frame, doneAt + 4, doneAt + 22, 0, 1, outExpo);
  const colX = [0, 720, 1020];
  const fw = 288, fh = 162, gap = 24, x0 = (1920 - (fw * 5 + gap * 4)) / 2;
  return (
    <AbsoluteFill>
      {[1, 2, 3, 4, 5].map((n, i) => {
        const p = spr(frame, 2 + i * 3, { damping: 20, stiffness: 160 });
        return (
          <div key={n} style={{ position: "absolute", left: x0 + i * (fw + gap), top: 120, width: fw, opacity: Math.min(1, p * 1.5), transform: `translateY(${(1 - p) * 28}px)` }}>
            <div style={{ position: "relative", width: fw, height: fh, borderRadius: 10, overflow: "hidden", border: `1px solid ${C.line}` }}>
              <Frame src={`art/bg/full-${n}.jpg`} w={fw} h={fh} />
            </div>
            <div style={{ marginTop: 10, fontFamily: MONO, fontSize: 17, color: C.ink3 }}>Shot {n}</div>
          </div>
        );
      })}
      <Card style={{ left: 280, top: 410, width: 1360, height: 400 }}>
        <div style={{ position: "absolute", left: 64, top: 52, ...label }}>{STUDIO_QUOTE.label}</div>
        <div style={{ position: "absolute", left: 64, right: 64, top: 104, height: 1, background: C.line }} />
        {["Item", "Price", "Time"].map((h, i) => (
          <div key={h} style={{ position: "absolute", left: 64 + colX[i], top: 134, fontFamily: MONO, fontSize: 20, color: C.ink3 }}>{h}</div>
        ))}
        {cols.map((c, i) => (
          <div
            key={i}
            style={{
              position: "absolute", left: 64 + colX[i], top: 186, fontFamily: FONT, fontSize: 64, letterSpacing: "-0.02em",
              fontWeight: i === 1 ? 700 : 500, color: C.ink, whiteSpace: "nowrap",
            }}
          >
            {i === 1 ? (
              <div style={{ position: "absolute", left: -8, right: -8, bottom: 6, height: 24, background: C.butter, transformOrigin: "left", transform: `scaleX(${bar})` }} />
            ) : null}
            <span style={{ position: "relative" }}>{c.slice(0, typed[i])}</span>
            {(active === i || (active === -1 && i === 2)) && caretOn ? <span style={{ display: "inline-block", width: 4, height: 60, background: C.ink, marginLeft: 4, verticalAlign: -8 }} /> : null}
          </div>
        ))}
        <div style={{ position: "absolute", left: 64, right: 64, top: 300, height: 1, background: C.line }} />
      </Card>
    </AbsoluteFill>
  );
};

/* ---------- (d) AI video: same prompt, a different Rosa and a different room every take ---------- */

type Take = { cut: string; bg: number; hue: number; x: number; s: number };
const TAKES: Take[] = [
  { cut: "take0", bg: 2, hue: 0, x: 0.42, s: 1 },
  { cut: "take1", bg: 4, hue: 28, x: 0.56, s: 0.92 },
  { cut: "take2", bg: 1, hue: 0, x: 0.36, s: 1.05 },
  { cut: "take3", bg: 5, hue: -30, x: 0.62, s: 0.9 },
  { cut: "take4", bg: 3, hue: 0, x: 0.47, s: 1.08 },
  { cut: "take5", bg: 2, hue: 150, x: 0.55, s: 0.96 },
];

const TakeFrame: React.FC<{ take: Take; w: number; h: number; t: number; gen?: number; radius?: number }> = ({ take, w, h, t, gen = 1, radius = 14 }) => {
  const s = ((h * 0.74) / 207) * take.s;
  const sway = Math.sin(t / 9) * 1.2;
  return (
    <div style={{ position: "relative", width: w, height: h, borderRadius: radius, overflow: "hidden" }}>
      <Frame src={`art/bg/scene-${take.bg}.jpg`} w={w} h={h} style={{ filter: take.hue ? `hue-rotate(${take.hue}deg)` : undefined }} />
      <div style={{ position: "absolute", inset: 0, transform: `rotate(${sway}deg)`, transformOrigin: `${take.x * w}px ${h * 0.93}px` }}>
        <Cut name={take.cut} x={take.x * w} y={h * 0.93} s={s} />
      </div>
      {gen < 1 ? <div style={{ position: "absolute", inset: 0, background: C.well, opacity: 0.82 * (1 - gen) }} /> : null}
    </div>
  );
};

const CLICKS = [70, 106, 140, 172, 204];

const AIVideo: React.FC<{ dur: number }> = () => {
  const frame = useCurrentFrame();
  const FR = { x: 120, y: 150, w: 1056, h: 594 };
  const RX = 1240, RW = 560;
  const clicks = CLICKS.filter((c) => frame >= c);
  const n = clicks.length;
  const lastClick = n ? clicks[n - 1] : -99;
  const gen = n ? tw(frame, lastClick + 2, lastClick + 16) : tw(frame, 10, 30);
  const take = TAKES[n % TAKES.length];
  const prevTake = TAKES[Math.max(0, n - 1) % TAKES.length];
  const spent = (1 + n) * AI_GEN_COST;
  const promptIn = sprSoft(frame, 0);
  const btn = { x: RX, y: 340 };
  const cx = track(frame, [{ at: 40, v: 1700 }, { at: 62, v: btn.x + 120 }, { at: 240, v: btn.x + 124 }]);
  const cy = track(frame, [{ at: 40, v: 1000 }, { at: 62, v: btn.y + 34 }, { at: 240, v: btn.y + 36 }]);
  const frameIn = sprSoft(frame, 4);
  const tw2 = 172, th = 97, tg = 22;
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: FR.x, top: FR.y, opacity: frameIn, transform: `translateY(${(1 - frameIn) * 20}px) scale(${1 - (n && frame - lastClick < 14 ? 0.012 * (1 - gen) : 0)})` }}>
        <div style={{ filter: gen < 1 ? `blur(${(1 - gen) * 14}px)` : undefined, borderRadius: 14, overflow: "hidden" }}>
          <TakeFrame take={n && gen < 0.5 ? prevTake : take} w={FR.w} h={FR.h} t={frame} gen={n ? Math.abs(gen - 0.5) * 2 : gen} />
        </div>
        <div style={{ marginTop: 18, display: "flex", justifyContent: "space-between", fontFamily: MONO, fontSize: 22, color: C.ink2 }}>
          <span>Take {1 + n}</span>
          <span style={{ color: C.ink3 }}>{gen < 1 ? "Generating" : "0:04"}</span>
        </div>
      </div>
      <Card style={{ left: RX, top: FR.y, width: RW, height: 150, opacity: promptIn, transform: `translateY(${(1 - promptIn) * 16}px)` }}>
        <div style={{ position: "absolute", left: 32, top: 24, ...label }}>Prompt</div>
        <div style={{ position: "absolute", left: 32, right: 32, top: 58, fontFamily: FONT, fontSize: 27, lineHeight: 1.3, fontWeight: 500, color: C.ink }}>
          A baker with grey hair and a red apron, waving
        </div>
      </Card>
      <div
        style={{
          position: "absolute", left: btn.x, top: btn.y, height: 68, padding: "0 30px", borderRadius: 12, background: C.ink, color: C.paper,
          display: "flex", alignItems: "center", gap: 12, fontFamily: FONT, fontWeight: 600, fontSize: 27, opacity: tw(frame, 24, 34),
          transform: `scale(${frame - lastClick < 8 ? 0.96 : 1})`,
        }}
      >
        <svg width={24} height={24} viewBox="0 0 24 24"><path d="M19 12a7 7 0 1 1-2.05-4.95M19 4v4h-4" fill="none" stroke={C.paper} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" /></svg>
        Regenerate
      </div>
      <div style={{ position: "absolute", right: 1920 - (RX + RW), top: btn.y + 12, fontFamily: MONO, fontSize: 36, color: C.ink, opacity: tw(frame, 24, 34), textAlign: "right" }}>
        <span style={{ color: C.ink3, fontSize: 22, marginRight: 16 }}>Spent</span>
        {money(spent, 2)}
      </div>
      <div style={{ position: "absolute", left: RX, top: 456, ...label, opacity: tw(frame, CLICKS[0], CLICKS[0] + 10) }}>Earlier takes</div>
      {TAKES.slice(0, n).map((tk, i) => {
        const p = spr(frame, CLICKS[i], { damping: 16, stiffness: 180 });
        return (
          <div key={i} style={{ position: "absolute", left: RX + (i % 3) * (tw2 + tg), top: 494 + Math.floor(i / 3) * (th + 44), opacity: Math.min(1, p * 1.4), transform: `scale(${0.85 + 0.15 * p})`, transformOrigin: "top left" }}>
            <TakeFrame take={tk} w={tw2} h={th} t={0} radius={8} />
            <div style={{ marginTop: 8, fontFamily: MONO, fontSize: 16, color: C.ink3 }}>Take {i + 1}</div>
          </div>
        );
      })}
      <Cursor x={cx} y={cy} clickAge={frame - lastClick} opacity={tw(frame, 40, 50)} />
    </AbsoluteFill>
  );
};

/* ---------- (e) stuck in between ---------- */

/** The title sits a little left of centre so Rosa can stand beside it. */
const TITLE_CX = 860;
const Between: React.FC<{ dur: number; titleAt: number }> = ({ dur, titleAt }) => {
  const frame = useCurrentFrame();
  const w = 560, h = 420;
  const apart = tw(frame, 14, titleAt + 6, 0, 1, inOut);
  const lc = lerp(960 - 12 - w / 2, 200, apart);
  const rc = lerp(960 + 12 + w / 2, 1720, apart);
  // the two cards give way as the name lands, so the title and Rosa have the page
  const fade = tw(frame, titleAt + 2, titleAt + 20, 1, 0, inOut);
  const enter = sprSoft(frame, 0);
  const letters = "INBETWEEN".split("");
  const out = dur - 14;
  return (
    <AbsoluteFill>
      <Card style={{ left: lc - w / 2, top: 540 - h / 2, width: w, height: h, opacity: enter * fade }}>
        <div style={{ position: "absolute", left: 40, top: 36, fontFamily: FONT, fontWeight: 600, fontSize: 40, color: C.ink }}>Studio</div>
        <div style={{ position: "absolute", left: 40, top: 92, fontFamily: FONT, fontSize: 26, color: C.ink2 }}>Weeks, thousands of dollars</div>
        <div style={{ position: "absolute", left: 40, right: 40, top: 168, bottom: 40 }}>
          {[...Array(6)].map((_, r) => (
            <div key={r} style={{ position: "relative", height: 34, borderBottom: `1px solid ${C.line}` }}>
              {[...Array(14)].map((_, i) => (
                <div key={i} style={{ position: "absolute", left: `${((i + rnd(r * 9 + i) * 0.7) / 14) * 100}%`, top: 11, width: 11, height: 11, background: C.ink, transform: "rotate(45deg)", borderRadius: 1 }} />
              ))}
            </div>
          ))}
        </div>
      </Card>
      <Card style={{ left: rc - w / 2, top: 540 - h / 2, width: w, height: h, opacity: enter * fade, overflow: "hidden" }}>
        <div style={{ position: "absolute", left: 40, top: 36, fontFamily: FONT, fontWeight: 600, fontSize: 40, color: C.ink }}>AI video</div>
        <div style={{ position: "absolute", left: 40, top: 92, fontFamily: FONT, fontSize: 26, color: C.ink2 }}>Seconds, a new face every time</div>
        <div style={{ position: "absolute", left: 40, top: 160, display: "flex", gap: 16 }}>
          {[0, 1, 2].map((i) => (
            <div key={i} style={{ width: 149, height: 212, borderRadius: 10, overflow: "hidden", position: "relative" }}>
              <TakeFrame take={{ ...TAKES[i * 2], x: 0.5, s: 1.25 }} w={149} h={212} t={0} radius={10} />
            </div>
          ))}
        </div>
      </Card>
      {/* Rosa, the app's own character, steps in beside the name, as a paper cutout */}
      <PaperCut name="rosa" x={TITLE_CX + 560} y={604} h={380} at={titleAt + 10} dur={24} dx={90} tilt={1.5} out={out} />
      <div style={{ position: "absolute", left: TITLE_CX - 960, width: 1920, top: 540 - 80, display: "flex", justifyContent: "center" }}>
        <div style={{ fontFamily: FONT, fontWeight: 700, fontSize: 148, letterSpacing: "0.02em", color: C.ink, lineHeight: 1, display: "flex" }}>
          {letters.map((l, i) => {
            const p = tw(frame, titleAt + i * 2, titleAt + i * 2 + 26, 0, 1, outExpo);
            const o = tw(frame, out + i, out + i + 12, 0, 1, inOut);
            return (
              <span key={i} style={{ display: "inline-block", overflow: "hidden", padding: "0.04em 0" }}>
                <span style={{ display: "inline-block", transform: `translateY(${(1 - p) * 105 - o * 105}%)` }}>{l}</span>
              </span>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const Part1Pain: React.FC<{ subtitles?: boolean }> = ({ subtitles = true }) => {
  const total = f(PARTS.pain.dur);
  const shots = [
    { from: f(B.timeline), to: f(B.rig), el: (d: number) => <Desk dur={d} />, name: "a desk" },
    { from: f(B.rig), to: f(B.price), el: (d: number) => <Rig dur={d} />, name: "b rig" },
    { from: f(B.price), to: f(B.ai), el: (d: number) => <Price dur={d} />, name: "c price" },
    { from: f(B.ai), to: f(B.between), el: (d: number) => <AIVideo dur={d} />, name: "d ai video" },
  ];
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      {shots.map((s, i) => (
        <Shot key={i} from={s.from} dur={s.to - s.from + 4} name={s.name} enter={i === 0 ? 0 : 12} exit={6}>
          {s.el(s.to - s.from)}
        </Shot>
      ))}
      <Sequence from={f(B.between)} durationInFrames={total - f(B.between)} name="e between">
        <Between dur={total - f(B.between)} titleAt={f(B.title - B.between)} />
      </Sequence>
      {subtitles ? <Subtitles part="pain" /> : null}
    </AbsoluteFill>
  );
};
