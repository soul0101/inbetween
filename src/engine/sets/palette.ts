/**
 * Time of day drives the whole palette: sky, sun or moon, stars, the haze that tints the
 * far plane, the tint on every set colour, the wash, the rim light and the lamps.
 */
import type { TimeOfDay } from "../spec";

export interface TimeLook {
  /** Sky gradient stops, top of the frame to the horizon. */
  sky: [number, string][];
  /** Glow and disc colours of the sun (or the moon at night). */
  sunGlow: string;
  sunDisc: string;
  sunR: number;
  moon: boolean;
  stars: boolean;
  /** Cloud fill and underside. */
  cloud: [string, string];
  cloudOpacity: number;
  /** Air between the viewer and the far plane: the far rows mix toward it. */
  haze: string;
  /** How strongly the back and front far rows take the haze. */
  hazeK: [number, number];
  /** Every set colour mixes toward this (null: no tint). Interiors and exteriors differ at night. */
  tint: { ext: [string, number]; int: [string, number] };
  wash: { ext: [string, number, "soft-light" | "multiply" | "screen"]; int: [string, number, "soft-light" | "multiply" | "screen"] };
  rim: { ext: string; int: string };
  /** Lamp glow strength 0..1 (interiors keep a little light on by day). */
  lamps: { ext: number; int: number };
  /** Window light shaft: colour, strength, how far it leans across the floor. */
  shaft: [string, number, number];
  /** Lit windows in far buildings: share of windows lit. */
  litShare: number;
}

export const TIMES: TimeOfDay[] = ["morning", "day", "golden", "dusk", "night"];

export const TIME_LOOK: Record<TimeOfDay, TimeLook> = {
  morning: {
    sky: [[0, "#6FBCE8"], [0.6, "#C9E9F2"], [1, "#F8E6C2"]],
    sunGlow: "#FFF2C8", sunDisc: "#FFF7DE", sunR: 34, moon: false, stars: false,
    cloud: ["#FFF8EA", "#BFDDEA"], cloudOpacity: 1,
    haze: "#CFE6EE", hazeK: [0.62, 0.42],
    tint: { ext: ["#FFE6C0", 0.05], int: ["#FFE6C0", 0.04] },
    wash: { ext: ["#FFDFA6", 0.2, "soft-light"], int: ["#FFDFA6", 0.2, "soft-light"] },
    rim: { ext: "#FFE7B0", int: "#FFE7B0" },
    lamps: { ext: 0, int: 0.35 },
    shaft: ["#FFF1C4", 0.13, 1.5],
    litShare: 0.12,
  },
  day: {
    sky: [[0, "#4AA3E0"], [0.6, "#9DD3EF"], [1, "#DDF1F2"]],
    sunGlow: "#FFFBEA", sunDisc: "#FFFDF2", sunR: 32, moon: false, stars: false,
    cloud: ["#FFFFFF", "#C6E0EE"], cloudOpacity: 1,
    haze: "#C4E2EE", hazeK: [0.58, 0.36],
    tint: { ext: ["#FFFFFF", 0], int: ["#FFFFFF", 0] },
    wash: { ext: ["#FFF4E0", 0.12, "soft-light"], int: ["#FFF0D8", 0.14, "soft-light"] },
    rim: { ext: "#FFF4D8", int: "#FFF0CC" },
    lamps: { ext: 0, int: 0.25 },
    shaft: ["#FFFBEA", 0.1, 0.7],
    litShare: 0.03,
  },
  golden: {
    sky: [[0, "#EE8459"], [0.5, "#F7B46A"], [1, "#FCE0A6"]],
    sunGlow: "#FFE2A0", sunDisc: "#FFF1C8", sunR: 74, moon: false, stars: false,
    cloud: ["#FFD9A8", "#F29E7A"], cloudOpacity: 1,
    haze: "#F2A878", hazeK: [0.6, 0.38],
    tint: { ext: ["#FF9A5A", 0.1], int: ["#FFA866", 0.08] },
    wash: { ext: ["#FF9A52", 0.2, "multiply"], int: ["#FFB466", 0.22, "soft-light"] },
    rim: { ext: "#FFD08A", int: "#FFD08A" },
    lamps: { ext: 0.15, int: 0.4 },
    shaft: ["#FFC27A", 0.17, 2.1],
    litShare: 0.2,
  },
  dusk: {
    sky: [[0, "#33306E"], [0.45, "#7E5A9E"], [0.78, "#E48A80"], [1, "#F6B886"]],
    sunGlow: "#FFB27A", sunDisc: "#FFD3A0", sunR: 84, moon: false, stars: true,
    cloud: ["#D98FA0", "#6E4E8E"], cloudOpacity: 0.95,
    haze: "#8E6FA6", hazeK: [0.6, 0.38],
    // Indoors the room is lit: a light dusk tint and a soft warm wash keep faces and clothes readable.
    tint: { ext: ["#4A3A86", 0.2], int: ["#4A3A7E", 0.08] },
    wash: { ext: ["#7A58B0", 0.22, "multiply"], int: ["#FFC890", 0.1, "soft-light"] },
    rim: { ext: "#FFB38A", int: "#FFC88A" },
    lamps: { ext: 0.75, int: 0.85 },
    shaft: ["#F0B0C0", 0.06, 2.4],
    litShare: 0.5,
  },
  night: {
    sky: [[0, "#0C1434"], [0.6, "#1C285A"], [1, "#34406E"]],
    sunGlow: "#C8D6FF", sunDisc: "#F2F0DC", sunR: 44, moon: true, stars: true,
    cloud: ["#3A4678", "#242E58"], cloudOpacity: 0.7,
    haze: "#2A3464", hazeK: [0.62, 0.42],
    tint: { ext: ["#1A2252", 0.3], int: ["#2A2A58", 0.14] },
    wash: { ext: ["#3A4A8A", 0.2, "multiply"], int: ["#FFB878", 0.14, "soft-light"] },
    rim: { ext: "#BFD4FF", int: "#FFCF8A" },
    lamps: { ext: 1, int: 1 },
    shaft: ["#BFD0FF", 0.05, 1.2],
    litShare: 0.62,
  },
};

/** Lamp and lit-window colours (emissive, never tinted). */
export const LAMP = "#FFE3A0";
export const LAMP_CORE = "#FFF4CF";
export const LIT_WINDOW = "#FFD98A";
