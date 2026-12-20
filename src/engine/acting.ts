/**
 * Acting (film look v5): faces and hands from what a character is doing.
 * - EMOTIONS: a face preset per spec Emotion; `emote` clips name one and it stays until the next.
 * - MOTION_FACE: the face a motion plays with while it runs (cheer is happy, react is shocked).
 * - MOTION_HANDS: hand shapes a motion asks for, authored for the lead (right) hand.
 * - Life: seeded blinks, a talking mouth stepped on twos, eyes and head toward whoever acts.
 * Everything is a pure function of (scene, t).
 */
import type { Emotion } from "./spec";
import type { ActorFrame, Clip } from "./types";
import { FACE_CHANNELS, FACE_DEFAULT, type FaceChannel } from "./look/face";
import { YAW } from "./turn";

export type Face = Record<FaceChannel, number>;

/** Face presets, one per Emotion (channels left out keep their resting value). */
export const EMOTIONS: Record<Emotion, Partial<Face>> = {
  neutral: {},
  warm: { smile: 0.6, browUp: 1 },
  happy: { smile: 0.95, open: 0.34, browUp: 2 },
  proud: { smile: 0.7, browUp: 1.4 },
  // Brows slightly in, eyes open, a level mouth: resolve, not a scowl.
  determined: { smile: 0.06, browIn: -1, browUp: 0.4 },
  worried: { smile: -0.35, browIn: 2.4, browUp: 1 },
  sad: { smile: -0.6, browIn: 2.8, browUp: 0.4, lids: 0.38, eyeY: 0.45, blush: 0.2 },
  shocked: { wide: 1.22, open: 0.62, round: 0.75, browUp: 3.6, pupil: 0.72, smile: 0 },
  // A sideways glance up (within a third of the eye), one brow-lift, lids a little down.
  thinking: { smile: 0.08, browIn: -0.6, browUp: 1.4, eyeX: 0.3, eyeY: -0.22, lids: 0.06 },
};
export const EMOTION_IDS = Object.keys(EMOTIONS) as Emotion[];

/** Names an `emote` clip may use for an Emotion (older scripts used these). */
export const EMOTION_ALIASES: Record<string, Emotion> = {
  surprise: "shocked",
  surprised: "shocked",
  shock: "shocked",
  joy: "happy",
  excited: "happy",
  confused: "worried",
  think: "thinking",
};

/** The Emotion an emote clip names, or null when it names none. */
export function emotionOf(name: unknown): Emotion | null {
  const s = String(name ?? "").toLowerCase();
  if (s in EMOTIONS) return s as Emotion;
  return EMOTION_ALIASES[s] ?? null;
}

/**
 * @deprecated Emotes are face only now: the engine plays no body motion for them. Kept (unchanged)
 * so code that still maps an emote to a motion keeps compiling; use a `do` clip for the body.
 */
export const EMOTE_MOTION: Record<string, string> = {
  surprise: "react",
  shock: "react",
  shocked: "react",
  joy: "cheer",
  happy: "cheer",
  excited: "jump",
  confused: "shrug",
  thinking: "think",
  proud: "nod",
  determined: "nod",
};

/** Gaze limit inside the eye (a third of its range): a glance, never an eye-roll. */
export const GAZE_MAX = 0.33;
/** Lids never lower than this (80% open) unless blinking, sad or thinking. */
export const LIDS_MAX = 0.2;

/** Default face of each motion while it plays. */
export const MOTION_FACE: Record<string, Emotion> = {
  wave: "warm",
  point: "determined",
  talk: "warm",
  nod: "warm",
  shrug: "worried",
  clap: "happy",
  cheer: "happy",
  jump: "happy",
  react: "shocked",
  think: "thinking",
  lift: "determined",
  "lift.chest": "determined",
  carry: "determined",
  give: "warm",
  take: "happy",
  present: "proud",
  press: "determined",
  write: "determined",
  type: "determined",
  putdown: "determined",
  "putdown.high": "determined",
};

type Shape = "open" | "point" | "fist";
/** Hand shapes per motion, for the lead hand R and the other hand L (authoring space). */
export const MOTION_HANDS: Record<string, { L?: Shape; R?: Shape }> = {
  wave: { R: "open" },
  point: { R: "point" },
  talk: { R: "open" },
  shrug: { L: "open", R: "open" },
  clap: { L: "open", R: "open" },
  cheer: { L: "open", R: "open" },
  react: { L: "open", R: "open" },
  present: { R: "open" },
  press: { R: "point" },
  take: { R: "open" },
  write: { R: "fist" },
  jump: { L: "open", R: "open" },
};

/** Set the hand-shape channels a motion asks for on a pose's channels (before it is mirrored). */
export function motionHands(motion: string, channels: Record<string, number>): Record<string, number> {
  const h = MOTION_HANDS[motion];
  if (!h) return channels;
  const out = { ...channels };
  if (h.L) out[`hand.L.${h.L}`] = 1;
  if (h.R) out[`hand.R.${h.R}`] = 1;
  return out;
}

/* ------------------------------------------------------------------ */
/* Life                                                                */
/* ------------------------------------------------------------------ */

/** Timing of faces and life. */
export const FACE_TIMING = {
  /** Seconds a face takes to change. */
  blend: 0.2,
  /** A blink: seconds closed and gaps between blinks. */
  blink: 0.13,
  gapMin: 2.2,
  gapRange: 2.6,
  /** Mouth shapes per second while talking (on twos at 24 fps). */
  talkRate: 12,
} as const;

function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}
const smooth = (u: number) => {
  const x = Math.max(0, Math.min(1, u));
  return x * x * (3 - 2 * x);
};

/** Lid closure 0..1 of an actor's seeded blinks at time t. */
export function blinkAt(id: string, t: number): number {
  let at = 0.6 + hash01(`${id}:b`) * 2.4;
  for (let i = 0; at <= t + FACE_TIMING.blink && i < 10000; i++) {
    const d = t - at;
    if (d >= 0 && d <= FACE_TIMING.blink) return Math.sin((Math.PI * d) / FACE_TIMING.blink);
    at += FACE_TIMING.gapMin + FACE_TIMING.gapRange * hash01(`${id}:${i}`);
  }
  return 0;
}

const preset = (e: Emotion | null): Face => ({ ...(FACE_DEFAULT as Face), ...(e ? EMOTIONS[e] : {}) });
const lerpFace = (a: Face, b: Face, w: number): Face => {
  if (w <= 0) return a;
  const out = { ...a };
  for (const k of FACE_CHANNELS) out[k] = a[k] + (b[k] - a[k]) * Math.min(1, w);
  return out;
};

/**
 * Face channels of a character at time t: the latest emote's face, the running motion's face
 * over it, blinks, a talking mouth and the glance (from the look and gaze channels).
 * `motionOf` names the motion a clip plays (null for none).
 */
export function faceAt(a: ActorFrame, clips: Clip[], t: number, motionOf: (c: Clip) => string | null): Face {
  const B = FACE_TIMING.blend;
  let face = preset(null);
  // How much of the face is a mood allowed heavier lids (sad, thinking).
  let heavy = 0;
  // Motions: their own face while they run.
  let talk = 0;
  for (const c of clips) {
    if (c.verb === "emote" || t < c.t0 - 1e-9 || t > c.t1 + B) continue;
    const m = motionOf(c);
    if (!m) continue;
    const w = Math.min(smooth((t - c.t0) / B), smooth((c.t1 + B - t) / B));
    if (m === "talk") talk = Math.max(talk, w);
    const e = MOTION_FACE[m];
    if (e) {
      face = lerpFace(face, preset(e), w);
      if (e === "sad" || e === "thinking") heavy = Math.max(heavy, w);
    }
  }
  // Emotes (the face the direction asks for) win over a motion's own face, for the span of the clip.
  const emotes = clips.filter((c) => c.verb === "emote" && c.t0 <= t + 1e-9 && t <= c.t1 + B).sort((p, q) => p.t0 - q.t0);
  for (const c of emotes) {
    const e = emotionOf(c.params?.emotion) ?? "shocked";
    const w = Math.min(smooth((t - c.t0) / B), smooth((c.t1 + B - t) / B));
    face = lerpFace(face, preset(e), w);
    heavy = e === "sad" || e === "thinking" ? Math.max(heavy, w) : heavy * (1 - w);
  }
  // Talking mouth, stepped on twos.
  if (talk > 0) {
    const step = Math.floor(t * FACE_TIMING.talkRate);
    const r = hash01(`${a.id}:m${step}`);
    const closed = hash01(`${a.id}:c${step}`) < 0.22;
    face.open = face.open + ((closed ? 0.04 : 0.16 + 0.42 * r) - face.open) * talk;
    face.round = face.round + (r > 0.7 ? 0.5 : 0) * talk;
  }
  // Glance: head a little toward the facing (more while walking), eyes toward whoever acts.
  const look = a.pose.channels.look ?? 0;
  const gaze = a.pose.channels.gaze ?? 0;
  // The head turns with the body's three-quarter (turn.ts), else with the look; the glance adds a little.
  const yaw = a.pose.channels.yaw;
  face.turn = Math.max(-1, Math.min(1, face.turn + (yaw !== undefined ? YAW.face * yaw : 0.4 * look) + 0.22 * gaze));
  face.eyeX = face.eyeX + 0.1 * look + 0.3 * gaze;
  // A glance moves the iris sideways, within a third of its range; vertical only a little.
  face.eyeX = Math.max(-GAZE_MAX, Math.min(GAZE_MAX, face.eyeX));
  face.eyeY = Math.max(-GAZE_MAX, Math.min(GAZE_MAX * 1.4, face.eyeY));
  // Awake: lids at least 80% open unless the mood is sad or thinking.
  const cap = LIDS_MAX + (0.4 - LIDS_MAX) * heavy;
  if (face.lids > cap) face.lids = cap;
  // Blinks (not while the lids are already shut).
  const b = blinkAt(a.id, t);
  if (b > 0 && face.lids < 0.9) face.lids = face.lids + (1 - face.lids) * b;
  return face;
}
