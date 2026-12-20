/**
 * 0:38.5 How I built it, through Nexus. Every figure comes from real artefacts of this build:
 *  - `nexus claude status` (terminal beat),
 *  - `nexus claude usage` for this session (src/data/build.json: 53 subagents, the orchestrator's DeepSeek turns, total calls),
 *  - the Nexus dashboard, light theme, cropped to the main content (public/dash/*.png).
 */
import React from "react";
import { AbsoluteFill, spring, useCurrentFrame } from "remotion";
import { C, FAMILY, FONT, MONO, shadow, shadowLg } from "../theme";
import { FPS, inOut, lerp, outExpo, tw } from "../lib/anim";
import { BEATS, f } from "../timing";
import { Card } from "../components/Shot";
import { Kinetic } from "../components/Wow";
import { MaskText } from "../components/MaskText";
import { Subtitles } from "../components/Subtitles";
import { Browser, BROWSER_BAR, camApply, camStyle, camTrack } from "../components/Browser";
import { AGENTS, AUTO_CALLS, AUTO_ROWS, BUILD_LANES, LaneId, TOTAL_CALLS, USAGE, laneCount, short } from "../data/build";

const B = BEATS.build;
const CLAUDE = FAMILY.claude.dot;
const DS = FAMILY.deepseek.dot;

/** Critically damped spring: physical, never overshoots. */
const crit = (frame: number, delay: number) =>
  spring({ frame: frame - delay, fps: FPS, config: { damping: 30, stiffness: 190, mass: 1, overshootClamping: true } });
const num = (v: number) => Math.round(v).toLocaleString("en-US");

/* ---------- geometry ---------- */

const ORCH = { w: 264, h: 96 };
const ORCH_C = { x: 960, y: 540 };
const ORCH_L = { x: 330, y: 560 };
const LANE_X0 = 720;
const LANE_Y: Record<LaneId | "deepseek", number> = { opus: 300, sonnet: 500, haiku: 664, deepseek: 848 };
const LABEL_DY_OF: Record<LaneId | "deepseek", number> = { opus: -104, sonnet: -74, haiku: -66, deepseek: -72 };
const LABEL_DY = -72;
const dia = (calls: number) => 14 + 2.4 * Math.sqrt(calls);

const LANE_ORDER: LaneId[] = ["opus", "sonnet", "haiku"];
const DOTS = (() => {
  const cursor: Record<string, number> = { opus: LANE_X0, sonnet: LANE_X0, haiku: LANE_X0 };
  const out = AGENTS.map((a, i) => {
    const d = dia(a.calls);
    const x = cursor[a.lane] + d / 2;
    cursor[a.lane] += d + 10;
    const th = i * 2.39996;
    const r = 200 + 190 * Math.sqrt((i + 0.5) / AGENTS.length);
    return { ...a, i, d, lx: x, ly: LANE_Y[a.lane], rx: ORCH_C.x + Math.cos(th) * r * 1.45, ry: ORCH_C.y + Math.sin(th) * r * 0.82, k: 0 };
  });
  // settle order: lane by lane, left to right
  const sorted = [...out].sort((a, b) => LANE_ORDER.indexOf(a.lane) - LANE_ORDER.indexOf(b.lane) || a.lx - b.lx);
  sorted.forEach((d, k) => (d.k = k));
  return out;
})();
const PARENT_CLAUDE = USAGE.filter((r) => r.id === "Parent" && r.model.startsWith("claude")).reduce((a, r) => a + r.calls, 0);

/* frames (part-relative) */
const O = f(B.org);
const A = f(B.auto);
const D = f(B.dash);
const burstAt = (i: number) => O + f(0.55) + i * 0.7;
const settleAt = (k: number) => O + f(1.9) + k * 0.9;
const orchMove = (frame: number) => tw(frame, O + f(1.5), O + f(2.6), 0, 1, inOut);

/* the DeepSeek stream */
const DS_N = AUTO_CALLS;
const DS_COLS = Math.ceil(DS_N / 2);
const streamAt = (i: number) => A + f(5.6) + i * 0.6;
const STREAM_T = 22;

const cubic = (p0: number[], p1: number[], p2: number[], p3: number[], t: number) => {
  const u = 1 - t;
  return [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]);
};
const curve = (y: number) => {
  const p0 = [ORCH_L.x + ORCH.w / 2, ORCH_L.y];
  const p3 = [LANE_X0 - 28, y];
  return { p0, p1: [p0[0] + 150, p0[1]], p2: [p3[0] - 150, p3[1]], p3 };
};
const curvePath = (y: number) => {
  const c = curve(y);
  return `M${c.p0} C${c.p1} ${c.p2} ${c.p3}`;
};

/* ---------- 1 · terminal ---------- */

const TERM = { x: 470, y: 236, w: 980, h: 448 };
const CMD = "nexus claude status";
const OUT: [string, string][] = [["Connection:", "on"], ["Provider:", "Fireworks"], ["Model:", "auto"], ["", ""], ["Registered models:", ""], ["", "  auto"]];

const Terminal: React.FC = () => {
  const frame = useCurrentFrame();
  const end = O + f(0.8);
  if (frame > end) return null;
  const enter = crit(frame, 0);
  const typed = Math.max(0, Math.min(CMD.length, Math.floor((frame - f(0.35)) / 1.5)));
  const ran = frame >= f(1.6);
  const contentOut = tw(frame, O - f(0.25), O + f(0.05), 1, 0);
  /* the window morphs into the orchestrator node */
  const m = tw(frame, O - f(0.1), O + f(0.6), 0, 1, inOut);
  const r = {
    x: lerp(TERM.x, ORCH_C.x - ORCH.w / 2, m), y: lerp(TERM.y, ORCH_C.y - ORCH.h / 2, m),
    w: lerp(TERM.w, ORCH.w, m), h: lerp(TERM.h, ORCH.h, m),
  };
  const hi = tw(frame, f(2.7), f(3.1), 0, 1, outExpo);
  const caretOn = !ran || Math.floor(frame / 16) % 2 === 0;
  return (
    <>
      <div
        style={{
          position: "absolute", left: r.x, top: r.y, width: r.w, height: r.h, borderRadius: lerp(16, ORCH.h / 2, m), overflow: "hidden",
          background: mixHex(C.paper, C.ink, tw(m, 0.5, 0.9)), border: `1px solid ${m > 0.7 ? C.ink : C.line2}`,
          boxShadow: shadowLg, opacity: enter, transform: `translateY(${(1 - enter) * 28}px)`,
        }}
      >
        <div style={{ opacity: contentOut }}>
          <div style={{ height: 44, background: C.well, borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center", gap: 8, paddingLeft: 18 }}>
            {[0, 1, 2].map((i) => <div key={i} style={{ width: 12, height: 12, borderRadius: 6, background: C.line2 }} />)}
          </div>
          <div style={{ padding: "36px 56px", fontFamily: MONO, fontSize: 30, lineHeight: "50px", color: C.ink, whiteSpace: "pre" }}>
            <div>
              <span style={{ color: C.ink3 }}>$ </span>
              {CMD.slice(0, typed)}
              {!ran || frame < f(2.0) ? <span style={{ display: "inline-block", width: 16, height: 32, marginLeft: 2, verticalAlign: -5, background: C.ink, opacity: caretOn ? 1 : 0 }} /> : null}
            </div>
            {OUT.map(([k, v], i) => {
              const a = f(1.7) + i * 3;
              const p = tw(frame, a, a + 10, 0, 1, outExpo);
              const isModel = k === "Model:";
              return (
                <div key={i} style={{ position: "relative", height: k || v ? 50 : 20, opacity: p, transform: `translateY(${(1 - p) * 8}px)` }}>
                  {isModel ? <div style={{ position: "absolute", left: -12, top: 4, height: 42, width: 270 * hi, borderRadius: 8, background: C.butter }} /> : null}
                  <span style={{ position: "relative", color: C.ink2 }}>{k}</span>
                  <span style={{ position: "relative" }}>{k ? " " : ""}{v}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: TERM.y + TERM.h + 44, textAlign: "center", fontFamily: FONT, fontWeight: 600, fontSize: 44, letterSpacing: "-0.015em", color: C.ink }}>
        <MaskText text="Claude Code, routed through Nexus." at={f(2.3)} out={O - f(0.5)} stagger={2} />
      </div>
    </>
  );
};

function mixHex(a: string, b: string, t: number) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return "rgb(" + pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(",") + ")";
}

/* ---------- 2 · the org chart (and 3 · the DeepSeek lane) ---------- */

const OrgChart: React.FC = () => {
  const frame = useCurrentFrame();
  if (frame < O - 2) return null;
  /* while the usage table is up the chart steps back; it leaves for the dashboard */
  const dim = tw(frame, A, A + 14) * (1 - tw(frame, A + f(3.6), A + f(4.3), 0, 1, inOut));
  const leave = tw(frame, D, D + f(0.6), 0, 1, inOut);
  if (leave >= 1) return null;
  const mv = orchMove(frame);
  const ox = lerp(ORCH_C.x, ORCH_L.x, mv), oy = lerp(ORCH_C.y, ORCH_L.y, mv);
  const nodeIn = tw(frame, O + f(0.4), O + f(0.7));

  const landed = (d: (typeof DOTS)[number]) => tw(frame, settleAt(d.k) + 10, settleAt(d.k) + 16);
  const dsLanded = (i: number) => tw(frame, streamAt(i) + STREAM_T - 2, streamAt(i) + STREAM_T + 4);
  const calls =
    PARENT_CLAUDE * tw(frame, O + f(2.3), O + f(3.0), 0, 1, inOut) +
    DOTS.reduce((a, d) => a + d.calls * landed(d), 0) +
    Array.from({ length: DS_N }, (_, i) => dsLanded(i)).reduce((a, b) => a + b, 0);
  const total = Math.min(TOTAL_CALLS, calls);
  const counterIn = tw(frame, O + f(2.3), O + f(2.7));

  return (
    <AbsoluteFill style={{ opacity: (1 - 0.86 * dim) * (1 - leave), transform: `translateY(${-leave * 30}px)` }}>
      {/* connectors and lane hairlines */}
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
        {LANE_ORDER.map((l, i) => {
          const p = tw(frame, O + f(2.2) + i * 4, O + f(3.0) + i * 4, 0, 1, inOut);
          return (
            <g key={l}>
              <path d={curvePath(LANE_Y[l])} stroke={C.line2} strokeWidth={2} fill="none" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - p} />
              <line x1={LANE_X0 - 28} x2={lerp(LANE_X0 - 28, 1840, p)} y1={LANE_Y[l]} y2={LANE_Y[l]} stroke={C.line} strokeWidth={1.5} />
            </g>
          );
        })}
        {(() => {
          const p = tw(frame, A + f(4.9), A + f(5.6), 0, 1, inOut);
          if (p <= 0) return null;
          return (
            <g>
              <path d={curvePath(LANE_Y.deepseek)} stroke={DS} strokeWidth={2.5} fill="none" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - p} />
              <line x1={LANE_X0 - 28} x2={lerp(LANE_X0 - 28, 1840, tw(frame, A + f(5.4), A + f(6.0), 0, 1, inOut))} y1={LANE_Y.deepseek} y2={LANE_Y.deepseek} stroke={C.line} strokeWidth={1.5} />
            </g>
          );
        })()}
      </svg>

      {/* lane labels */}
      {BUILD_LANES.map((l) => {
        const first = DOTS.filter((d) => d.lane === l.id).sort((a, b) => a.k - b.k)[0];
        const a = settleAt(first.k) + 10;
        const p = tw(frame, a, a + 14, 0, 1, outExpo);
        const n = DOTS.filter((d) => d.lane === l.id && frame >= settleAt(d.k) + 12).length;
        return (
          <div key={l.id} style={{ position: "absolute", left: LANE_X0 - 28, top: LANE_Y[l.id] + LABEL_DY_OF[l.id] - 14, display: "flex", alignItems: "baseline", gap: 14, opacity: p, transform: `translateY(${(1 - p) * 10}px)`, whiteSpace: "nowrap" }}>
            <span style={{ fontFamily: FONT, fontWeight: 600, fontSize: 30, color: C.ink }}>{l.name}</span>
            <span style={{ fontFamily: MONO, fontSize: 24, color: C.ink, minWidth: 150 }}>
              {n} {n === 1 ? "agent" : "agents"}
            </span>
            <span style={{ fontFamily: FONT, fontSize: 24, color: C.ink3 }}>{l.did}</span>
          </div>
        );
      })}
      <DeepSeekLabel />

      {/* agent dots */}
      {DOTS.map((d) => {
        const p1 = crit(frame, burstAt(d.i));
        if (p1 <= 0.001) return null;
        const p2 = crit(frame, settleAt(d.k));
        // fan out from the orchestrator, then settle into the lane on a gentle arc
        const bx = lerp(ORCH_C.x, d.rx, p1), by = lerp(ORCH_C.y, d.ry, p1);
        const x = lerp(bx, d.lx, p2);
        const y = lerp(by, d.ly, p2) - Math.sin(Math.PI * p2) * 36;
        const big = d.d >= 60;
        const lab = tw(frame, settleAt(d.k) + 14, settleAt(d.k) + 26);
        return (
          <div key={d.id} style={{ position: "absolute", left: x - d.d / 2, top: y - d.d / 2, width: d.d, height: d.d }}>
            <div style={{ position: "absolute", inset: 0, borderRadius: "50%", background: CLAUDE, transform: `scale(${0.3 + 0.7 * p1})`, opacity: Math.min(1, p1 * 2) }} />
            {big ? (
              <>
                <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: MONO, fontSize: 19, color: C.paper, opacity: lab }}>{d.calls}</div>
                <div style={{ position: "absolute", left: -40, right: -40, top: d.d + 8, textAlign: "center", fontFamily: MONO, fontSize: 15, color: C.ink3, opacity: lab }}>{short(d.id)}</div>
              </>
            ) : null}
          </div>
        );
      })}

      {/* the DeepSeek stream: one dot per orchestrator turn Nexus Auto sent to DeepSeek */}
      {Array.from({ length: DS_N }, (_, i) => {
        const s = streamAt(i);
        if (frame < s) return null;
        const t = Math.min(1, (frame - s) / STREAM_T);
        const c = curve(LANE_Y.deepseek);
        const col = i % DS_COLS, row = Math.floor(i / DS_COLS);
        const gx = LANE_X0 + 6 + col * 16, gy = LANE_Y.deepseek - 9 + row * 18;
        let pt: number[];
        if (t < 0.7) pt = cubic(c.p0, c.p1, c.p2, c.p3, inOut(t / 0.7));
        else { const q = inOut((t - 0.7) / 0.3); pt = [lerp(c.p3[0], gx, q), lerp(c.p3[1], gy, q)]; }
        return <div key={i} style={{ position: "absolute", left: pt[0] - 5, top: pt[1] - 5, width: 10, height: 10, borderRadius: 5, background: DS }} />;
      })}
      <AutoChip />

      {/* the orchestrator (the terminal window becomes it) */}
      <div style={{ opacity: frame >= O + f(0.6) ? 1 : 0, position: "absolute", left: ox - ORCH.w / 2, top: oy - ORCH.h / 2, width: ORCH.w, height: ORCH.h, borderRadius: ORCH.h / 2, background: C.ink, boxShadow: shadowLg, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <span style={{ fontFamily: FONT, fontWeight: 600, fontSize: 30, color: C.paper, opacity: nodeIn }}>Orchestrator</span>
      </div>
      <div style={{ position: "absolute", left: ox - 200, width: 400, top: oy + ORCH.h / 2 + 28, textAlign: "center", opacity: counterIn }}>
        <div style={{ fontFamily: MONO, fontSize: 52, color: C.ink, letterSpacing: "-0.02em" }}>{num(total)}</div>
        <div style={{ fontFamily: FONT, fontSize: 22, color: C.ink3, marginTop: 2 }}>calls through Nexus</div>
      </div>
    </AbsoluteFill>
  );
};

const DeepSeekLabel: React.FC = () => {
  const frame = useCurrentFrame();
  const a = A + f(5.25);
  const p = tw(frame, a, a + 10);
  if (p <= 0) return null;
  return (
    <div style={{ position: "absolute", left: LANE_X0 - 28, top: LANE_Y.deepseek + LABEL_DY - 14, display: "flex", alignItems: "baseline", gap: 14, opacity: p, whiteSpace: "nowrap" }}>
      <span style={{ fontFamily: FONT, fontWeight: 600, fontSize: 30, color: C.ink }}>DeepSeek V4.1 Flash</span>
      {/* the turn count is the big kinetic figure above (EightyEight) */}
      <span style={{ fontFamily: FONT, fontSize: 24, color: C.ink3 }}>the orchestrator's own routine work</span>
    </div>
  );
};

const AutoChip: React.FC = () => {
  const frame = useCurrentFrame();
  const p = crit(frame, A + f(5.3));
  if (p <= 0.001) return null;
  const c = curve(LANE_Y.deepseek);
  const [x, y] = cubic(c.p0, c.p1, c.p2, c.p3, 0.5);
  return (
    <div style={{ position: "absolute", left: x, top: y, transform: `translate(-50%, -50%) scale(${0.85 + 0.15 * p})`, opacity: p, padding: "8px 16px", borderRadius: 10, background: C.ink, color: C.paper, fontFamily: MONO, fontSize: 22, whiteSpace: "nowrap", boxShadow: shadow }}>
      Nexus Auto
    </div>
  );
};

/* ---------- 3 · the usage table, and the row that lifts out ---------- */

const PANEL = { x: 400, y: 150, w: 1120, h: 650 };
const ROW_H = 40;
const BODY_TOP = 44 + 132;
const VISIBLE = 11;
const DS_ROW = USAGE.findIndex((r) => r.id === "Parent" && r.model.startsWith("deepseek"));

const UsagePanel: React.FC = () => {
  const frame = useCurrentFrame();
  if (frame < A - 2 || frame > A + f(5.4)) return null;
  const enter = crit(frame, A);
  const exit = tw(frame, A + f(3.3), A + f(3.9), 0, 1, inOut);
  const maxOff = (USAGE.length - VISIBLE) * ROW_H;
  const off = maxOff * (1 - tw(frame, A + f(0.35), A + f(2.5), 0, 1, inOut));
  const hi = tw(frame, A + f(2.6), A + f(2.9));
  const col = (m: string) => (m.startsWith("deepseek") ? DS : CLAUDE);
  return (
    <>
      <div style={{ position: "absolute", left: PANEL.x, top: PANEL.y, width: PANEL.w, height: PANEL.h, borderRadius: 16, background: C.paper, border: `1px solid ${C.line2}`, boxShadow: shadowLg, overflow: "hidden", opacity: enter * (1 - exit), transform: `translateY(${(1 - enter) * 30 + exit * 12}px)` }}>
        <div style={{ height: 44, background: C.well, borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center", gap: 8, paddingLeft: 18 }}>
          {[0, 1, 2].map((i) => <div key={i} style={{ width: 12, height: 12, borderRadius: 6, background: C.line2 }} />)}
        </div>
        <div style={{ position: "absolute", left: 40, top: 44 + 26, fontFamily: MONO, fontSize: 26, color: C.ink }}>
          <span style={{ color: C.ink3 }}>$ </span>nexus claude usage
        </div>
        <div style={{ position: "absolute", left: 40, right: 40, top: 44 + 84, height: 44, display: "flex", alignItems: "center", fontFamily: MONO, fontSize: 18, color: C.ink3, borderBottom: `1px solid ${C.line}` }}>
          <span style={{ width: 260 }}>Parent/Sub-agent</span>
          <span style={{ flex: 1 }}>Model</span>
          <span>Calls</span>
        </div>
        <div style={{ position: "absolute", left: 24, right: 24, top: BODY_TOP, height: VISIBLE * ROW_H, overflow: "hidden" }}>
          <div style={{ transform: `translateY(${-off}px)` }}>
            {USAGE.map((r, i) => {
              const isDs = r.id === "Parent" && r.model.startsWith("deepseek");
              return (
                <div key={i} style={{ position: "relative", height: ROW_H, display: "flex", alignItems: "center", padding: "0 16px", fontFamily: MONO, fontSize: 22, color: C.ink }}>
                  {isDs ? <div style={{ position: "absolute", inset: "2px 0", borderRadius: 8, background: C.butter, opacity: hi }} /> : null}
                  <span style={{ position: "relative", width: 260, color: r.id === "Parent" ? C.ink : C.ink2 }}>{short(r.id)}</span>
                  <span style={{ position: "relative", flex: 1, display: "flex", alignItems: "center", gap: 12 }}>
                    <span style={{ width: 10, height: 10, borderRadius: 5, background: col(r.model) }} />
                    {r.model}
                  </span>
                  <span style={{ position: "relative" }}>{num(r.calls)}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <LiftedRow />
    </>
  );
};

/** The two DeepSeek rows lift out of the table as one: the orchestrator's turns Nexus Auto served with DeepSeek. */
const LiftedRow: React.FC = () => {
  const frame = useCurrentFrame();
  const a = A + f(3.0);
  if (frame < a) return null;
  const up = crit(frame, a);
  const fly = tw(frame, A + f(4.5), A + f(5.3), 0, 1, inOut);
  const W = 1040, H = 116;
  const from = { x: PANEL.x + 24, y: PANEL.y + BODY_TOP + DS_ROW * ROW_H, w: PANEL.w - 48 };
  const mid = { x: 960 - W / 2, y: 410 };
  const to = { x: LANE_X0 - 28, y: LANE_Y.deepseek + LABEL_DY - 14 - 30 };
  const s0 = from.w / W, s2 = 0.62;
  const x = fly > 0 ? lerp(mid.x, to.x, fly) : lerp(from.x, mid.x, up);
  const y = fly > 0 ? lerp(mid.y, to.y, fly) : lerp(from.y - (H - ROW_H * 2) / 2, mid.y, up);
  const s = fly > 0 ? lerp(1, s2, fly) : lerp(s0 * 0.98, 1, up);
  const merged = Math.round(lerp(AUTO_ROWS[AUTO_ROWS.length - 1].calls, AUTO_CALLS, tw(frame, a + 6, a + 20)));
  const o = 1 - tw(frame, A + f(5.05), A + f(5.35));
  if (o <= 0) return null;
  return (
    <div style={{ position: "absolute", left: x, top: y, width: W, height: H, transformOrigin: "0 0", transform: `scale(${s})`, opacity: o, borderRadius: 16, background: C.butter, boxShadow: shadowLg, display: "flex", alignItems: "center", gap: 20, padding: "0 40px", fontFamily: MONO, fontSize: 40, color: C.ink, whiteSpace: "nowrap" }}>
      <span>Parent</span>
      <span style={{ color: C.ink2 }}>·</span>
      <span style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <span style={{ width: 16, height: 16, borderRadius: 8, background: DS }} />
        deepseek-v4p1-flash
      </span>
      <span style={{ color: C.ink2 }}>·</span>
      <span>{merged} calls</span>
    </div>
  );
};

const AutoHeadline: React.FC = () => {
  const frame = useCurrentFrame();
  const a = A + f(6.0);
  if (frame < a - 2 || frame > D + f(0.6)) return null;
  return (
    <div style={{ position: "absolute", left: 0, right: 0, top: 92, textAlign: "center", fontFamily: FONT, fontWeight: 600, fontSize: 46, letterSpacing: "-0.015em", color: C.ink }}>
      <MaskText text={`Nexus Auto answered ${AUTO_CALLS} routine turns with an open model.`} at={a} out={D - 4} stagger={2} />
    </div>
  );
};

/* ---------- 4 · the dashboard ---------- */

const SAV = { src: "dash/savings.png", w: 2002, h: 1412 };
const BW = 1300;
const BK = BW / SAV.w;
const BX = (1920 - BW) / 2;
const BY = (1080 - (SAV.h * BK + BROWSER_BAR)) / 2;
/** dashboard image px -> base screen px */
const sp = (x: number, y: number): [number, number] => [BX + x * BK, BY + BROWSER_BAR + y * BK];

type Focus = { at: number; box: [number, number, number, number]; focus: [number, number]; z: number };
/** Each push lands (at + MOVE) on its spoken figure: "$54 saved" (B.saved), "$3 spent ... $57" (B.spent). */
const MOVE = 1.1;
const FOCI: Focus[] = [
  { at: B.saved - B.dash - MOVE, box: [58, 262, 238, 362], focus: [420, 330], z: 2.0 },
];
/** "$54 saved" holds until "$3 spent ..." where the dashboard steps back under the kinetic figures. */
const FOCUS_END = B.spent - B.dash;
/** The dashboard leaves after "... on Claude Opus." and the build ledger settles for the hand-off to the next part. */
const DASH_OUT = B.end - B.dash - 1.0;

const Dashboard: React.FC = () => {
  const frame = useCurrentFrame();
  if (frame < D) return null;
  const t = frame - D;
  const enter = crit(frame, D + 6);
  const out = tw(t, f(DASH_OUT), f(DASH_OUT + 0.5), 0, 1, inOut);
  const keys = [
    { at: 0, dur: 1, fx: 960, fy: 540, z: 1 },
    ...FOCI.map((k) => {
      const [fx, fy] = sp(k.focus[0], k.focus[1]);
      return { at: f(k.at), dur: f(MOVE), fx, fy, z: k.z };
    }),
  ];
  const bounds = { x: BX, y: BY + BROWSER_BAR, w: BW, h: SAV.h * BK };
  const cam = camTrack(keys, t, bounds);
  const active = [...FOCI].reverse().findIndex((k) => t >= f(k.at + MOVE));
  const ai = active === -1 ? -1 : FOCI.length - 1 - active;
  return (
    <AbsoluteFill style={{ opacity: 1 - out }}>
      <AbsoluteFill style={camStyle(cam)}>
        <div style={{ position: "absolute", inset: 0, opacity: Math.min(1, enter * 1.4), transform: `translateY(${(1 - enter) * 120}px)` }}>
          <Browser x={BX} y={BY} w={BW} url="nexus.fireworks.ai/savings" src={SAV.src} srcW={SAV.w} srcH={SAV.h}>
            {/* The dashboard card says "this month"; the data is two days, so the label is restated as what it is. */}
            <div style={{ position: "absolute", left: 70 * BK, top: 184 * BK, width: 300 * BK, height: 38 * BK, background: "#F9F7F5", display: "flex", alignItems: "center", fontFamily: FONT, fontWeight: 500, fontSize: 20 * BK, color: "#464646", whiteSpace: "nowrap" }}>
              Saved in the last 2 days
            </div>
            {FOCI.map((k, i) => {
              const a = f(k.at + MOVE) - 4;
              const next = FOCI[i + 1];
              const p = tw(t, a, a + 10, 0, 1, outExpo) * (next ? tw(t, f(next.at) - 6, f(next.at) + 4, 1, 0) : tw(t, f(FOCUS_END), f(FOCUS_END + 0.4), 1, 0));
              if (p <= 0) return null;
              const [x0, y0, x1, y1] = k.box;
              const pad = 14;
              return (
                <div key={i} style={{ position: "absolute", left: (x0 - pad) * BK, top: (y0 - pad) * BK, width: (x1 - x0 + 2 * pad) * BK, height: (y1 - y0 + 2 * pad) * BK, borderRadius: 10, background: C.butter, mixBlendMode: "multiply", opacity: p * 0.9, transformOrigin: "0 50%", transform: `scaleX(${0.6 + 0.4 * p})` }} />
              );
            })}
          </Browser>
        </div>
      </AbsoluteFill>
      {ai >= 0 ? <FocusLabel i={ai} t={t} cam={cam} /> : null}
      <div style={{ position: "absolute", left: 56, bottom: 52, padding: "6px 12px", borderRadius: 8, background: C.paper, border: `1px solid ${C.line}`, fontFamily: MONO, fontSize: 18, color: C.ink2, opacity: tw(t, f(2.6), f(3.0)) * (1 - out) }}>Nexus estimate at list prices</div>
    </AbsoluteFill>
  );
};

/** The figure under the highlight, restated large in screen space, counting up. */
const FocusLabel: React.FC<{ i: number; t: number; cam: ReturnType<typeof camTrack> }> = ({ i, t, cam }) => {
  const k = FOCI[i];
  const a = f(k.at + MOVE);
  const next = FOCI[i + 1];
  const p = tw(t, a, a + 12, 0, 1, outExpo) * (next ? tw(t, f(next.at) - 8, f(next.at), 1, 0) : tw(t, f(FOCUS_END - 0.2), f(FOCUS_END + 0.2), 1, 0));
  if (p <= 0) return null;
  const c = tw(t, a + 2, a + 26, 0, 1, outExpo);
  const [bx0] = camApply(cam, ...sp(k.box[0], k.box[1]));
  const [, by1] = camApply(cam, ...sp(k.box[2], k.box[3]));
  const big: React.CSSProperties = { fontFamily: MONO, fontSize: 52, color: C.ink, letterSpacing: "-0.02em" };
  const word: React.CSSProperties = { fontFamily: FONT, fontWeight: 600, fontSize: 40, color: C.ink, letterSpacing: "-0.01em" };
  const content =
    i === 0 ? (
      <>
        <span style={big}>${Math.round(54 * c)}</span>
        <span style={word}>saved in two days</span>
        <span style={{ ...word, color: C.ink3 }}>·</span>
        <span style={big}>{(94.4 * c).toFixed(1)}%</span>
      </>
    ) : i === 1 ? (
      <>
        <span style={big}>${Math.round(3 * c)}</span>
        <span style={word}>vs est.</span>
        <span style={big}>${Math.round(57 * c)}</span>
        <span style={word}>on Claude Opus 5.5</span>
      </>
    ) : (
      <>
        <span style={big}>{Math.round(85 * c)}%</span>
        <span style={word}>cache hit rate</span>
      </>
    );
  const below = by1 + 40;
  return (
    <div style={{ position: "absolute", left: Math.max(64, bx0 - 24), top: below, opacity: p, transform: `translateY(${(1 - p) * 14}px)`, display: "flex", alignItems: "baseline", gap: 18, padding: "18px 30px", borderRadius: 16, background: C.paper, border: `1px solid ${C.line2}`, boxShadow: shadowLg, whiteSpace: "nowrap" }}>
      {content}
    </div>
  );
};

/* ---------- kinetic figures: "88 turns -> DeepSeek" and "$3 vs est. $57" (said once, shown once) ---------- */

/** DeepSeek turns that have landed in their lane by this frame. */
const landed = (frame: number) => Array.from({ length: DS_N }, (_, i) => (frame >= streamAt(i) + STREAM_T ? 1 : 0)).reduce<number>((x, y) => x + y, 0);

const EightyEight: React.FC = () => {
  const frame = useCurrentFrame();
  // rises just before the first turn lands in the DeepSeek lane, then counts with the stream
  const a = streamAt(0) + STREAM_T - 10;
  if (frame < a || frame > D + 12) return null;
  return (
    <div style={{ position: "absolute", left: LANE_X0 - 28, top: 6 }}>
      <Kinetic at={a} out={D - 8} to={AUTO_CALLS} value={landed(frame)} size={150} inline label={<>routine turns, sent to DeepSeek</>} />
    </div>
  );
};

const SpentVsOpus: React.FC = () => {
  const frame = useCurrentFrame();
  const a = f(B.spent);
  const b = a + f(2.4); // "... an estimated $57" ($57 at 29.24)
  const end = D + f(DASH_OUT);
  if (frame < a - 6 || frame > end + 14) return null;
  // the figures leave first, then the veil lifts with the dashboard, so the two never mix
  const out = end - 12;
  const veil = tw(frame, a - 6, a + 10, 0, 1, inOut) * tw(frame, end, end + 12, 1, 0, inOut);
  const vs = tw(frame, b - 4, b + 10, 0, 1, outExpo);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ background: C.bg, opacity: veil * 0.95 }} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 96, transform: "translateY(-20px)" }}>
          <div style={{ width: 520 }}>
            <Kinetic at={a} out={out} to={3} prefix="$" size={260} label="spent, with Nexus Auto" countDur={14} />
          </div>
          <div style={{ width: 70, fontFamily: FONT, fontWeight: 500, fontSize: 56, color: C.ink3, marginTop: 92, opacity: vs * tw(frame, out, out + 12, 1, 0) }}>vs</div>
          <div style={{ width: 720 }}>
            <Kinetic at={b} out={out} to={57} prefix="$" size={260} color={C.ink3} label="estimated, all on Claude Opus 5.5" />
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/* ---------- 5 · the build ledger (handed to part 2's jobs) ---------- */

export const LEDGER_AT = { x: 96, y: 300 };
const Beads: React.FC<{ lane: LaneId }> = ({ lane }) => (
  <div style={{ display: "flex", alignItems: "center", gap: 3, height: 22 }}>
    {AGENTS.filter((a) => a.lane === lane).map((a) => {
      const d = 4 + 0.6 * Math.sqrt(a.calls);
      return <span key={a.id} style={{ width: d, height: d, borderRadius: d / 2, background: CLAUDE, flex: "none" }} />;
    })}
  </div>
);

export const BuildLedgerCard: React.FC = () => (
  <Card style={{ position: "relative", width: 600, height: 420, padding: "32px 36px", boxSizing: "border-box", boxShadow: shadowLg }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
      <span style={{ fontFamily: FONT, fontWeight: 600, fontSize: 32, color: C.ink }}>The build</span>
      <span style={{ fontFamily: MONO, fontSize: 20, color: C.ink3 }}>{num(TOTAL_CALLS)} calls</span>
    </div>
    <div style={{ marginTop: 18 }}>
      {BUILD_LANES.map((l) => (
        <div key={l.id} style={{ padding: "12px 0", borderTop: `1px solid ${C.line}` }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", fontFamily: FONT, fontSize: 24, color: C.ink }}>
            <span>{l.name}</span>
            <span style={{ fontFamily: MONO, fontSize: 20, color: C.ink2 }}>{laneCount(l.id)} agents</span>
          </div>
          <Beads lane={l.id} />
        </div>
      ))}
      <div style={{ padding: "12px 0", borderTop: `1px solid ${C.line}` }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", fontFamily: FONT, fontSize: 24, color: C.ink }}>
          <span style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
            DeepSeek V4.1 Flash
            <span style={{ fontFamily: MONO, fontSize: 15, color: C.paper, background: C.ink, borderRadius: 6, padding: "2px 8px" }}>Nexus Auto</span>
          </span>
          <span style={{ fontFamily: MONO, fontSize: 20, color: C.ink2 }}>{AUTO_CALLS} turns</span>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 2, width: 46 * 6, marginTop: 6 }}>
          {Array.from({ length: AUTO_CALLS }, (_, i) => <span key={i} style={{ width: 4, height: 4, borderRadius: 2, background: DS }} />)}
        </div>
      </div>
    </div>
  </Card>
);

const LedgerOut: React.FC = () => {
  const frame = useCurrentFrame();
  const a = D + f(DASH_OUT + 0.2);
  if (frame < a) return null;
  const p = tw(frame, a, f(B.end) - 3, 0, 1, outExpo);
  return (
    <div style={{ position: "absolute", left: LEDGER_AT.x, top: LEDGER_AT.y, opacity: p, transform: `translateY(${(1 - p) * 24}px)` }}>
      <BuildLedgerCard />
    </div>
  );
};

export const Part2Build: React.FC<{ subtitles?: boolean }> = ({ subtitles = true }) => (
  <AbsoluteFill style={{ background: C.bg }}>
    <OrgChart />
    <Terminal />
    <UsagePanel />
    <Dashboard />
    <EightyEight />
    <SpentVsOpus />
    <LedgerOut />
    {subtitles ? <Subtitles part="build" /> : null}
  </AbsoluteFill>
);
