/**
 * Two hand-written imports shown next to the recorded cast: an SVG logo and a Lottie file.
 */
import type { ImportItem } from "../contract";
import { importLottie } from "../importers";

const PIECE_COLORS = [
  [0.93, 0.79, 0.71],
  [0.78, 0.84, 0.75],
  [0.76, 0.83, 0.89],
  [0.9, 0.78, 0.8],
  [0.94, 0.86, 0.6],
  [0.85, 0.82, 0.73],
];

/** One falling, turning piece. The first carries an expression and the second an effect, both of which the importer removes. */
function piece(i: number) {
  const x = 22 + ((i * 37) % 156);
  const delay = (i * 13) % 90;
  const fall = (t: number) => ({ t, s: [x + (t - delay) * 0.12, -20 + ((t - delay) / 90) * 240, 0] });
  const rect = i % 3 !== 1;
  return {
    ddd: 0,
    ind: i + 1,
    ty: 4,
    nm: `piece ${i + 1}`,
    sr: 1,
    ks: {
      o: { a: 0, k: 100 },
      r: { a: 1, k: [{ t: 0, s: [i * 40], i: { x: [0.5], y: [0.5] }, o: { x: [0.5], y: [0.5] } }, { t: 90, s: [i * 40 + 360] }], ...(i === 0 ? { x: "loopOut()" } : {}) },
      p: {
        a: 1,
        k: [
          { ...fall(delay - 90), i: { x: [0.5], y: [0.5] }, o: { x: [0.5], y: [0.5] } },
          { ...fall(delay), i: { x: [0.5], y: [0.5] }, o: { x: [0.5], y: [0.5] } },
          fall(delay + 90),
        ],
      },
      a: { a: 0, k: [0, 0, 0] },
      s: { a: 0, k: [100, 100, 100] },
    },
    ao: 0,
    ...(i === 1 ? { ef: [{ ty: 25, nm: "Glow", ef: [] }] } : {}),
    shapes: [
      rect
        ? { ty: "rc", nm: "piece", p: { a: 0, k: [0, 0] }, s: { a: 0, k: [22, 12] }, r: { a: 0, k: 2 } }
        : { ty: "el", nm: "piece", p: { a: 0, k: [0, 0] }, s: { a: 0, k: [15, 15] } },
      { ty: "fl", nm: "fill", c: { a: 0, k: [...PIECE_COLORS[i % PIECE_COLORS.length], 1] }, o: { a: 0, k: 100 }, r: 1 },
    ],
    ip: 0,
    op: 90,
    st: 0,
    bm: 0,
  };
}

/** A small valid Lottie: confetti in the cast colours, falling on a three-second loop. */
const CONFETTI_LOTTIE = { v: "5.7.4", fr: 30, ip: 0, op: 90, w: 200, h: 200, nm: "confetti", ddd: 0, assets: [], layers: Array.from({ length: 12 }, (_, i) => piece(i)) };

export const DEMO_IMPORTS: ImportItem[] = [
  {
    id: "logo",
    kind: "import",
    format: "svg",
    fileName: "logo.svg",
    name: "Logo",
    color: null,
    status: "ready",
    features: [],
    dropped: [],
    spec: {
      width: 120,
      height: 120,
      svg:
        `<g>` +
        `<circle cx="60" cy="60" r="56" fill="#3A3330"/>` +
        `<path d="M36 78 L60 30 L84 78 Z" fill="#EFE9DC"/>` +
        `<circle cx="60" cy="64" r="8" fill="#B5473A"/>` +
        `</g>`,
    },
  },
  { ...importLottie(JSON.stringify(CONFETTI_LOTTIE), "confetti.json", "confetti"), name: "Confetti" },
];
