/**
 * The film as a sequence of scenes played back to back (hard cuts), and the frames an export
 * samples from it. Pure: the player and the exporter both locate film time through `locate`,
 * so a frame in the file is the frame the player shows at the same time.
 */

export const FPS = 30;

export interface Timed {
  duration: number;
}

export function filmDuration(film: readonly Timed[]): number {
  return film.reduce((a, x) => a + Math.max(0, x.duration), 0);
}

/** Which scene plays at film time t, and the time inside it. Past the end holds the last instant. */
export function locate<T extends Timed>(film: readonly T[], t: number): { index: number; scene: T; t: number } {
  const total = filmDuration(film);
  let at = Math.min(Math.max(0, t), total - 1e-3);
  let index = 0;
  for (let i = 0; i < film.length; i++) {
    index = i;
    if (at < film[i].duration) break;
    if (i < film.length - 1) at -= film[i].duration;
  }
  return { index, scene: film[index], t: Math.max(0, Math.min(at, film[index].duration)) };
}

/** Number of frames that cover the film: frame i shows [i/fps, (i+1)/fps). */
export function frameCount(total: number, fps = FPS): number {
  if (!(total > 0)) return 0;
  return Math.ceil(total * fps - 1e-6);
}

/** Film time of frame i, exact for whole-second boundaries. */
export function frameTime(i: number, fps = FPS): number {
  return i / fps;
}

export interface FrameSlot {
  index: number;
  /** Film time, seconds. */
  time: number;
  /** Index of the scene in the film. */
  scene: number;
  /** Time inside that scene, seconds. */
  local: number;
}

/** Every frame of the film with the scene it falls in. */
export function* frames(film: readonly Timed[], fps = FPS): Generator<FrameSlot> {
  const n = frameCount(filmDuration(film), fps);
  for (let i = 0; i < n; i++) {
    const time = frameTime(i, fps);
    const at = locate(film, time);
    yield { index: i, time, scene: at.index, local: at.t };
  }
}
