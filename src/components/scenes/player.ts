/**
 * Player rules for the Scenes screen. Actors ease in and out at a scene's edges, so a playhead
 * resting at 0 or at the end shows a bare set: at rest the player sits on the scene's poster
 * moment instead, and Play starts from the scene's start unless the person placed the playhead.
 */
import { posterTime } from "@/engine/scene";
import { composeScene } from "@/studio/compose";
import type { CastItem, Note, SceneDoc } from "@/studio/contract";
import { useStudio } from "@/studio/store";
import { changedClipIds } from "@/studio/timeline";

export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The scene's settled moment, in seconds. */
export function posterOf(doc: SceneDoc | undefined, cast: CastItem[]): number {
  if (!doc) return 0;
  if (doc.status !== "ready") return doc.duration / 2;
  try {
    return posterTime(composeScene(doc, cast).scene);
  } catch {
    return doc.duration / 2;
  }
}

const st = () => useStudio.getState();

/** Select a scene (if needed) and rest on its poster. */
export function restOn(sceneId: string | undefined) {
  const s = st();
  const doc = s.project.scenes.find((x) => x.id === sceneId);
  if (!doc) return;
  if (s.selection.sceneId !== doc.id) s.select({ sceneId: doc.id });
  useStudio.setState({ playback: { playing: false, t: posterOf(doc, s.project.cast), scrubbed: false } });
}

/** Play: from the scene's start when at rest, from the playhead when the person placed it. */
export function play() {
  const p = st().playback;
  useStudio.setState({ playback: { playing: true, t: p.scrubbed ? p.t : 0, scrubbed: p.scrubbed } });
}

/** Pause where the playhead is; Play resumes from here. */
export function pause() {
  useStudio.setState({ playback: { ...st().playback, playing: false, scrubbed: true, until: undefined } });
}

export function toggle() {
  if (st().playback.playing) pause();
  else play();
}

/** The person moved the playhead. */
export function scrub(t: number) {
  useStudio.setState({ playback: { playing: false, t, scrubbed: true } });
}

/** Play the whole film once from the first ready scene. */
export function playFilm() {
  const s = st();
  const first = s.project.scenes.find((x) => x.status === "ready");
  if (!first) return;
  if (reducedMotion()) return restOn(first.id);
  s.select({ sceneId: first.id });
  useStudio.setState({ playback: { playing: true, t: 0, scrubbed: false } });
}

const LEAD_IN = 0.6;
const TAIL = 0.3;

/** Replay the stretch a note changed (with a short lead-in), then rest on the poster. */
export function replayNote(note: Note, doc: SceneDoc) {
  if (reducedMotion()) return restOn(doc.id);
  const ids = changedClipIds(note, doc);
  const clips = doc.clips.filter((c) => ids.has(c.id));
  const t0 = clips.length ? Math.max(0, Math.min(...clips.map((c) => c.t0)) - LEAD_IN) : 0;
  const t1 = clips.length ? Math.min(doc.duration, Math.max(...clips.map((c) => c.t1)) + TAIL) : doc.duration;
  const s = st();
  if (s.selection.sceneId !== doc.id) s.select({ sceneId: doc.id });
  useStudio.setState({ playback: { playing: true, t: t0, scrubbed: false, until: t1 } });
}

/**
 * One playback step at time `next` in the current scene. Past the end it moves on to the next
 * ready scene, and after the last one (or at `until`) it comes to rest on the poster.
 * Returns false when playback stopped.
 */
export function advance(sceneId: string, next: number): boolean {
  const s = st();
  const scenes = s.project.scenes;
  const i = scenes.findIndex((x) => x.id === sceneId);
  const doc = scenes[i];
  if (!doc) return false;
  const until = s.playback.until;
  if (until !== undefined && next >= until) {
    restOn(doc.id);
    return false;
  }
  if (next < doc.duration) {
    useStudio.setState({ playback: { ...s.playback, t: next } });
    return true;
  }
  const following = until === undefined ? scenes.slice(i + 1).find((x) => x.status === "ready") : undefined;
  if (!following) {
    restOn(doc.id);
    return false;
  }
  s.select({ sceneId: following.id });
  useStudio.setState({ playback: { playing: true, t: 0, scrubbed: false } });
  return false;
}
