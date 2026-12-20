/** Colour normalisation and the few measurements the house style needs. */

const NAMED: Record<string, string> = {
  black: "#1F1F1F",
  white: "#FFFFFF",
  red: "#C8553D",
  green: "#6E8B5E",
  blue: "#5B7FA6",
  yellow: "#E3B85B",
  orange: "#D9874A",
  purple: "#7D6B9A",
  pink: "#D99AA5",
  brown: "#8A6248",
  grey: "#8C8C8C",
  gray: "#8C8C8C",
  navy: "#34465F",
  olive: "#7A7A4A",
  beige: "#D8C7A6",
  cream: "#F1E8D6",
  teal: "#4F8A87",
  tan: "#C9A57E",
};

/** "#RRGGBB" in upper case, or null when the value is not a colour. */
export function normaliseHex(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase();
  if (NAMED[s]) return NAMED[s];
  let m = /^#?([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(s);
  if (m) return `#${m[1].toUpperCase()}`;
  m = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s);
  if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toUpperCase();
  m = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/.exec(s);
  if (m) return `#${[m[1], m[2], m[3]].map((x) => Math.min(255, Number(x)).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
  return null;
}

export function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = (c: number[]) => `#${c.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, "0")).join("")}`.toUpperCase();

/** HSL lightness 0..1. */
export function lightness(hex: string): number {
  const [r, g, b] = rgb(hex);
  return (Math.max(r, g, b) + Math.min(r, g, b)) / 510;
}

/** Mix towards white until lightness reaches `min`. */
export function paleAtLeast(hex: string, min: number): string {
  let c = rgb(hex);
  for (let i = 0; i < 20 && lightness(toHex(c)) < min; i++) c = c.map((x) => x + (255 - x) * 0.15) as [number, number, number];
  return toHex(c);
}

/** CIE L*a*b* (D65) of a "#RRGGBB" colour. */
export function lab(hex: string): [number, number, number] {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = rgb(hex).map(lin);
  const x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047;
  const y = r * 0.2126 + g * 0.7152 + b * 0.0722;
  const z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (t * 24389) / 27 / 116 + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

/** Perceptual distance between two colours (CIE76 delta E): about 2 is just noticeable, 20+ reads as a different colour. */
export function deltaE(a: string, b: string): number {
  const [l1, a1, b1] = lab(a);
  const [l2, a2, b2] = lab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}
