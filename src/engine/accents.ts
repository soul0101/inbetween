/**
 * Accent marks: a few short ink strokes that punctuate an action so it reads at film scale (the press
 * snaps, the hands clap, the pencil writes). A pure function of the evaluated frame and its time.
 */
import { anchorWorld, boneTransforms, jointWorld } from "./fk";
import { FPS } from "./motions/author";
import type { AccentMark, ActorFrame, Clip, Motion, Rig, Scene, Vec2 } from "./types";

export const ACCENT = {
  /** Screen px at the 1920-wide stage. */
  width: 3,
  opacity: 0.7,
  /** Back-row marks are a little fainter (their strokes already scale with the actor). */
  backFade: 0.8,
  /** No marks during the scene's ease-in. */
  quiet: 0.35,
  /** Most actors marked at once for a group cheer or jump; the rest stay unmarked. */
  crowd: 3,
} as const;

type Seg = [number, number, number, number];
interface Ctx {
  a: ActorFrame;
  rig: Rig;
  hands: { L: Vec2; R: Vec2 };
  head: { c: Vec2; r: number };
  f: number;
}

const DEG = Math.PI / 180;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** Quick in, slow out: 0..1 over a mark's life. */
const life = (p: number) => (p < 0 || p > 1 ? 0 : p < 0.18 ? p / 0.18 : 1 - ((p - 0.18) / 0.82) ** 1.6);

/** Ticks radiating from a point, in character units, at angles in degrees (y down). */
function ticks(at: Vec2, angles: number[], r0: number, len: number): Seg[] {
  return angles.map((a) => {
    const c = Math.cos(a * DEG);
    const s = Math.sin(a * DEG);
    return [at.x + c * r0, at.y + s * r0, at.x + c * (r0 + len), at.y + s * (r0 + len)];
  });
}

/** Marks for one event: strokes plus a 0..1 strength. */
type Burst = { segs: Seg[]; k: number; w?: number };

function burst(f: number, at: number, frames: number, make: (p: number) => Seg[]): Burst | null {
  const p = (f - at) / frames;
  const k = life(p);
  return k > 0 ? { segs: make(p), k } : null;
}

const MARKS: Record<string, (c: Ctx, extra: { pad: Vec2 | null; delay: number }) => Burst[]> = {
  press: ({ a, hands, f }) => {
    const hand = a.facing * hands.R.x >= a.facing * hands.L.x ? hands.R : hands.L;
    const base = a.facing > 0 ? 0 : 180;
    const b = burst(f, 12, 8, (p) => ticks(hand, [-58, -18, 22].map((d) => base + a.facing * d), 6 + 4 * p, 6 - 2 * p));
    return b ? [b] : [];
  },
  clap: ({ hands, f }) => {
    const mid = { x: (hands.L.x + hands.R.x) / 2, y: (hands.L.y + hands.R.y) / 2 };
    const out: Burst[] = [];
    for (const at of [11, 18, 25]) {
      const b = burst(f, at, 5, (p) => ticks(mid, [-140, -90, -40], 7 + 4 * p, 5 - 1.5 * p));
      if (b) out.push(b);
    }
    return out;
  },
  cheer: (c, x) => raised(c, [12, 27], 9, x.delay),
  jump: (c, x) => raised(c, [15], 8, x.delay),
  react: ({ a, head, f }) => {
    const base = a.facing > 0 ? 180 : 0;
    const b = burst(f, 6, 10, (p) => ticks(head.c, [-30, 0, 30].map((d) => base + d), head.r * 1.55 + 3 + 3 * p, 6.5 - 2 * p));
    return b ? [b] : [];
  },
  think: ({ a, head, f }) => {
    // Three dots rising beside the head, one after another.
    const out: Burst[] = [];
    for (let i = 0; i < 3; i++) {
      const at = 16 + i * 6;
      const p = (f - at) / 4;
      const fadeOut = clamp01((48 - f) / 6);
      const k = Math.min(clamp01(p), fadeOut);
      if (k <= 0) continue;
      const x = head.c.x + a.facing * (head.r * 1.3 + 2 + i * 3.6);
      const y = head.c.y - head.r * 0.9 - i * 4.4 - Math.min(1, Math.max(0, p)) * 1.2;
      out.push({ segs: [[x, y, x, y]], k, w: 2 + i * 0.6 });
    }
    return out;
  },
  write: ({ a, f }, { pad }) => {
    // Pencil strokes laid down one after another on the held pad, each fading. Without a pad there is
    // nothing to write on (strokes in the air read as marks on the shirt), so the scribbling hand and
    // lowered eyes carry it alone.
    if (!pad) return [];
    const at = pad;
    const out: Burst[] = [];
    const now = Math.floor(f / 6);
    for (let j = Math.max(0, now - 3); j <= now; j++) {
      const age = f - j * 6;
      if (age < 0) continue;
      const draw = clamp01(age / 3);
      const k = age < 12 ? 1 : clamp01(1 - (age - 12) / 9);
      if (k <= 0) continue;
      const slot = j % 4;
      const row = Math.floor(j / 4) % 2;
      const x0 = at.x + a.facing * (-10 + slot * 5.5);
      const y0 = at.y + 0.6 + row * 1.6 + (slot % 2 ? -0.4 : 0.4);
      out.push({ segs: [[x0, y0, x0 + a.facing * 5 * draw, y0 - 0.7 * draw]], k });
    }
    return out;
  },
};

/** Ticks above each raised hand at the peak of a cheer or jump. */
function raised({ hands, f }: Ctx, events: number[], frames: number, delay: number): Burst[] {
  const left = hands.L.x <= hands.R.x ? hands.L : hands.R;
  const right = left === hands.L ? hands.R : hands.L;
  const out: Burst[] = [];
  for (const e of events) {
    const b = burst(f, e + delay, frames, (p) => [
      ...ticks(left, [-128, -98], 7 + 4 * p, 5.5 - 1.5 * p),
      ...ticks(right, [-82, -52], 7 + 4 * p, 5.5 - 1.5 * p),
    ]);
    if (b) out.push(b);
  }
  return out;
}

export interface AccentInput {
  scene: Scene;
  rigs: Record<string, Rig>;
  actors: ActorFrame[];
  camera: { x: number; y: number; zoom: number };
  /** Caption band in screen px, if any: marks never cross it. */
  band: { top: number; bottom: number } | null;
  t: number;
  motionOf: (template: string, clip: Clip) => Motion | null;
}

/** Accent marks for a frame. */
export function accentMarks({ scene, rigs, actors, camera, band, t, motionOf }: AccentInput): AccentMark[] {
  if (t < ACCENT.quiet) return [];
  const clips = new Map((scene.clips ?? []).map((c) => [c.id, c]));
  type Live = { a: ActorFrame; rig: Rig; clip: Clip; motion: Motion; f: number };
  const live: Live[] = [];
  for (const a of actors) {
    if (a.kind === "prop" || a.hidden || (a.opacity ?? 1) <= 0.02) continue;
    const rig = rigs[a.rig];
    if (!rig) continue;
    for (const id of a.active) {
      const clip = clips.get(id);
      if (!clip) continue;
      const motion = motionOf(rig.template, clip);
      if (!motion || !MARKS[motion.id]) continue;
      const speed = typeof clip.params?.speed === "number" && clip.params.speed > 0 ? clip.params.speed : 1;
      let m = (t - clip.t0) * speed;
      if (!motion.loop) m = Math.min(m, motion.duration);
      live.push({ a, rig, clip, motion, f: m * FPS });
    }
  }
  // Group cheers and jumps: mark every other actor (left to right, at most a few), staggered.
  const crowd = live.filter((l) => l.motion.id === "cheer" || l.motion.id === "jump").sort((p, q) => p.a.x - q.a.x);
  const crowdRank = new Map<Live, number>();
  crowd.forEach((l, i) => crowdRank.set(l, i));
  const thin = crowd.length > 2;

  const out: AccentMark[] = [];
  const toScreenY = (y: number) => STAGE_H / 2 + camera.zoom * (y - camera.y);
  for (const l of live) {
    let delay = 0;
    const rank = crowdRank.get(l);
    if (rank !== undefined && thin) {
      if (rank % 2 === 1 || rank / 2 >= ACCENT.crowd) continue;
      delay = rank * 0.9;
    }
    const { a, rig } = l;
    const bt = boneTransforms(rig, a.pose);
    const hands = { L: anchorWorld(rig, bt, rig.anchors.handL), R: anchorWorld(rig, bt, rig.anchors.handR) };
    const neck = jointWorld(rig, bt, "head");
    const r = Math.max(10, -rig.bounds.y * 0.075);
    const head = { c: { x: neck.x, y: neck.y - r * 1.05 }, r };
    let pad: Vec2 | null = null;
    const prop = a.prop ? scene.props?.[a.prop] : undefined;
    if (prop && a.propAt) {
      const ps = prop.scale ?? 1;
      pad = { x: a.propAt.x + (prop.bounds.x + prop.bounds.w / 2) * ps, y: a.propAt.y + (prop.bounds.y + prop.bounds.h / 2) * ps };
    }
    const bursts = MARKS[l.motion.id]({ a, rig, hands, head, f: l.f }, { pad, delay });
    const back = a.row === "back";
    for (const b of bursts) {
      const segs = b.segs.map(([x1, y1, x2, y2]) => [a.x + a.scale * x1, a.y + a.scale * y1, a.x + a.scale * x2, a.y + a.scale * y2] as Seg);
      if (band && segs.some(([, y1, , y2]) => [y1, y2].some((y) => toScreenY(y) > band.top - 10 && toScreenY(y) < band.bottom + 10))) continue;
      const opacity = ACCENT.opacity * b.k * (a.opacity ?? 1) * (back ? ACCENT.backFade : 1);
      if (opacity < 0.02) continue;
      out.push({ actor: a.id, strokes: segs.map((s) => s.map((v) => Math.round(v * 100) / 100) as Seg), width: (ACCENT.width * (b.w ?? 1) * (back ? 0.86 : 1)) / camera.zoom, opacity: Math.round(opacity * 1000) / 1000 });
    }
  }
  return out;
}

const STAGE_H = 1080;
