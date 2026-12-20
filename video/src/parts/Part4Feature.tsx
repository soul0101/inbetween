import React from "react";
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from "remotion";
import { C, FAMILY, FONT, MONO, shadowLg } from "../theme";
import { inOut, outExpo, secs, spr, tw } from "../lib/anim";
import { BEATS, f } from "../timing";
import { JOBS } from "../data/ledger";
import { AUTO_CALLS } from "../data/build";
import { Browser, BROWSER_BAR } from "../components/Browser";
import { SAME_JOB_EXAMPLE } from "../data/constants";
import { MaskText } from "../components/MaskText";
import { PaperCut } from "../components/Wow";
import { Subtitles } from "../components/Subtitles";

const B = BEATS.feature;

const Chip: React.FC<{ family: string; name: string; size?: number }> = ({ family, name, size = 16 }) => {
  const fam = FAMILY[family] ?? FAMILY.other;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "4px 10px", borderRadius: 8, background: fam.bg, fontFamily: MONO, fontSize: size, color: C.ink, whiteSpace: "nowrap" }}>
      <span style={{ width: 8, height: 8, borderRadius: 4, background: fam.dot }} />
      {name}
    </span>
  );
};

/* ---------- the build: the dashboard's spend chart (no figures called out), then the app's routing card ---------- */

/** The dashboard chart, with its "$3 vs est. $57" line blanked: those figures belong to the build part only. */
const CH = { src: "dash/savings-chart-build.png", w: 1935, h: 952 };
const CW = 1400;
const CK = CW / CH.w;
const CX = (1920 - CW) / 2;
const CY = (1080 - (CH.h * CK + BROWSER_BAR)) / 2 + 10;

const Fig: React.FC<{ children: React.ReactNode }> = ({ children }) => <span style={{ fontFamily: MONO, fontWeight: 400, fontSize: 32 }}>{children}</span>;

/** A small quiet label above a panel. */
const Label: React.FC<{ x: number; y: number; o: number; children: React.ReactNode }> = ({ x, y, o, children }) =>
  o > 0 ? <div style={{ position: "absolute", left: x, top: y, fontFamily: MONO, fontSize: 22, color: C.ink3, opacity: o, whiteSpace: "nowrap" }}>{children}</div> : null;

/** "My favorite feature ... is Auto. I never have to pick a model, not in my coding agent and not in my app." */
const ModelLine: React.FC<{ at: number; title: string; k: string; frame: number }> = ({ at, title, k, frame }) => {
  const p = tw(frame, at, at + 18, 0, 1, outExpo);
  const hi = tw(frame, at + 10, at + 22, 0, 1, outExpo);
  return (
    <div style={{ width: 560, padding: "28px 36px 30px", borderRadius: 18, background: C.paper, border: `1px solid ${C.line2}`, boxShadow: shadowLg, opacity: p, transform: `translateY(${(1 - p) * 24}px)` }}>
      <div style={{ fontFamily: FONT, fontWeight: 600, fontSize: 30, color: C.ink }}>{title}</div>
      <div style={{ position: "relative", marginTop: 18, fontFamily: MONO, fontSize: 30, color: C.ink }}>
        <div style={{ position: "absolute", left: -12, top: -4, height: 46, width: 300 * hi, borderRadius: 8, background: C.butter }} />
        <span style={{ position: "relative", color: C.ink2 }}>{k} </span>
        <span style={{ position: "relative" }}>auto</span>
      </div>
    </div>
  );
};
const AutoIntro: React.FC = () => {
  const frame = useCurrentFrame();
  const end = f(B.chartIn);
  if (frame > end + 12) return null;
  const out = tw(frame, end - 6, end + 10, 1, 0, inOut);
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", opacity: out, transform: `translateY(${(1 - out) * -24}px)` }}>
      <div style={{ fontFamily: FONT, fontWeight: 700, fontSize: 150, letterSpacing: "-0.035em", color: C.ink, lineHeight: 1 }}>
        <MaskText text="Nexus Auto" at={f(1.3)} dur={28} />
      </div>
      <div style={{ display: "flex", gap: 48, marginTop: 72, height: 150 }}>
        <ModelLine at={f(B.agent)} title="Claude Code, my coding agent" k="Model:" frame={frame} />
        <ModelLine at={f(B.app)} title="Inbetween, every job" k="model:" frame={frame} />
      </div>
    </AbsoluteFill>
  );
};

const Chart: React.FC = () => {
  const frame = useCurrentFrame();
  const end = f(B.inside);
  if (frame >= end || frame < f(B.chartIn)) return null;
  const enter = spr(frame, f(B.chartIn), { damping: 200 });
  const out = tw(frame, end - f(0.5), end, 1, 0, inOut);
  const auto = tw(frame, f(B.auto) - 6, f(B.auto) + 8, 0, 1, outExpo);
  return (
    <AbsoluteFill style={{ opacity: out }}>
      <div style={{ position: "absolute", inset: 0, opacity: enter, transform: `translateY(${(1 - enter) * 24}px) scale(${1 + 0.025 * tw(frame, f(B.chartIn), end, 0, 1)})`, transformOrigin: "50% 50%" }}>
        <Browser x={CX} y={CY} w={CW} url="nexus.fireworks.ai/savings" src={CH.src} srcW={CH.w} srcH={CH.h} />
      </div>
      <Label x={CX} y={CY - 44} o={enter}>Building Inbetween</Label>
      {auto > 0 ? (
        <div style={{ position: "absolute", left: CX + 230 * CK, top: CY + BROWSER_BAR + 330 * CK, opacity: auto, transform: `translateY(${(1 - auto) * 12}px)`, display: "flex", alignItems: "center", gap: 14, padding: "14px 24px", borderRadius: 12, background: C.paper, border: `1px solid ${C.line2}`, boxShadow: shadowLg, fontFamily: FONT, fontSize: 28, color: C.ink, whiteSpace: "nowrap" }}>
          <span style={{ fontFamily: MONO, fontSize: 22, color: C.paper, background: C.ink, borderRadius: 8, padding: "4px 12px" }}>Nexus Auto</span>
          <Fig>{Math.round(AUTO_CALLS * tw(frame, f(B.auto), f(B.auto) + 24, 0, 1, outExpo))}</Fig> orchestrator turns to DeepSeek
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

/** Inbetween's staging jobs run against the clock (3x faster than real), each bar as long as the real job and labelled with the model Nexus picked. */
const SPEEDUP = 3;
const Routing: React.FC = () => {
  const frame = useCurrentFrame();
  const a = f(B.inside), b = f(B.endcard), r = f(B.rows);
  const p = tw(frame, a, a + 16, 0, 1, outExpo) * tw(frame, b - 8, b, 1, 0);
  if (p <= 0) return null;
  const jobs = JOBS.filter((j) => j.department === SAME_JOB_EXAMPLE.department).sort((x, y) => x.label.localeCompare(y.label));
  const max = Math.max(...jobs.map((j) => j.ms));
  const running = frame >= r && frame < r + f(max / 1000 / SPEEDUP) + 6;
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", opacity: p }}>
      <div style={{ width: 1040, marginBottom: 20, display: "flex", fontFamily: MONO, fontSize: 22, color: C.ink3, transform: `translateY(${(1 - p) * 20}px)` }}>
        Inside Inbetween
        <span style={{ marginLeft: "auto", opacity: running ? 1 : tw(frame, r + f(max / 1000 / SPEEDUP) + 6, r + f(max / 1000 / SPEEDUP) + 18, 1, 0) * (frame >= r ? 1 : 0) }}>{SPEEDUP}× speed</span>
      </div>
      <div style={{ width: 1040, padding: "40px 48px 24px", borderRadius: 20, background: C.paper, border: `1px solid ${C.line2}`, boxShadow: shadowLg, transform: `translateY(${(1 - p) * 20}px)` }}>
        <div style={{ fontFamily: FONT, fontWeight: 600, fontSize: 36, color: C.ink, marginBottom: 24 }}>{SAME_JOB_EXAMPLE.label}</div>
        {jobs.map((j, i) => {
          const s0 = r + i * 3;
          const o = tw(frame, a + 6 + i * 3, a + 20 + i * 3, 0, 1, outExpo);
          const len = f(j.ms / 1000 / SPEEDUP);
          const fill = tw(frame, s0, s0 + len, 0, 1);
          const done = tw(frame, s0 + len, s0 + len + 8, 0, 1, outExpo);
          const fam = FAMILY[j.family] ?? FAMILY.other;
          return (
            <div key={j.label} style={{ display: "flex", alignItems: "center", gap: 24, height: 72, borderTop: `1px solid ${C.line}`, opacity: o, transform: `translateX(${(1 - o) * 16}px)` }}>
              <span style={{ fontFamily: FONT, fontSize: 24, color: C.ink2, width: 110 }}>{j.label.replace(/^Stage s/, "S")}</span>
              <span style={{ width: 280 }}><Chip family={j.family} name={j.model} size={20} /></span>
              <div style={{ flex: 1, height: 10, borderRadius: 5, background: C.well, overflow: "hidden" }}>
                <div style={{ width: `${(fill * j.ms * 100) / max}%`, height: "100%", borderRadius: 5, background: fam.dot }} />
              </div>
              <span style={{ width: 80, textAlign: "right", fontFamily: MONO, fontSize: 24, color: C.ink3, opacity: done }}>{secs(j.ms)}</span>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

/* ---------- the end card: a poster. The name on the left, the cast in their street on the right. ---------- */

const PANEL = { x: 1000, y: 150, w: 780, h: 780 };
/** Drawn back to front; `d` = when each plane lands (the ground first, so the panel never shows a gap). */
const STREET = [{ n: "street_sky", d: 0 }, { n: "street_far", d: 3 }, { n: "street_mid", d: 6 }, { n: "street_floor", d: 1 }];
/** Feet line inside the panel, and the cast (x = panel px, h = px tall); Rosa front and centre. */
const GROUND = 690;
const CAST = [
  { name: "neigh2", x: 525, h: 300, d: 14, back: true },
  { name: "neigh1", x: 150, h: 330, d: 8 },
  { name: "neigh3", x: 655, h: 335, d: 20 },
  { name: "rosa", x: 355, h: 380, d: 2 },
];

const EndCard: React.FC = () => {
  const frame = useCurrentFrame();
  const e = f(B.endcard);
  if (frame < e) return null;
  const panel = tw(frame, e, e + 24, 0, 1, outExpo);
  // the street fills the panel like the planes in the app: wide image, cropped to the square panel
  const pw = PANEL.h * (16 / 9), px = (PANEL.w - pw) / 2 - 60;
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 150, top: 352 }}>
        <div style={{ fontFamily: FONT, fontWeight: 700, fontSize: 168, letterSpacing: "-0.035em", color: C.ink, lineHeight: 1 }}>
          <MaskText text="Inbetween" at={e + 14} dur={28} />
        </div>
        <div style={{ marginTop: 30, fontFamily: FONT, fontWeight: 500, fontSize: 54, color: C.ink2, letterSpacing: "-0.015em" }}>
          <MaskText text="Script in, film out." at={e + 28} stagger={4} />
        </div>
      </div>
      <div style={{ position: "absolute", left: 156, top: 700, fontFamily: MONO, fontSize: 24, color: C.ink3 }}>
        <MaskText text="Built with Fireworks Nexus" at={e + 44} stagger={3} />
      </div>
      <div
        style={{
          position: "absolute", left: PANEL.x, top: PANEL.y, width: PANEL.w, height: PANEL.h, borderRadius: 24, overflow: "hidden",
          background: C.paper, boxShadow: shadowLg, opacity: Math.min(1, panel * 1.5), transform: `translateY(${(1 - panel) * 40}px)`,
        }}
      >
        {STREET.map(({ n, d }, i) => {
          const p = tw(frame, e + 4 + d, e + 30 + d, 0, 1, outExpo);
          return (
            <Img
              key={n}
              src={staticFile(`art/planes/${n}.png`)}
              style={{
                position: "absolute", left: px, top: 0, width: pw, height: PANEL.h, objectFit: "cover",
                opacity: i === 0 ? 1 : Math.min(1, p * 2), transform: `translateY(${(1 - p) * (n === "street_floor" ? 50 : -30)}px)`,
              }}
            />
          );
        })}
        {[...CAST].sort((x, y) => Number(!!y.back) - Number(!!x.back)).map((c) => (
          <PaperCut key={c.name} name={c.name} x={c.x} y={GROUND + (c.back ? -30 : 0)} h={c.h} at={e + 18 + c.d} dur={26} dx={c.x > 400 ? 70 : -70} tilt={c.x > 400 ? 1.4 : -1.4} />
        ))}
      </div>
    </AbsoluteFill>
  );
};

export const Part4Feature: React.FC<{ subtitles?: boolean }> = ({ subtitles = true }) => (
  <AbsoluteFill style={{ background: C.bg }}>
    <AutoIntro />
    <Chart />
    <Routing />
    <EndCard />
    {subtitles ? <Subtitles part="feature" /> : null}
  </AbsoluteFill>
);

