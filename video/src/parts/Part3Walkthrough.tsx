import React from "react";
import { AbsoluteFill, Freeze, Img, OffthreadVideo, Sequence, staticFile, useCurrentFrame } from "remotion";
import { C, FONT, MONO, shadowLg } from "../theme";
import { inOut, lerp, money, outExpo, sprSoft, tw, FPS } from "../lib/anim";
import { apply, BAR, Cam, camAt, DS, toWin, WIN, WIN_X, WIN_Y } from "../lib/camera";
import { f, PARTS } from "../timing";
import { STEPS, STEP_STARTS, STEP_XFADE, Step, timeKeys } from "../data/walkthrough";
import { Cursor } from "../components/Cursor";
import { Kinetic } from "../components/Wow";
import { Subtitles } from "../components/Subtitles";
import { MaskText } from "../components/MaskText";
import { ROSA_SCRIPT } from "../data/constants";
import { TOTALS } from "../data/ledger";
import media from "../data/media.json";

export { WIN, WIN_X, WIN_Y };

/** Cursor highlight: keys are arrival times; it glides in over <= 0.7 s (eased), holds, and fades out 1 s after the last key. */
const cursorAt = (s: Step, t: number) => {
  const keys = s.cursor;
  if (!keys.length) return null;
  const k = keys.map((c) => ({ ...c, at: f(c.at) }));
  let x = k[0].x, y = k[0].y;
  for (let i = 1; i < k.length; i++) {
    const a = k[i - 1], b = k[i];
    const d = Math.min(b.at - a.at, f(0.7));
    const p = inOut(Math.max(0, Math.min(1, (t - (b.at - d)) / Math.max(1, d))));
    if (p <= 0) break;
    x = lerp(a.x, b.x, p);
    y = lerp(a.y, b.y, p);
  }
  const clicks = k.filter((c) => c.click && t >= c.at);
  const age = clicks.length ? t - clicks[clicks.length - 1].at : 99;
  const last = k[k.length - 1].at;
  return { x, y, age, o: tw(t, k[0].at - 8, k[0].at) * tw(t, last + f(1), last + f(1) + 10, 1, 0) };
};

const VIDEO_STYLE: React.CSSProperties = { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" };

/**
 * The step's recording, played through its time map: one <Sequence> per segment, each an <OffthreadVideo> trimmed to
 * the segment's first clip frame (trimBefore counts SOURCE frames; playbackRate then scales the time after it), and a
 * <Freeze> for holds. The last segment runs on past the step's end for the dissolve.
 */
const RecPlayer: React.FC<{ s: Step; seqFrom: number }> = ({ s, seqFrom }) => {
  const keys = timeKeys(s);
  const tail = f(s.dur + STEP_XFADE) + 2;
  const segs: { from: number; len: number; rec: string; clip: number; rate: number }[] = [];
  for (let i = 0; i < keys.length; i++) {
    const a = keys[i], b = keys[i + 1];
    if (b && f(b.at) <= f(a.at)) continue; // a cut: the next key takes over at the same frame
    const prev = segs[segs.length - 1];
    const rate = b ? (b.clip - a.clip) / (b.at - a.at) : prev ? prev.rate : 1;
    const from = f(a.at);
    const len = b ? f(b.at) - from : Math.max(1, tail - from);
    segs.push({ from, len, rec: a.rec, clip: a.clip, rate });
  }
  return (
    <>
      {segs.map((g, i) => (
        <Sequence key={i} from={seqFrom + g.from} durationInFrames={g.len} layout="none">
          {g.rate < 0.01 ? (
            <Freeze frame={g.clip * FPS}>
              <OffthreadVideo src={staticFile(`rec/${g.rec}`)} muted style={VIDEO_STYLE} />
            </Freeze>
          ) : (
            <OffthreadVideo src={staticFile(`rec/${g.rec}`)} trimBefore={Math.round(g.clip * FPS)} playbackRate={g.rate} muted style={VIDEO_STYLE} />
          )}
        </Sequence>
      ))}
    </>
  );
};

const Window: React.FC<{ s: Step; t: number; hasRec: boolean; first: boolean; seqFrom: number }> = ({ s, t, hasRec, first, seqFrom }) => {
  const still = [...s.stills].reverse().find((x) => t >= f(x.at)) ?? s.stills[0];
  const prev = s.stills[s.stills.indexOf(still) - 1];
  const xf = prev ? tw(t, f(still.at), f(still.at) + 8) : 1;
  return (
    <div style={{ position: "absolute", left: WIN_X, top: WIN_Y, width: WIN.w, height: WIN.h, borderRadius: 14, overflow: "hidden", background: C.paper, boxShadow: shadowLg, border: `1px solid ${C.line2}` }}>
      <div style={{ height: BAR, background: C.well, borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center", gap: 8, paddingLeft: 16 }}>
        {[0, 1, 2].map((i) => <div key={i} style={{ width: 11, height: 11, borderRadius: 6, background: C.line2 }} />)}
        <FastMark s={s} t={t} />
      </div>
      <div style={{ position: "relative", width: 1440 * DS, height: 900 * DS }}>
        {hasRec ? (
          <RecPlayer s={s} seqFrom={seqFrom} />
        ) : (
          <>
            {prev ? <Img src={staticFile(prev.src)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} /> : null}
            <Img src={staticFile(still.src)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: xf }} />
            {first ? <PastedScript t={t} /> : null}
          </>
        )}
      </div>
    </div>
  );
};

/** Honest speed mark: while a stretch of the clip runs sped up, a muted note sits at the right of the window bar. */
const FastMark: React.FC<{ s: Step; t: number }> = ({ s, t }) => {
  const k = (s.fast ?? []).find((x) => t >= f(x.at) - 6 && t <= f(x.end) + 6);
  if (!k) return null;
  const o = tw(t, f(k.at) - 6, f(k.at)) * tw(t, f(k.end), f(k.end) + 6, 1, 0);
  return <div style={{ marginLeft: "auto", marginRight: 18, fontFamily: MONO, fontSize: 16, color: C.ink3, opacity: o }}>{k.label}</div>;
};

/** Placeholder only: Rosa's script sitting in the empty editor until "Break down". */
const PastedScript: React.FC<{ t: number }> = ({ t }) => {
  const o = tw(t, f(4.5), f(4.8), 1, 0);
  if (o <= 0) return null;
  return (
    <div style={{ position: "absolute", left: 340 * DS, top: 196 * DS, width: 620 * DS, opacity: o }}>
      {ROSA_SCRIPT.map((l, i) => (
        <div key={i} style={{ fontFamily: FONT, fontSize: 17 * DS, lineHeight: 1.5, color: C.ink, marginBottom: 12 * DS, display: "flex", gap: 12 }}>
          <span style={{ fontFamily: MONO, color: C.ink3, fontSize: 12 * DS, paddingTop: 4 }}>{i + 1}</span>
          {l}
        </div>
      ))}
    </div>
  );
};

const CalloutTag: React.FC<{ x: number; y: number; side: string; text: string; t: number; a: number; b: number }> = ({ x, y, side, text, t, a, b }) => {
  const pin = tw(t, a, a + 10, 0, 1, outExpo) * tw(t, b - 8, b, 1, 0);
  const gap = 40;
  const w = text.length * 15 + 48;
  let bx = x - gap - w, by = y - 28;
  if (side === "right") bx = x + gap;
  if (side === "above") { bx = x - w / 2; by = y - gap - 56; }
  if (side === "below") { bx = x - w / 2; by = y + gap; }
  bx = Math.max(48, Math.min(1920 - 48 - w, bx));
  by = Math.max(32, Math.min(1080 - 48 - 56, by)); // subtitle clearance is checked per callout (data), not here
  const ex = side === "left" ? bx + w : side === "right" ? bx : bx + w / 2;
  const ey = side === "above" ? by + 56 : side === "below" ? by : by + 28;
  if (pin <= 0) return null;
  return (
    <>
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0, overflow: "visible", opacity: pin }}>
        <path d={`M${x},${y} L${lerp(x, ex, pin)},${lerp(y, ey, pin)}`} stroke={C.ink} strokeWidth={2} />
        <circle cx={x} cy={y} r={6} fill={C.ink} stroke={C.paper} strokeWidth={2.5} />
      </svg>
      <div
        style={{
          position: "absolute", left: bx, top: by, height: 56, padding: "0 24px", display: "flex", alignItems: "center", borderRadius: 12,
          background: C.ink, color: C.paper, fontFamily: FONT, fontWeight: 600, fontSize: 26, whiteSpace: "nowrap", opacity: pin,
          transform: `translateY(${(1 - pin) * 8}px)`,
        }}
      >
        <MaskText text={text} at={a + 2} stagger={2} dur={16} />
      </div>
    </>
  );
};

const Film: React.FC<{ s: Step; t: number; cam: Cam; seqFrom: number }> = ({ s, t, cam, seqFrom }) => {
  if (!s.film) return null;
  const a = f(s.film.at), b = f(s.film.end);
  if (t < a || t > b + 1) return null;
  const grow = tw(t, a, a + 22, 0, 1, inOut) * tw(t, b - 14, b, 1, 0, inOut);
  const [x0, y0] = apply(cam, ...toWin(s.film.from.x, s.film.from.y, s));
  const w0 = s.film.from.w * DS * cam.z, h0 = s.film.from.h * DS * cam.z;
  const W = 1920, H = 1080;
  const x = lerp(x0, 0, grow), y = lerp(y0, 0, grow), w = lerp(w0, W, grow), h = lerp(h0, H, grow);
  const src = media.rosaFilm ? "film/rosa.mp4" : "film/placeholder.mp4"; // TODO(owner): drop Rosa's film at public/film/rosa.mp4
  return (
    <div style={{ position: "absolute", left: x, top: y, width: w, height: h, overflow: "hidden", borderRadius: lerp(8, 0, grow), opacity: tw(t, a, a + 4) }}>
      <Sequence from={seqFrom} layout="none">
        <OffthreadVideo src={staticFile(src)} trimBefore={f(s.film.srcAt)} muted style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      </Sequence>
    </div>
  );
};

/**
 * Step 09's kinetic figures over the call sheet, each on its word: "The whole film: 15 jobs, 9 cents."
 * then "On Claude Opus alone, about $1.30" (Nexus estimate from the same ledger). Times are from the savings `at`.
 */
const Savings: React.FC<{ s: Step; t: number }> = ({ s, t }) => {
  if (!s.savings) return null;
  const a = f(s.savings.at);
  const p = tw(t, a - 6, a + 12, 0, 1, inOut);
  if (p <= 0) return null;
  const jobs = a + f(0.2), cents = a + f(1.75), opus = a + f(4.75);
  const vs = tw(t, opus - 4, opus + 10, 0, 1, outExpo);
  return (
    <>
      <AbsoluteFill style={{ background: C.bg, opacity: p * 0.9 }} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 56, transform: "translateY(-30px)" }}>
          <div style={{ width: 370 }}>
            <Kinetic t={t} at={jobs} to={TOTALS.jobs} size={196} label="jobs, the whole film" countDur={20} />
          </div>
          <div style={{ width: 300 }}>
            <Kinetic t={t} at={cents} to={Math.round(TOTALS.cost * 100)} suffix="¢" size={196} label="through Nexus" countDur={16} />
          </div>
          <div style={{ width: 60, fontFamily: FONT, fontWeight: 500, fontSize: 52, color: C.ink3, marginTop: 78, opacity: vs }}>vs</div>
          <div style={{ width: 560 }}>
            <Kinetic t={t} at={opus} to={TOTALS.opus} prefix="$" decimals={2} size={196} color={C.ink3} label="the same work, all on Claude Opus 5.5" />
          </div>
        </div>
      </AbsoluteFill>
    </>
  );
};

/** Chapter title: quiet, in the margin above the window, left-aligned with it. Drawn by Titles, above the steps. */
const Title: React.FC<{ text: string; o: number }> = ({ text, o }) =>
  o > 0 ? (
    <div style={{ position: "absolute", left: WIN_X, top: 44, fontFamily: FONT, fontWeight: 600, fontSize: 40, lineHeight: "48px", letterSpacing: "-0.01em", color: C.ink, whiteSpace: "nowrap", opacity: o }}>
      {text}
    </div>
  ) : null;

/** One step at local frame t, on its own opaque ground so a dissolve between steps is a true cross-fade. */
const StepView: React.FC<{ s: Step; t: number; idx: number }> = ({ s, t, idx }) => {
  const hasRec = timeKeys(s).every((k) => (media.rec as string[]).includes(k.rec));
  const cam = camAt(s, t);
  const cur = cursorAt(s, t);
  const z = cam.z;
  const intro = idx === 0 ? tw(t, f(0.7), f(2.0), 0, 1, inOut) : 1;
  const introScale = lerp(1.12, 1, intro);
  const curPos = cur ? apply(cam, ...toWin(cur.x, cur.y, s)) : null;
  const seqFrom = f(STEP_STARTS[idx]);
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <AbsoluteFill style={{ transform: `translate(${960 - cam.fx * z}px, ${540 - cam.fy * z}px) scale(${z})`, transformOrigin: "0 0" }}>
        <div style={{ position: "absolute", inset: 0, opacity: idx === 0 ? intro : 1, transform: `scale(${introScale})`, transformOrigin: `${WIN_X + WIN.w / 2}px ${WIN_Y + WIN.h / 2}px` }}>
          <Window s={s} t={t} hasRec={hasRec} first={idx === 0} seqFrom={seqFrom} />
        </div>
      </AbsoluteFill>
      {cur && curPos && t > f(0.2) && cur.o > 0 ? <Cursor x={curPos[0]} y={curPos[1]} clickAge={cur.age} arrow={!hasRec} opacity={cur.o * (idx === 0 ? intro : 1)} /> : null}
      {s.callouts.map((c, i) => {
        const [x, y] = apply(cam, ...toWin(c.x, c.y, s));
        return <CalloutTag key={i} x={x} y={y} side={c.side} text={c.text} t={t} a={f(c.at)} b={f(c.end)} />;
      })}
      <Savings s={s} t={t} />
      <Film s={s} t={t} cam={cam} seqFrom={seqFrom + (s.film ? f(s.film.at) : 0)} />
      {idx === 0 ? <Intro t={t} /> : null}
    </AbsoluteFill>
  );
};

/** Match cut in: Rosa's script card (as in part 02) and the wordmark settle into the app. */
const Intro: React.FC<{ t: number }> = ({ t }) => {
  const p = tw(t, f(0.7), f(2.0), 0, 1, inOut);
  if (p >= 1) return null;
  const s = STEPS[0];
  const [ex, ey] = toWin(314, 168, s);
  const [ex2, ey2] = toWin(990, 784, s);
  const from = { x: 280, y: 236, w: 900, h: 560 };
  const to = { x: ex, y: ey, w: ex2 - ex, h: ey2 - ey };
  const r = { x: lerp(from.x, to.x, p), y: lerp(from.y, to.y, p), w: lerp(from.w, to.w, p), h: lerp(from.h, to.h, p) };
  const [lx, ly] = toWin(16, 18, s);
  const appear = sprSoft(t, 0);
  return (
    <>
      <div
        style={{
          position: "absolute", left: r.x, top: r.y, width: r.w, height: r.h, borderRadius: 16, background: C.paper, border: `1px solid ${C.line}`,
          boxShadow: shadowLg, opacity: Math.min(appear, 1 - tw(t, f(1.6), f(2.0))), overflow: "hidden",
        }}
      >
        <div style={{ position: "absolute", left: 56, top: 48, width: 900 - 112, transformOrigin: "0 0", transform: `scale(${r.w / 900})` }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 16, opacity: 1 - p }}>
            <div style={{ fontFamily: FONT, fontWeight: 600, fontSize: 32, color: C.ink }}>Rosa's New Oven</div>
            <div style={{ fontFamily: MONO, fontSize: 20, color: C.ink3 }}>5 lines</div>
          </div>
          <div style={{ marginTop: 32 }}>
            {ROSA_SCRIPT.map((l, i) => (
              <div key={i} style={{ display: "flex", gap: 24, marginBottom: 20, fontFamily: FONT, fontSize: 30, lineHeight: 1.35, color: C.ink }}>
                <span style={{ fontFamily: MONO, fontSize: 20, color: C.ink3, width: 16, paddingTop: 8 }}>{i + 1}</span>
                {l}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div
        style={{
          position: "absolute", left: lerp(280, lx, p), top: lerp(120, ly, p), fontFamily: FONT, fontWeight: 600, fontSize: lerp(72, 13 * DS, p),
          letterSpacing: "-0.01em", color: C.ink, opacity: Math.min(appear, 1 - tw(t, f(1.15), f(1.55))), whiteSpace: "nowrap", lineHeight: 1,
        }}
      >
        Inbetween
      </div>
    </>
  );
};

/**
 * Steps meet with a STEP_XFADE cross-dissolve: the outgoing step keeps playing underneath while the incoming one
 * fades in over it. The last step fades to the ground at the end of the part.
 */
const Steps: React.FC = () => {
  const frame = useCurrentFrame();
  const i = STEPS.findIndex((s, j) => frame >= f(STEP_STARTS[j]) && frame < f(STEP_STARTS[j] + s.dur));
  const idx = i === -1 ? STEPS.length - 1 : i;
  const t = frame - f(STEP_STARTS[idx]);
  const x = f(STEP_XFADE);
  const fadeIn = idx > 0 ? tw(t, 0, x, 0, 1, inOut) : 1;
  const end = f(PARTS.walkthrough.dur);
  const fadeOut = idx === STEPS.length - 1 ? tw(frame, end - x, end, 1, 0) : 1;
  return (
    <AbsoluteFill style={{ opacity: fadeOut }}>
      {fadeIn < 1 ? <StepView s={STEPS[idx - 1]} t={frame - f(STEP_STARTS[idx - 1])} idx={idx - 1} /> : null}
      <AbsoluteFill style={{ opacity: fadeIn }}>
        <StepView s={STEPS[idx]} t={t} idx={idx} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/**
 * Chapter titles, one layer over the steps. Across a dissolve the outgoing title fades out in the first half and the
 * incoming one fades in in the second, so two titles never overlap; steps that share a title keep it still. A title
 * gives way to the full-frame film (step 07).
 */
const titleAlpha = (s: Step, t: number, idx: number) => (idx === 0 ? tw(t, f(1.8), f(2.3)) : 1) * (s.film ? tw(t, f(s.film.at), f(s.film.at) + 12, 1, 0) : 1);
const Titles: React.FC = () => {
  const frame = useCurrentFrame();
  const i = STEPS.findIndex((s, j) => frame >= f(STEP_STARTS[j]) && frame < f(STEP_STARTS[j] + s.dur));
  const idx = i === -1 ? STEPS.length - 1 : i;
  const s = STEPS[idx];
  const t = frame - f(STEP_STARTS[idx]);
  const x = f(STEP_XFADE);
  const end = f(PARTS.walkthrough.dur);
  const out = idx === STEPS.length - 1 ? tw(frame, end - x, end, 1, 0) : 1;
  const prev = idx > 0 ? STEPS[idx - 1] : null;
  if (prev && t < x && prev.title !== s.title) {
    const pt = frame - f(STEP_STARTS[idx - 1]);
    return (
      <>
        <Title text={prev.title} o={titleAlpha(prev, pt, idx - 1) * tw(t, 0, x / 2, 1, 0)} />
        <Title text={s.title} o={titleAlpha(s, t, idx) * tw(t, x / 2, x)} />
      </>
    );
  }
  return <Title text={s.title} o={titleAlpha(s, t, idx) * out} />;
};

export const Part3Walkthrough: React.FC<{ subtitles?: boolean }> = ({ subtitles = true }) => (
  <AbsoluteFill style={{ background: C.bg }}>
    <Steps />
    <Titles />
    {subtitles ? <Subtitles part="walkthrough" /> : null}
  </AbsoluteFill>
);

export const WALKTHROUGH_FPS = FPS;
