/**
 * Pacing by code, applied to every scene Animation answers (after staging and repair, so recorded
 * films pick it up on replay): a scene ends about KEY_HOLD after the later of its last body clip and
 * its caption's last word. It is never lengthened, never shorter than the line takes to read, and
 * clip timing is left alone (only what runs past the new end is shortened).
 */
import { MOTION_CATALOG } from "@/engine";
import { captionTiming } from "@/engine/captions";
import type { SceneDoc } from "@/studio/contract";
import { KEY_HOLD, SCENE_MAX, SCENE_MIN, readSeconds } from "./validate";

/** The film's last scene holds its payoff a little longer. */
export const PAYOFF_TAIL = 0.9;

const r2 = (v: number) => Math.round(v * 100) / 100;
const isLoop = (id: unknown) => MOTION_CATALOG.find((m) => m.id === id)?.loop ?? false;

/** When the caption's last word has been on screen for its share of reading time. */
export function captionEnd(doc: Pick<SceneDoc, "caption" | "duration">): number {
  const text = doc.caption?.text?.trim();
  if (!text) return 0;
  const tm = captionTiming(text, doc.duration);
  return tm.starts.length ? tm.starts[tm.starts.length - 1] + tm.perWord : 0;
}

/** When the last body clip (anything but a face, a wait or a looping motion) ends. */
export function bodyEnd(doc: Pick<SceneDoc, "clips">): number {
  return Math.max(0, ...doc.clips.filter((c) => c.verb !== "emote" && c.verb !== "wait" && !(c.verb === "do" && isLoop(c.params?.motion))).map((c) => c.t1));
}

/** When the last action the key-pose rule counts ends (faces included; exits, waits and loops not). */
export function actionEnd(doc: Pick<SceneDoc, "clips">): number {
  return Math.max(0, ...doc.clips.filter((c) => c.verb !== "exit" && c.verb !== "wait" && !(c.verb === "do" && isLoop(c.params?.motion))).map((c) => c.t1));
}

/**
 * A note that moves an action later in a paced (tight) scene: the duration it needs to keep KEY_HOLD
 * of stillness, or undefined when the scene already has room (or cannot grow past SCENE_MAX).
 */
export function roomNeeded(doc: Pick<SceneDoc, "clips" | "duration">): number | undefined {
  const need = r2(actionEnd(doc) + KEY_HOLD);
  return need > doc.duration + 1e-9 && need <= SCENE_MAX ? need : undefined;
}

/** The trimmed duration (never more than the scene's own). */
export function pacedDuration(doc: SceneDoc, opts: { last?: boolean } = {}): number {
  const tail = opts.last ? PAYOFF_TAIL : KEY_HOLD;
  const need = Math.max(bodyEnd(doc) + tail, captionEnd(doc) + KEY_HOLD, readSeconds(doc.line), SCENE_MIN);
  return r2(Math.min(doc.duration, Math.ceil(need * 100 - 1e-6) / 100));
}

export function paceScene(doc: SceneDoc, opts: { last?: boolean } = {}): SceneDoc {
  const d = pacedDuration(doc, opts);
  if (d >= doc.duration - 0.05) return doc;
  // Faces still hold for KEY_HOLD at the end (the key-pose rule counts them as action).
  const faceEnd = r2(d - KEY_HOLD);
  const clips = doc.clips
    .filter((c) => c.t0 < (c.verb === "emote" ? faceEnd - 0.15 : d - 0.05))
    .map((c) => {
      const end = c.verb === "emote" ? faceEnd : d;
      return c.t1 > end ? { ...c, t1: end } : c;
    });
  const camera = doc.camera.filter((k) => k.t <= d);
  return { ...doc, duration: d, clips, camera };
}
