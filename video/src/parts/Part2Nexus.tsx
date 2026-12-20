import React from "react";
import { AbsoluteFill, Img, OffthreadVideo, staticFile, useCurrentFrame } from "remotion";
import media from "../data/media.json";
import { BuildLedgerCard, LEDGER_AT } from "./Part2Build";
import { C, FAMILY, FONT, MONO, shadow, shadowLg } from "../theme";
import { Cut, Frame, PropArt, STAGE } from "../components/Art";
import { inOut, lerp, money, outExpo, secs, spr, sprSoft, tw } from "../lib/anim";
import { BEATS, f } from "../timing";
import { Card } from "../components/Shot";
import { MaskText } from "../components/MaskText";
import { Subtitles } from "../components/Subtitles";
import { Plane, PLANES, W as FW, H as FH } from "../components/FilmLayers";
import { ROSA_SCRIPT } from "../data/constants";
import { JOBS, LANES, TOTALS } from "../data/ledger";

const B = BEATS.nexus;

/* geometry */
const HUB = { cx: 1112, cy: 532, w: 304, h: 152 };
const LANE = { x: 1400, w: 400, h: 132, gap: 24 };
const LANE_CY = HUB.cy - 96;
const laneY = (i: number) => LANE_CY - ((LANES.length - 1) * (LANE.h + LANE.gap)) / 2 + i * (LANE.h + LANE.gap);
const TOTALS_Y = laneY(LANES.length - 1) + LANE.h / 2 + 48;

const DISPATCH = (i: number) => f(B.route) + 8 + i * 6;
const TRAVEL = 24;

const cubic = (p0: number[], p1: number[], p2: number[], p3: number[], t: number) => {
  const u = 1 - t;
  return [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]);
};

/* ---------- the jobs, each as its real artifact ---------- */

type Kind = "script" | "place" | "character" | "prop" | "stage" | "edit";
type Slot = { id: string; kind: Kind; x: number; y: number; w: number; h: number; token: number; group: Group };
type Group = "read" | "design" | "stage" | "edit";
const SLOTS: Slot[] = [
  { id: "script", kind: "script", x: 72, y: 172, w: 300, h: 396, token: 64, group: "read" },
  { id: "street", kind: "place", x: 400, y: 172, w: 256, h: 144, token: 96, group: "design" },
  { id: "bakery", kind: "place", x: 672, y: 172, w: 256, h: 144, token: 96, group: "design" },
  { id: "rosa", kind: "character", x: 400, y: 332, w: 120, h: 236, token: 80, group: "design" },
  { id: "neighbours", kind: "character", x: 532, y: 332, w: 176, h: 236, token: 80, group: "design" },
  { id: "old_oven", kind: "prop", x: 720, y: 332, w: 100, h: 112, token: 50, group: "design" },
  { id: "new_oven", kind: "prop", x: 828, y: 332, w: 100, h: 112, token: 50, group: "design" },
  { id: "bread", kind: "prop", x: 720, y: 456, w: 208, h: 112, token: 50, group: "design" },
  ...[1, 2, 3, 4, 5].map((n, i): Slot => ({ id: `stage${n}`, kind: "stage", x: 72 + i * 174, y: 624, w: 160, h: 90, token: 58, group: "stage" })),
  { id: "edit1", kind: "edit", x: 72, y: 772, w: 380, h: 58, token: 32, group: "edit" },
  { id: "edit2", kind: "edit", x: 468, y: 772, w: 460, h: 58, token: 32, group: "edit" },
];
const GROUPS: { id: Group; label: string; x: number; y: number; at: number }[] = [
  { id: "read", label: "Read the script", x: 72, y: 136, at: 3.9 },
  { id: "design", label: "Design the cast and places", x: 400, y: 136, at: 4.7 },
  { id: "stage", label: "Stage each scene", x: 72, y: 588, at: 5.7 },
  { id: "edit", label: "Edits", x: 72, y: 736, at: 6.5 },
];
const slotFor = (label: string): Slot => {
  const l = label.toLowerCase();
  const id = l.startsWith("read") ? "script"
    : l.includes("stage scene") ? `stage${l.replace(/\D/g, "")}`
    : l.includes("note on rosa") ? "edit1"
    : l.includes("note on") ? "edit2"
    : l.includes("new oven") ? "new_oven" : l.includes("old oven") ? "old_oven" : l.includes("bread") ? "bread"
    : l.includes("neighbour") ? "neighbours" : l.includes("rosa") ? "rosa" : l.includes("street") ? "street" : "bakery";
  return SLOTS.find((s) => s.id === id)!;
};
const EDITS: Record<string, string> = { edit1: "Make her whole apron bright red", edit2: "Swap the bookcase for shelves of bread" };
const PLANE_SETS: Record<string, string[]> = { street: ["sky", "far", "mid", "floor", "front"], bakery: ["sky", "far", "wall", "floor", "light"] };
const NEIGH = [0, 1, 2, 3];

/** Times (part-relative seconds) when each kind of artifact is made, in step with the narration. */
const T = { slots: 2.8, read: 3.9, design: 4.7, stage: 5.7, edit: 6.5, apron: 6.8 };

/** Draw-on reveal: the art wipes in top to bottom behind a pencil line. */
const DrawOn: React.FC<{ p: number; children: React.ReactNode }> = ({ p, children }) => (
  <>
    <div style={{ position: "absolute", inset: 0, clipPath: `inset(0 0 ${(1 - p) * 100}% 0)` }}>{children}</div>
    {p > 0.02 && p < 0.98 ? <div style={{ position: "absolute", left: 6, right: 6, top: `${p * 100}%`, height: 2, background: C.ink, opacity: 0.7 }} /> : null}
  </>
);

/** The artifact itself, drawn into a w x h box (used by the slot and, small, by its token). */
const Artifact: React.FC<{ slot: Slot; frame: number; w: number; h: number; mini?: boolean }> = ({ slot, frame, w, h, mini }) => {
  const at = (s: number) => f(s);
  switch (slot.kind) {
    case "place": {
      const planes = PLANE_SETS[slot.id];
      const base = at(T.design) + (slot.id === "bakery" ? 3 : 0);
      return (
        <>
          {planes.map((pl, k) => {
            const p = mini ? 1 : spr(frame, base + k * 5, { damping: 18, stiffness: 170 });
            return <Frame key={pl} src={`art/planes/${slot.id}_${pl}.png`} w={w} h={h} style={{ opacity: Math.min(1, p * 1.6), transform: `translateY(${(1 - p) * -22}px)` }} />;
          })}
        </>
      );
    }
    case "character": {
      const isRosa = slot.id === "rosa";
      if (isRosa) {
        const p = mini ? 1 : tw(frame, at(T.design) + 4, at(T.design) + 22, 0, 1, inOut);
        const red = tw(frame, at(T.apron), at(T.apron) + 10);
        const s = (h * 0.88) / 210;
        return (
          <DrawOn p={p}>
            <Cut name="rosa" x={w / 2} y={h * 0.96} s={s} />
            <Cut name="rosa_red" x={w / 2} y={h * 0.96} s={s} style={{ opacity: red }} />
          </DrawOn>
        );
      }
      const s = (h * 0.8) / 236;
      return (
        <>
          {NEIGH.map((k) => {
            const p = mini ? 1 : tw(frame, at(T.design) + 8 + k * 3, at(T.design) + 24 + k * 3, 0, 1, inOut);
            return (
              <div key={k} style={{ position: "absolute", inset: 0 }}>
                <DrawOn p={p}>
                  <Cut name={`neigh${k}`} x={w * (0.2 + k * 0.2)} y={h * (0.93 - (k % 2) * 0.03)} s={s} />
                </DrawOn>
              </div>
            );
          })}
        </>
      );
    }
    case "prop": {
      const order = ["old_oven", "new_oven", "bread"].indexOf(slot.id);
      const p = mini ? 1 : tw(frame, at(T.design) + 18 + order * 4, at(T.design) + 32 + order * 4, 0, 1, inOut);
      const pad = slot.id === "bread" ? 0.22 : 0.14;
      return (
        <DrawOn p={p}>
          <div style={{ position: "absolute", left: w * pad, top: h * 0.12, width: w * (1 - pad * 2), height: h * 0.78 }}>
            <PropArt name={slot.id as "bread"} w={w * (1 - pad * 2)} h={h * 0.78} />
          </div>
        </DrawOn>
      );
    }
    case "stage": {
      const n = Number(slot.id.slice(5));
      const i = n - 1;
      const bgIn = mini ? 1 : tw(frame, at(T.stage) + i * 3, at(T.stage) + i * 3 + 8);
      const k = w / 1920;
      return (
        <>
          <Frame src={`art/bg/scene-${n}.jpg`} w={w} h={h} style={{ opacity: bgIn }} />
          {STAGE[String(n)].map((a, j) => {
            const p = mini ? 1 : spr(frame, at(T.stage) + 4 + i * 3 + j * 2, { damping: 16, stiffness: 170 });
            const dir = a.x < 960 ? -1 : 1;
            return (
              <Img key={a.f} src={staticFile(`art/stage/${a.f}.svg`)} style={{ position: "absolute", left: 0, top: 0, width: w, height: h, opacity: Math.min(1, p * 2), transform: `translateX(${(1 - p) * dir * 1100 * k}px)` }} />
            );
          })}
        </>
      );
    }
    default:
      return null;
  }
};

const ScriptPage: React.FC<{ frame: number; small: number; big: number }> = ({ frame, small, big }) => (
  <>
    <div style={{ opacity: big, position: "absolute", left: 56, top: 48, right: 56 }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 16 }}>
        <div style={{ fontFamily: FONT, fontWeight: 600, fontSize: 32, color: C.ink }}>Rosa's New Oven</div>
        <div style={{ fontFamily: MONO, fontSize: 20, color: C.ink3 }}>5 lines</div>
      </div>
      <div style={{ marginTop: 32 }}>
        {ROSA_SCRIPT.map((l, i) => (
          <div key={i} style={{ display: "flex", gap: 24, marginBottom: 20, fontFamily: FONT, fontSize: 30, lineHeight: 1.35, color: C.ink }}>
            <span style={{ fontFamily: MONO, fontSize: 20, color: C.ink3, width: 16, paddingTop: 8 }}>{i + 1}</span>
            <MaskText text={l} at={4 + i * 5} stagger={1} dur={20} />
          </div>
        ))}
      </div>
    </div>
    <div style={{ opacity: small, position: "absolute", left: 24, top: 22, right: 22 }}>
      <div style={{ fontFamily: FONT, fontWeight: 600, fontSize: 19, color: C.ink }}>Rosa's New Oven</div>
      <div style={{ marginTop: 14 }}>
        {ROSA_SCRIPT.map((l, i) => {
          const a = f(T.read) + i * 6;
          const hi = tw(frame, a, a + 5) * tw(frame, a + 12, a + 20, 1, 0.0);
          const done = tw(frame, a + 4, a + 10);
          return (
            <div key={i} style={{ position: "relative", display: "flex", gap: 10, marginBottom: 9, fontFamily: FONT, fontSize: 15.5, lineHeight: 1.36, color: C.ink }}>
              <div style={{ position: "absolute", inset: "-3px -8px", borderRadius: 6, background: C.butter, opacity: hi }} />
              <span style={{ position: "relative", fontFamily: MONO, fontSize: 12, color: C.ink3, width: 10, paddingTop: 3 }}>{i + 1}</span>
              <span style={{ position: "relative" }}>{l}</span>
              <div style={{ position: "absolute", left: -14, top: 7, width: 6, height: 6, borderRadius: 3, background: C.ink, opacity: done }} />
            </div>
          );
        })}
      </div>
    </div>
  </>
);

const Bubble: React.FC<{ text: string; w: number; h: number }> = ({ text, w, h }) => (
  <div style={{ position: "absolute", left: 0, top: 0, width: w, height: h, borderRadius: 18, borderBottomLeftRadius: 6, background: C.ink, color: C.paper, display: "flex", alignItems: "center", padding: "0 22px", fontFamily: FONT, fontSize: 21, fontWeight: 500, whiteSpace: "nowrap" }}>
    {text}
  </div>
);

const Token: React.FC<{ slot: Slot; frame: number; border: string }> = ({ slot, frame, border }) => {
  const z = slot.token;
  if (slot.kind === "edit") {
    return (
      <div style={{ width: z * 1.5, height: z, borderRadius: 12, borderBottomLeftRadius: 4, background: C.ink, border: `3px solid ${border}`, display: "flex", flexDirection: "column", justifyContent: "center", gap: 4, padding: "0 7px" }}>
        <div style={{ height: 3, borderRadius: 2, background: C.paper, width: "80%" }} />
        <div style={{ height: 3, borderRadius: 2, background: C.paper, width: "50%" }} />
      </div>
    );
  }
  const wide = slot.kind === "place" || slot.kind === "stage";
  const w = wide ? z * 1.25 : z, h = wide ? (z * 1.25 * 9) / 16 + 10 : z;
  return (
    <div style={{ width: w, height: h, borderRadius: 10, background: C.paper, border: `3px solid ${border}`, overflow: "hidden", position: "relative", boxShadow: shadow }}>
      {slot.kind === "script" ? (
        <div style={{ position: "absolute", inset: 8, display: "flex", flexDirection: "column", gap: 5 }}>
          {[0.9, 0.7, 0.85, 0.6, 0.8].map((k, i) => <div key={i} style={{ height: 4, borderRadius: 2, width: `${k * 100}%`, background: C.ink2 }} />)}
        </div>
      ) : (
        <Artifact slot={slot} frame={frame} w={w - 6} h={h - 6} mini />
      )}
    </div>
  );
};

const Ledger: React.FC = () => {
  const frame = useCurrentFrame();
  const split = f(B.split);
  const exit = tw(frame, f(B.layers) - 12, f(B.layers) + 2, 0, 1, inOut);

  /* script card -> its slot */
  const m = tw(frame, split, split + 22, 0, 1, inOut);
  const SC = SLOTS[0];
  const cardFrom = { x: 940, y: 236, w: 900, h: 560 }; // right of the build ledger
  const card = { x: lerp(cardFrom.x, SC.x, m), y: lerp(cardFrom.y, SC.y, m), w: lerp(cardFrom.w, SC.w, m), h: lerp(cardFrom.h, SC.h, m) };
  const cardIn = sprSoft(frame, 6);
  const scriptOut = tw(frame, split, split + 7, 1, 0);
  const scriptSmall = tw(frame, split + 7, split + 16);

  /* hub */
  const hubIn = spr(frame, f(B.hub), { damping: 16 });
  const settle = tw(frame, f(B.route) - 24, f(B.route) + 4, 0, 1, inOut);
  const hubX = lerp(1640, HUB.cx, settle);
  /* while the jobs are being made the desk fills the frame; it settles back when routing starts */
  const gs = 1 + 0.15 * tw(frame, split, split + 22, 0, 1, inOut) * (1 - settle);
  const pulses = JOBS.map((_, i) => DISPATCH(i) + TRAVEL / 2).filter((p) => frame >= p && frame < p + 10);
  const pulse = pulses.length ? 1 + 0.03 * (1 - (frame - pulses[pulses.length - 1]) / 10) : 1;

  /* tokens + arrivals */
  const arrived = JOBS.map((_, i) => frame >= DISPATCH(i) + TRAVEL);
  const total = JOBS.reduce((a, j, i) => (arrived[i] ? { n: a.n + 1, ms: a.ms + j.ms, cost: a.cost + j.cost } : a), { n: 0, ms: 0, cost: 0 });
  const lanesIn = tw(frame, f(B.route) - 12, f(B.route) + 6, 0, 1, outExpo);
  const compare = f(B.compare);
  const jobOf = (slot: Slot) => JOBS.findIndex((j) => slotFor(j.label).id === slot.id);

  return (
    <AbsoluteFill style={{ opacity: 1 - exit, transform: `translateX(${-exit * 60}px)` }}>
      {/* connectors */}
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
        {LANES.map((l, i) => (
          <path
            key={l.model}
            d={`M${HUB.cx + HUB.w / 2},${HUB.cy} C${HUB.cx + HUB.w / 2 + 60},${HUB.cy} ${LANE.x - 60},${laneY(i)} ${LANE.x},${laneY(i)}`}
            stroke={C.line2} strokeWidth={2} fill="none" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - lanesIn}
          />
        ))}
      </svg>

      <div style={{ position: "absolute", inset: 0, transform: `scale(${gs})`, transformOrigin: "72px 120px" }}>
      {/* group labels, lit as the narration names them */}
      {GROUPS.map((g, i) => {
        const o = tw(frame, f(T.slots) + i * 3, f(T.slots) + i * 3 + 10);
        const hi = tw(frame, f(g.at), f(g.at) + 6) * tw(frame, f(g.at) + 36, f(g.at) + 46, 1, 0);
        return (
          <div key={g.id} style={{ position: "absolute", left: g.x - 8, top: g.y - 4, padding: "4px 8px", borderRadius: 6, background: `rgba(240,220,152,${hi})`, fontFamily: MONO, fontSize: 17, color: hi > 0.3 ? C.ink : C.ink3, opacity: o }}>
            {g.label}
          </div>
        );
      })}

      {/* slots: placeholders first ("many jobs, very different sizes"), then the artifact itself */}
      {SLOTS.map((slot, si) => {
        if (slot.kind === "script") return null;
        const ph = spr(frame, f(T.slots) + si * 1.6, { damping: 20, stiffness: 190 });
        if (ph <= 0.001) return null;
        const ji = jobOf(slot);
        const d = ji >= 0 ? DISPATCH(ji) : 9999;
        const lift = tw(frame, d - 4, d, 0, 1) * tw(frame, d + 6, d + 14, 1, 0);
        const land = d + TRAVEL;
        const stamp = tw(frame, land, land + 10, 0, 1, outExpo);
        const job = ji >= 0 ? JOBS[ji] : null;
        const fam = job ? FAMILY[job.family] ?? FAMILY.other : FAMILY.other;
        const isEdit = slot.kind === "edit";
        const eIn = isEdit ? spr(frame, f(T.edit) + (slot.id === "edit2" ? 9 : 0), { damping: 15, stiffness: 200 }) : 1;
        return (
          <div key={slot.id} style={{ position: "absolute", left: slot.x, top: slot.y, width: slot.w, height: slot.h, opacity: Math.min(1, ph * 1.4), transform: `scale(${(0.94 + 0.06 * ph) * (1 - lift * 0.04)})` }}>
            <div style={{ position: "absolute", inset: 0, borderRadius: isEdit ? 18 : 12, border: `1.5px dashed ${C.line2}`, opacity: isEdit ? 1 - eIn : 1 }} />
            {isEdit ? (
              <div style={{ position: "absolute", inset: 0, opacity: Math.min(1, eIn * 1.5), transform: `translateY(${(1 - eIn) * 14}px) scale(${0.9 + 0.1 * eIn})`, transformOrigin: "left bottom" }}>
                <Bubble text={EDITS[slot.id]} w={slot.w} h={slot.h} />
              </div>
            ) : (
              <div style={{ position: "absolute", inset: 0, borderRadius: slot.kind === "stage" ? 8 : 12, overflow: "hidden", background: slot.kind === "stage" || slot.kind === "place" ? C.well : C.paper, border: slot.kind === "stage" || slot.kind === "place" ? undefined : `1px solid ${C.line}` }}>
                <Artifact slot={slot} frame={frame} w={slot.w} h={slot.h} />
              </div>
            )}
            {job ? (
              <div style={{ position: "absolute", right: 6, bottom: isEdit ? -34 : 6, display: "flex", alignItems: "center", gap: 6, padding: "3px 8px", borderRadius: 7, background: C.paper, border: `1px solid ${C.line}`, fontFamily: MONO, fontSize: 14, color: C.ink, opacity: stamp, transform: `translateY(${(1 - stamp) * 6}px)` }}>
                <span style={{ width: 8, height: 8, borderRadius: 4, background: fam.dot }} />
                {secs(job.ms)}
              </div>
            ) : null}
          </div>
        );
      })}

      {/* script card */}
      <Card style={{ left: card.x, top: card.y, width: card.w, height: card.h, opacity: cardIn, transform: `translateY(${(1 - cardIn) * 24}px)`, boxShadow: m < 1 ? shadowLg : undefined, overflow: "hidden" }}>
        <ScriptPage frame={frame} small={scriptSmall} big={scriptOut} />
        {(() => {
          const d = DISPATCH(0), land = d + TRAVEL;
          const stamp = tw(frame, land, land + 10, 0, 1, outExpo);
          const fam = FAMILY[JOBS[0].family] ?? FAMILY.other;
          return (
            <div style={{ position: "absolute", right: 6, bottom: 6, display: "flex", alignItems: "center", gap: 6, padding: "3px 8px", borderRadius: 7, background: C.paper, border: `1px solid ${C.line}`, fontFamily: MONO, fontSize: 14, color: C.ink, opacity: stamp }}>
              <span style={{ width: 8, height: 8, borderRadius: 4, background: fam.dot }} />
              {secs(JOBS[0].ms)}
            </div>
          );
        })()}
      </Card>
      </div>

      {/* hub */}
      <div
        style={{
          position: "absolute", left: hubX - HUB.w / 2, top: HUB.cy - HUB.h / 2, width: HUB.w, height: HUB.h, borderRadius: 20, background: C.ink, color: C.paper,
          display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10,
          opacity: Math.min(1, hubIn * 1.4), transform: `scale(${(0.9 + 0.1 * hubIn) * pulse})`, boxShadow: shadowLg,
        }}
      >
        <div style={{ fontFamily: FONT, fontWeight: 600, fontSize: 34, letterSpacing: "-0.01em" }}>Fireworks Nexus</div>
        <div style={{ fontFamily: MONO, fontSize: 22, color: "#CFC8BA" }}>model: "auto"</div>
      </div>

      {/* lanes */}
      {LANES.map((l, i) => {
        const jobs = JOBS.map((j, k) => ({ j, k })).filter(({ j }) => j.model === l.model);
        const done = jobs.filter(({ k }) => arrived[k]);
        const last = done.length ? DISPATCH(done[done.length - 1].k) + TRAVEL : -99;
        const bump = frame - last < 10 ? 1 + 0.02 * (1 - (frame - last) / 10) : 1;
        const cost = done.reduce((a, { j }) => a + j.cost, 0);
        const fam = FAMILY[l.family] ?? FAMILY.other;
        return (
          <Card key={l.model} style={{ overflow: "hidden", left: LANE.x, top: laneY(i) - LANE.h / 2, width: LANE.w, height: LANE.h, opacity: lanesIn, transform: `translateX(${(1 - lanesIn) * 24}px) scale(${bump})` }}>
            <div style={{ position: "absolute", left: 28, top: 24, display: "flex", alignItems: "center", gap: 12 }}>
              <span style={{ width: 12, height: 12, borderRadius: 6, background: fam.dot }} />
              <span style={{ fontFamily: FONT, fontWeight: 600, fontSize: 28, color: C.ink }}>{l.model}</span>
            </div>
            <div style={{ position: "absolute", left: 28, right: 28, bottom: 24, display: "flex", justifyContent: "space-between", fontFamily: MONO, fontSize: 22, color: C.ink2 }}>
              <span>{done.length} {done.length === 1 ? "job" : "jobs"}</span>
              <span style={{ color: C.ink }}>{money(cost, 3)}</span>
            </div>
            <div style={{ position: "absolute", left: 0, bottom: 0, height: 4, borderRadius: 2, background: fam.dot, width: `${(done.length / JOBS.length) * 100}%` }} />
          </Card>
        );
      })}

      {/* tokens: each artifact, small, through the hub to the model that took it */}
      {JOBS.map((j, i) => {
        const d = DISPATCH(i);
        if (frame < d || frame > d + TRAVEL) return null;
        const t = (frame - d) / TRAVEL;
        const slot = slotFor(j.label);
        const lane = LANES.findIndex((l) => l.model === j.model);
        const p0 = [slot.x + slot.w / 2, slot.y + slot.h / 2];
        const hubL = [HUB.cx - HUB.w / 2 + 20, HUB.cy];
        const hubR = [HUB.cx + HUB.w / 2 - 10, HUB.cy];
        const end = [LANE.x + 40, laneY(lane)];
        let pt: number[];
        let o = 1;
        let sc = 1;
        if (t < 0.45) { const q = inOut(t / 0.45); pt = cubic(p0, [p0[0] + 120, p0[1] - 60], [hubL[0] - 120, hubL[1]], hubL, q); sc = lerp(1.3, 1, q); }
        else if (t < 0.55) { pt = hubL; o = 0; }
        else { const q = inOut((t - 0.55) / 0.45); pt = cubic(hubR, [hubR[0] + 60, hubR[1]], [end[0] - 60, end[1]], end, q); sc = lerp(1, 0.8, q); o = tw(q, 0.85, 1, 1, 0); }
        const fam = FAMILY[j.family] ?? FAMILY.other;
        return (
          <div key={i} style={{ position: "absolute", left: pt[0], top: pt[1], opacity: o, transform: `translate(-50%, -50%) scale(${sc})` }}>
            <Token slot={slot} frame={frame} border={t < 0.5 ? C.ink : fam.dot} />
          </div>
        );
      })}

      {/* totals and the comparison */}
      <div style={{ position: "absolute", left: LANE.x, width: LANE.w, top: TOTALS_Y, opacity: tw(frame, f(B.route), f(B.route) + 10) }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", fontFamily: MONO, color: C.ink2, fontSize: 22 }}>
          <span>{total.n} jobs · {secs(total.ms).replace(" s", "")} s</span>
          <span style={{ fontSize: 40, color: C.ink }}>{money(total.cost, 3)}</span>
        </div>
      </div>
      <div style={{ position: "absolute", left: LANE.x, width: LANE.w, top: TOTALS_Y + 72, opacity: tw(frame, compare, compare + 12), transform: `translateY(${(1 - tw(frame, compare, compare + 16, 0, 1, outExpo)) * 12}px)` }}>
        <div style={{ height: 1, background: C.line2, marginBottom: 20 }} />
        <div style={{ fontFamily: FONT, fontSize: 24, color: C.ink2, lineHeight: 1.3 }}>Same work on Claude Opus 5.5 for every call</div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginTop: 8 }}>
          <span style={{ fontFamily: MONO, fontSize: 18, color: C.ink3 }}>estimate</span>
          <span style={{ fontFamily: MONO, fontSize: 40, color: C.ink3 }}>{money(TOTALS.opus * tw(frame, compare + 4, compare + 26, 0, 1, outExpo), 2)}</span>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ---------- the frame pulls apart into its layers ---------- */

const P = BEATS.product;
const Layers: React.FC = () => {
  const frame = useCurrentFrame();
  const a = f(P.layers);
  const t = frame - a;
  const appear = spr(frame, a + 4, { damping: 200 });
  const apart = tw(frame, a + 26, a + 62, 0, 1, inOut) * tw(frame, f(P.end) - 30, f(P.end) - 6, 1, 0, inOut);
  const rotY = lerp(0, -38, apart) + tw(frame, a + 26, f(P.end), 0, -6, (x) => x) * apart;
  const rotX = lerp(0, 14, apart);
  const gap = 150 * apart;
  const scale = lerp(0.82, 0.62, apart);
  const change = tw(frame, f(P.change), f(P.change) + 16, 0, 1, inOut);
  const wall = change > 0 ? mix("#8FA693", "#C98A7C", change) : "#8FA693";
  const order = PLANES; // back to front
  if (frame < a) return null;
  return (
    <AbsoluteFill style={{ perspective: 2600, opacity: appear * tw(frame, f(P.end) - 8, f(P.end), 1, 0) }}>
      <div
        style={{
          position: "absolute", left: 960 - FW / 2, top: 560 - FH / 2, width: FW, height: FH, transformStyle: "preserve-3d",
          transform: `translateY(${(1 - appear) * 40}px) scale(${scale}) rotateX(${rotX}deg) rotateY(${rotY}deg)`,
        }}
      >
        {order.map((id, i) => {
          const z = (i - (order.length - 1) / 2) * gap;
          const isWall = id === "Wall";
          const lab = tw(apart, 0.55, 1);
          return (
            <div key={id} style={{ position: "absolute", inset: 0, transform: `translateZ(${z}px)`, transformStyle: "preserve-3d" }}>
              <div
                style={{
                  position: "absolute", inset: 0, overflow: "hidden", borderRadius: 4 + apart * 6,
                  outline: apart > 0.02 ? `2px solid rgba(28,27,25,${0.28 * apart})` : "none",
                  background: id === "Sky" ? undefined : `rgba(255,253,248,${0.05 * apart})`,
                  boxShadow: i === 0 && apart < 0.05 ? shadowLg : undefined,
                }}
              >
                <Plane id={id} t={t} wall={isWall ? wall : undefined} />
              </div>
            </div>
          );
        })}
      </div>
      <LayerLabels apart={apart} rotX={rotX} rotY={rotY} scale={scale} gap={gap} change={change} yOff={(1 - appear) * 40} />
    </AbsoluteFill>
  );
};

/** Labels in a row above the stack, each with a leader to its plane's top-left corner (projected by hand). */
const LayerLabels: React.FC<{ apart: number; rotX: number; rotY: number; scale: number; gap: number; change: number; yOff: number }> = ({ apart, rotX, rotY, scale, gap, change, yOff }) => {
  if (apart < 0.05) return null;
  const P = 2600, ox = 960, oy = 540, cx = 960, cy = 560 + yOff;
  const ay = (rotY * Math.PI) / 180, ax = (rotX * Math.PI) / 180;
  const proj = (x: number, y: number, z: number) => {
    // rotateY then rotateX then scale (CSS applies the rightmost transform first)
    let x1 = x * Math.cos(ay) + z * Math.sin(ay), z1 = -x * Math.sin(ay) + z * Math.cos(ay), y1 = y;
    const y2 = y1 * Math.cos(ax) - z1 * Math.sin(ax), z2 = y1 * Math.sin(ax) + z1 * Math.cos(ax);
    x1 *= scale; const y3 = y2 * scale, z3 = z2 * scale;
    const k = P / (P - z3);
    return [ox + (cx - ox + x1) * k, oy + (cy - oy + y3) * k];
  };
  const pts = PLANES.map((id, i) => ({ id, p: proj(-FW / 2 + 40, -FH / 2, (i - (PLANES.length - 1) / 2) * gap) }));
  const sorted = [...pts].sort((a, b) => a.p[0] - b.p[0]);
  const rowY = 108, span = 1240, x0 = 960 - span / 2;
  const lab = tw(apart, 0.5, 1);
  return (
    <svg width={1920} height={1080} style={{ position: "absolute", inset: 0, overflow: "visible", opacity: lab }}>
      {sorted.map((q, j) => {
        const lx = x0 + (j / (sorted.length - 1)) * span;
        const hl = q.id === "Wall" && change > 0;
        const w = q.id.length * 15 + 36;
        return (
          <g key={q.id}>
            <path d={`M${lx},${rowY + 22} L${lx},${rowY + 44} L${q.p[0]},${q.p[1] - 6}`} fill="none" stroke={C.ink3} strokeWidth={1.5} />
            <circle cx={q.p[0]} cy={q.p[1] - 6} r={4} fill={C.ink} />
            <rect x={lx - w / 2} y={rowY - 22} width={w} height={44} rx={10} fill={hl ? C.butter : C.paper} stroke={C.line2} />
            <text x={lx} y={rowY + 8} textAnchor="middle" fontFamily={FONT} fontWeight={600} fontSize={24} fill={C.ink}>{q.id}</text>
          </g>
        );
      })}
    </svg>
  );
};

function mix(a: string, b: string, t: number) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return "rgb(" + pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(",") + ")";
}

/** 0:27 The product in one breath: the finished film plays, then pulls apart into its layers. */
const FilmIn: React.FC = () => {
  const frame = useCurrentFrame();
  const a = f(P.layers);
  if (frame > a + 10) return null;
  const o = tw(frame, 0, 8) * tw(frame, a, a + 10, 1, 0);
  const s = tw(frame, a - 6, a + 10, 1, 0.82, inOut);
  return (
    <AbsoluteFill style={{ opacity: o, transform: `scale(${s})` }}>
      <OffthreadVideo src={staticFile(media.rosaFilm ? "film/rosa.mp4" : "film/placeholder.mp4")} trimBefore={f(25)} muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />
    </AbsoluteFill>
  );
};

export const Part2Product: React.FC<{ subtitles?: boolean }> = ({ subtitles = true }) => (
  <AbsoluteFill style={{ background: C.bg }}>
    <Layers />
    <FilmIn />
    {subtitles ? <Subtitles part="product" /> : null}
  </AbsoluteFill>
);

/** 1:14.5 Two ledgers, one shape: the build ledger hands over to the film's jobs. */
export const Part2Nexus: React.FC<{ subtitles?: boolean }> = ({ subtitles = true }) => (
  <AbsoluteFill style={{ background: C.bg }}>
    <Ledger />
    <BuildLedgerHandoff />
    {subtitles ? <Subtitles part="nexus" /> : null}
  </AbsoluteFill>
);

/** The build ledger, left of Rosa's script, then shrunk into the top-right corner while the film's jobs take over. */
const BuildLedgerHandoff: React.FC = () => {
  const frame = useCurrentFrame();
  const m = tw(frame, f(1.3), f(2.3), 0, 1, inOut);
  const out = tw(frame, f(B.route) - 10, f(B.route) + 4, 1, 0);
  if (out <= 0) return null;
  const x = lerp(LEDGER_AT.x, 1620, m), y = lerp(LEDGER_AT.y, 28, m), sc = lerp(1, 0.42, m);
  return (
    <div style={{ position: "absolute", left: x, top: y, transformOrigin: "0 0", transform: `scale(${sc})`, opacity: out * lerp(1, 0.85, m) }}>
      <BuildLedgerCard />
    </div>
  );
};
