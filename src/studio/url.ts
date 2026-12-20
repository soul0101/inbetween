/**
 * Prepared states by URL, for screenshots and demos (read once on the client):
 *   ?demo=<stage>  load a fixture project (ship: the second film)      ?backend=fake  use the fixture backend
 *   ?t=<seconds>   freeze playback at a time    ?view=skeleton open the character in skeleton view
 *   ?reveal=<ms>   freeze the skeleton reveal   ?joint=<bone>  show a grabbed joint
 *   ?compare=before          ?build=<ms>    hold a scene's build-in at that moment
 */
export function urlParam(name: string): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get(name);
}

/** A frozen time from `?t=`, or null for live playback. */
export function stillTime(): number | null {
  const v = urlParam("t");
  return v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null;
}
