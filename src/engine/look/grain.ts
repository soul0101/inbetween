/**
 * The finish of a frame (film look v5): paper grain and a vignette, identical in the player
 * and the exporter. Grain is the style frame's fixed-seed value noise, four octaves.
 */

/** How the finish is laid over the frame. Strengths come from scene.look (grain, vignette). */
export const FINISH = {
  grainBlend: "soft-light",
  /** House strengths (SceneLook defaults). */
  grain: 0.34,
  vignette: 0.4,
  /** Vignette: radial gradient centred a little above the middle, clear to 55% of its radius. */
  vignetteColor: "#12041F",
  vignetteCentre: { x: 0.5, y: 0.46 },
  /** Radius as a share of the frame's diagonal-ish extent (SVG r="75%"). */
  vignetteRadius: 0.75,
  vignetteClear: 0.55,
} as const;

/** Octaves of the grain: cell size in px and weight. */
const OCTAVES: [number, number][] = [
  [2, 0.5],
  [9, 0.35],
  [60, 0.3],
  [220, 0.25],
];

/**
 * Grain as RGBA pixels (grey, opaque), width x height, from a fixed seed (7 by default): four
 * octaves of bilinear value noise. Draw it over the frame with blend "soft-light" at the scene's
 * grain strength (FINISH.grainBlend). Pure: the same size and seed always give the same pixels.
 */
export function grainPixels(width: number, height: number, seed = 7): Uint8ClampedArray {
  const W = Math.max(1, Math.round(width));
  const H = Math.max(1, Math.round(height));
  let k = seed;
  const r = () => (k = (k * 16807) % 2147483647) / 2147483647;
  const layers = OCTAVES.map(([cell, w]) => {
    const gw = Math.ceil(W / cell) + 2;
    const gh = Math.ceil(H / cell) + 2;
    const g = new Float32Array(gw * gh);
    for (let i = 0; i < g.length; i++) g[i] = r();
    return { cell, w, gw, g };
  });
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0, i = 0; y < H; y++) {
    for (let x = 0; x < W; x++, i += 4) {
      let v = 0.5;
      for (const L of layers) {
        const fx = x / L.cell;
        const fy = y / L.cell;
        const xi = fx | 0;
        const yi = fy | 0;
        const tx = fx - xi;
        const ty = fy - yi;
        const j = yi * L.gw + xi;
        const s = L.g[j] * (1 - tx) * (1 - ty) + L.g[j + 1] * tx * (1 - ty) + L.g[j + L.gw] * (1 - tx) * ty + L.g[j + L.gw + 1] * tx * ty;
        v += (s - 0.5) * L.w;
      }
      const c = Math.max(0, Math.min(255, v * 255));
      out[i] = out[i + 1] = out[i + 2] = c;
      out[i + 3] = 255;
    }
  }
  return out;
}

/** SVG markup of the vignette over a width x height frame (ids prefixed by `id`). */
export function vignetteSvg(id: string, strength: number, width = 1920, height = 1080): string {
  if (!(strength > 0)) return "";
  const c = FINISH.vignetteCentre;
  return (
    `<defs><radialGradient id="${id}vg" cx="${c.x * 100}%" cy="${c.y * 100}%" r="${FINISH.vignetteRadius * 100}%">` +
    `<stop offset="${FINISH.vignetteClear}" stop-color="${FINISH.vignetteColor}" stop-opacity="0"/><stop offset="1" stop-color="${FINISH.vignetteColor}" stop-opacity="1"/></radialGradient></defs>` +
    `<rect width="${width}" height="${height}" fill="url(#${id}vg)" opacity="${Math.min(1, strength)}"/>`
  );
}
