/**
 * Sample cast and a two-scene sample film in the house style. Used by the lab, the tests
 * and as fixtures. Six deliberately different characters plus three props.
 */
import type { CastItem, SceneDoc } from "@/studio/contract";
import type { CharacterSpec, PropSpec } from "../spec";

const INK = "#1C1B19";

const pencil =
  '<g transform="rotate(-16 29 -89)"><rect x="27.3" y="-114" width="3.4" height="30" rx="1.7" fill="#DDB64A"/>' +
  '<polygon points="27.3,-114 30.7,-114 29,-119" fill="#E9D9B8"/></g>';
const megaphone = `<path d="M31 -94l19 -9v28l-19 -9z" fill="${INK}"/><rect x="26" y="-93" width="6" height="8" rx="1.5" fill="${INK}"/>`;
const scarf =
  '<path d="M-9 -158 Q0 -150 9 -158 L10 -152 Q0 -144 -10 -152Z" fill="#A65A4E"/><rect x="2.5" y="-153" width="5.5" height="24" rx="2.4" fill="#A65A4E"/>';

export const SAMPLE_SPECS: Record<string, CharacterSpec> = {
  founder: {
    build: { height: 1, width: 1, head: 1, limb: 1 },
    skin: "#DDA98A",
    hair: { style: "curly", color: "#3A2A22" },
    face: { brows: true, glasses: "none", beard: "none" },
    top: { style: "jacket", color: "#7C8A5E", sleeve: "long", trim: "#E9E2D4" },
    bottom: { style: "trousers", color: "#2E2D2A" },
    shoes: INK,
    extras: [],
  },
  master: {
    build: { height: 1.12, width: 0.95, head: 0.97, limb: 0.95 },
    skin: "#C99672",
    hair: { style: "short", color: "#D9D3C7" },
    face: { brows: true, glasses: "round", beard: "stubble" },
    top: { style: "sweater", color: "#6F8FAF", sleeve: "long" },
    bottom: { style: "trousers", color: "#2B3A4A" },
    shoes: INK,
    extras: [{ id: "pencil", label: "yellow pencil", attach: "handR", layer: "front", svg: `<g transform="translate(-1 14)">${pencil}</g>` }],
  },
  hand: {
    build: { height: 0.88, width: 0.94, head: 1.05, limb: 1 },
    skin: "#E6BE9E",
    hair: { style: "cap", color: "#3F5F4B" },
    face: { brows: false, glasses: "none", beard: "none" },
    top: { style: "tee", color: "#86AE8B", sleeve: "short" },
    bottom: { style: "trousers", color: "#3F5F4B" },
    shoes: "#2A4033",
    extras: [],
  },
  nexus: {
    build: { height: 1.03, width: 1, head: 1, limb: 1 },
    skin: "#B67F5E",
    hair: { style: "bun", color: INK },
    face: { brows: true, glasses: "none", beard: "none" },
    top: { style: "hoodie", color: "#DDB64A", sleeve: "long", trim: "#F4EEE3" },
    bottom: { style: "trousers", color: "#2E2D2A" },
    shoes: INK,
    extras: [{ id: "megaphone", label: "black megaphone", attach: "handR", layer: "front", svg: `<g transform="translate(-1.5 13.5)">${megaphone}</g>` }],
  },
  editor: {
    build: { height: 0.95, width: 0.92, head: 1, limb: 0.92 },
    skin: "#EFC6A6",
    hair: { style: "bob", color: "#8A4B2E" },
    face: { brows: true, glasses: "square", beard: "none" },
    top: { style: "dress", color: "#C4908C", sleeve: "short", trim: "#8C5A57" },
    bottom: { style: "skirt", color: "#C4908C" },
    shoes: "#5A3E36",
    extras: [],
  },
  producer: {
    build: { height: 1.08, width: 1.14, head: 1.02, limb: 1.1 },
    skin: "#8E5B3E",
    hair: { style: "afro", color: "#2A211C" },
    face: { brows: true, glasses: "none", beard: "full" },
    top: { style: "coat", color: "#A99A82", sleeve: "long", trim: "#E9E2D4" },
    bottom: { style: "trousers", color: "#3B3A36" },
    shoes: INK,
    extras: [{ id: "scarf", label: "rust scarf", attach: "neck", layer: "front", svg: `<g transform="translate(0 7)">${scarf}</g>` }],
  },
};

export const SAMPLE_NAMES: Record<string, string> = {
  founder: "Founder",
  master: "Master",
  hand: "Quick hand",
  nexus: "Nexus",
  editor: "Editor",
  producer: "Producer",
};

export const SAMPLE_PROPS: Record<string, PropSpec> = {
  story: {
    width: 200,
    height: 24,
    svg:
      '<rect x="8" y="0" width="190" height="14" rx="3" fill="#F1ECE2"/>' +
      '<rect x="0" y="6" width="200" height="18" rx="3" fill="#FFFDF8"/>' +
      '<rect x="16" y="13" width="72" height="4" rx="2" fill="#D6CEBD"/><rect x="96" y="13" width="40" height="4" rx="2" fill="#D6CEBD"/>',
  },
  coffee: {
    width: 20,
    height: 26,
    grip: { x: 8, y: 17 },
    svg:
      '<path d="M15 12h2.4a3.6 3.6 0 0 1 0 7.2H15" fill="none" stroke="#FFFDF8" stroke-width="2.2"/>' +
      '<rect x="1" y="9" width="15" height="17" rx="3" fill="#FFFDF8"/><rect x="1" y="14" width="15" height="4.5" fill="#C9B79C"/>' +
      '<path d="M6 6c-1.5-2 1.5-3 0-5M11 6c-1.5-2 1.5-3 0-5" fill="none" stroke="#FFFDF8" stroke-width="1.4" stroke-linecap="round"/>',
  },
  megaphone: {
    width: 30,
    height: 20,
    grip: { x: 4, y: 12 },
    svg: `<path d="M7 7l21 -7v20l-21 -7z" fill="${INK}"/><rect x="1" y="6" width="7" height="9" rx="2" fill="${INK}"/>`,
  },
};

export const SAMPLE_PROP_NAMES: Record<string, string> = { story: "Story", coffee: "Coffee", megaphone: "Megaphone" };

export const SAMPLE_CAST: CastItem[] = [
  ...Object.entries(SAMPLE_SPECS).map(
    ([id, spec]): CastItem => ({ id, name: SAMPLE_NAMES[id], kind: "character", features: [], color: null, status: "ready", spec, count: id === "hand" ? 3 : 1 }),
  ),
  ...Object.entries(SAMPLE_PROPS).map(([id, spec]): CastItem => ({ id, name: SAMPLE_PROP_NAMES[id], kind: "prop", features: [], color: null, status: "ready", spec })),
];

export const SAMPLE_FILM: SceneDoc[] = [
  {
    id: "s1",
    line: "A founder has a story to tell and no one to animate it.",
    mentions: [],
    status: "ready",
    set: { wall: "#EFE9DC", floor: "#E3DAC8", shape: "disc", shapeColor: "#EADCC6", shapeX: 960 },
    duration: 7,
    caption: { text: "A founder has a story to tell", position: "bottom" },
    actors: [
      { id: "founder", rig: "founder" },
      { id: "pages", rig: "story", x: 1180 },
      { id: "cup", rig: "coffee" },
    ],
    clips: [
      { id: "a1", actor: "founder", verb: "enter", t0: 0, t1: 1.8, params: { from: "left", x: 820 } },
      { id: "a2", actor: "pages", verb: "enter", t0: 0.9, t1: 1.5, params: { style: "drop", x: 1180 } },
      { id: "a3", actor: "founder", verb: "do", t0: 2.0, t1: 4.0, params: { motion: "point" } },
      { id: "a4", actor: "cup", verb: "enter", t0: 2.4, t1: 3.0, params: { style: "pop", x: 640 } },
      { id: "a5", actor: "founder", verb: "do", t0: 4.2, t1: 5.8, params: { motion: "shrug" } },
      { id: "a6", actor: "founder", verb: "do", t0: 5.9, t1: 7, params: { motion: "think" } },
    ],
    camera: [],
  },
  {
    id: "s2",
    line: "A crowd of quick hands makes them move.",
    mentions: [],
    status: "ready",
    set: { wall: "#EFE9DC", floor: "#E3DAC8", shape: "arch", shapeColor: "#D2DDCB", shapeX: 1180 },
    duration: 9,
    caption: { text: "A crowd of quick hands makes them move", position: "top" },
    actors: [
      { id: "founder", rig: "founder", x: 330 },
      { id: "master", rig: "master", x: 560 },
      { id: "pages", rig: "story", x: 1260 },
      { id: "h1", rig: "hand", facing: -1 },
      { id: "h2", rig: "hand", facing: -1 },
      { id: "h3", rig: "hand", facing: -1 },
      { id: "nexus", rig: "nexus", x: 1690, facing: -1 },
    ],
    clips: [
      { id: "b1", actor: "h1", verb: "enter", t0: 0.2, t1: 2.0, params: { from: "right", x: 1110 } },
      { id: "b2", actor: "h2", verb: "enter", t0: 0.2, t1: 2.0, params: { from: "right", x: 1260 } },
      { id: "b3", actor: "h3", verb: "enter", t0: 0.2, t1: 2.0, params: { from: "right", x: 1410 } },
      { id: "b4", actor: "founder", verb: "do", t0: 0.4, t1: 2.2, params: { motion: "wave" } },
      { id: "b5", actor: "nexus", verb: "do", t0: 0.6, t1: 3.0, params: { motion: "talk" } },
      { id: "b6", actor: "h1", verb: "hold", t0: 2.3, t1: 4.0, params: { prop: "pages", at: "overhead" } },
      { id: "b7", actor: "h2", verb: "hold", t0: 2.3, t1: 4.0, params: { prop: "pages", at: "overhead" } },
      { id: "b8", actor: "h3", verb: "hold", t0: 2.3, t1: 4.0, params: { prop: "pages", at: "overhead" } },
      { id: "b9", actor: "h1", verb: "move", t0: 4.3, t1: 6.6, params: { x: 830 } },
      { id: "b10", actor: "h2", verb: "move", t0: 4.3, t1: 6.6, params: { x: 980 } },
      { id: "b11", actor: "h3", verb: "move", t0: 4.3, t1: 6.6, params: { x: 1130 } },
      { id: "b12", actor: "master", verb: "do", t0: 4.6, t1: 6.2, params: { motion: "nod" } },
      { id: "b13", actor: "founder", verb: "do", t0: 6.8, t1: 8.6, params: { motion: "cheer" } },
      { id: "b14", actor: "nexus", verb: "do", t0: 6.9, t1: 8.3, params: { motion: "jump" } },
    ],
    camera: [],
  },
];
