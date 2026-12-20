/**
 * A tiny hand-written film, used only when the recorded project is missing or unreadable.
 */
import type { CharacterSpec, PropSpec } from "@/engine/spec";

const BASE_FACE: CharacterSpec["face"] = { brows: true, glasses: "none", beard: "none" };

export const FOUNDER_SPEC: CharacterSpec = {
  build: { height: 1, width: 1, head: 1, limb: 1 },
  skin: "#E5B595",
  hair: { style: "curly", color: "#3B2A22" },
  face: BASE_FACE,
  top: { style: "jacket", color: "#7C8A5E", sleeve: "long", trim: "#5F6B46" },
  bottom: { style: "trousers", color: "#4A4E5A" },
  shoes: "#3A3330",
  extras: [],
};

export const STORY_SPEC: PropSpec = {
  width: 90,
  height: 110,
  grip: { x: 45, y: 62 },
  svg:
    `<g>` +
    `<rect x="14" y="10" width="64" height="88" rx="3" fill="#E4DCCB" transform="rotate(-7 46 54)"/>` +
    `<rect x="12" y="8" width="64" height="88" rx="3" fill="#EFE8D9" transform="rotate(4 44 52)"/>` +
    `<rect x="13" y="11" width="64" height="88" rx="3" fill="#FBF8F1" stroke="#CFC4AC" stroke-width="2"/>` +
    `<line x1="23" y1="28" x2="61" y2="28" stroke="#9A9282" stroke-width="3" stroke-linecap="round"/>` +
    `<line x1="23" y1="40" x2="67" y2="40" stroke="#B8B0A2" stroke-width="3" stroke-linecap="round"/>` +
    `<line x1="23" y1="51" x2="64" y2="51" stroke="#B8B0A2" stroke-width="3" stroke-linecap="round"/>` +
    `<line x1="23" y1="62" x2="56" y2="62" stroke="#B8B0A2" stroke-width="3" stroke-linecap="round"/>` +
    `<line x1="23" y1="73" x2="66" y2="73" stroke="#B8B0A2" stroke-width="3" stroke-linecap="round"/>` +
    `<line x1="23" y1="84" x2="48" y2="84" stroke="#B8B0A2" stroke-width="3" stroke-linecap="round"/>` +
    `</g>`,
};

