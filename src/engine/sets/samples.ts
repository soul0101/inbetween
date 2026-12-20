/**
 * Composed sample places. Each keeps the middle third (x 640..1280) clear on the floor for
 * the cast, hangs dressing above head height (y < 380) or to the sides, and puts one or two
 * foreground pieces in the bottom corners. Wall colours are middle values so outlined
 * characters read against them.
 */
import type { PlaceSpec } from "../spec";

const WATER_TANK =
  '<path d="M40,120 L60,400 M260,120 L240,400 M60,300 L240,300" stroke-width="14" fill="none" stroke="#3A3247"/>' +
  '<rect x="30" y="20" width="240" height="190" rx="30" fill="#8A6A5A"/>' +
  '<path d="M30,70 H270 M30,150 H270" stroke-width="8" fill="none" stroke="#5E4438"/>' +
  '<path d="M20,30 Q150,-40 280,30 Z" fill="#6E5A6A"/>' +
  '<rect x="60" y="40" width="12" height="150" fill="#B08A78"/>';

export const SAMPLE_PLACES: Record<string, PlaceSpec> = {
  studio: {
    kind: "interior",
    time: "morning",
    wall: { color: "#3F8A86", pattern: "stripes", accent: "#57A29C", wainscot: "#8A5638" },
    ground: { color: "#B8764C", pattern: "boards" },
    view: "city",
    pieces: [
      { id: "window", kind: "window", label: "window", plane: "wall", x: 360, y: 330 },
      { id: "clock", kind: "clock", label: "clock", plane: "wall", x: 680, y: 200 },
      { id: "picture", kind: "frame", label: "picture", plane: "wall", x: 1330, y: 200 },
      { id: "shelf", kind: "shelf", label: "shelf", plane: "wall", x: 1620, y: 330 },
      { id: "lamp", kind: "pendant", label: "lamp", plane: "wall", x: 975, y: 40 },
      { id: "desk", kind: "desk", label: "desk", plane: "floor", x: 1620 },
      { id: "rug", kind: "rug", label: "rug", plane: "floor", x: 960 },
      { id: "fern", kind: "plant", label: "fern", plane: "front", x: 1830 },
    ],
  },
  office: {
    kind: "interior",
    time: "day",
    wall: { color: "#7FA8B0", pattern: "panels", accent: "#93B8BE" },
    ground: { color: "#8A7466", pattern: "carpet" },
    view: "city",
    pieces: [
      { id: "window", kind: "window", label: "window", plane: "wall", x: 1560, y: 320, color: "#EEF1F2", accent: "#3F6E8C" },
      { id: "board", kind: "whiteboard", label: "whiteboard", plane: "wall", x: 410, y: 300, accent: "#3F7CAC" },
      { id: "clock", kind: "clock", label: "clock", plane: "wall", x: 960, y: 170, color: "#3A3247", accent: "#F4F1EA" },
      { id: "desk", kind: "desk", label: "desk", plane: "floor", x: 1540, color: "#C9A27A", accent: "#3FA0A8" },
      { id: "chair", kind: "chair", label: "chair", plane: "floor", x: 1840, color: "#3A4A66", accent: "#E8B84A" },
      { id: "plant", kind: "plant", label: "plant", plane: "floor", x: 1300, scale: 0.75, color: "#4E8F68", accent: "#E9DCC0" },
      { id: "rack", kind: "server", label: "server rack", plane: "floor", x: 140 },
      { id: "fern", kind: "plant", label: "fern", plane: "front", x: 70, color: "#3F7D5C", accent: "#E9DCC0" },
    ],
  },
  home: {
    kind: "interior",
    time: "dusk",
    wall: { color: "#B06E6A", pattern: "panels", accent: "#C4827A", wainscot: "#6E4A5A" },
    ground: { color: "#94603F", pattern: "boards" },
    view: "hills",
    pieces: [
      { id: "window", kind: "window", label: "window", plane: "wall", x: 1480, y: 320, color: "#F3E2C8", accent: "#3F6E7A" },
      { id: "picture", kind: "frame", label: "picture", plane: "wall", x: 400, y: 280, color: "#E8B84A", accent: "#F2A65A" },
      { id: "sofa", kind: "sofa", label: "sofa", plane: "floor", x: 400, color: "#3F6E7A", accent: "#E8B84A" },
      { id: "lamp", kind: "floor-lamp", label: "lamp", plane: "floor", x: 90 },
      { id: "books", kind: "bookcase", label: "bookcase", plane: "floor", x: 1790 },
      { id: "rug", kind: "rug", label: "rug", plane: "floor", x: 960, color: "#E2C79A", accent: "#3F6E7A" },
      { id: "sconce", kind: "sconce", label: "wall lamp", plane: "wall", x: 1080, y: 300 },
      { id: "fern", kind: "plant", label: "plant", plane: "front", x: 1840, scale: 0.9 },
    ],
  },
  cafe: {
    kind: "interior",
    time: "golden",
    wall: { color: "#B0644E", pattern: "brick", accent: "#C47A60" },
    ground: { color: "#C9B08E", pattern: "tiles" },
    view: "city",
    pieces: [
      { id: "window", kind: "window", label: "window", plane: "wall", x: 1520, y: 310, color: "#2F4C4E", accent: "#E8B84A" },
      { id: "sign", kind: "sign", label: "menu sign", plane: "wall", x: 330, y: 210, color: "#2F4C4E", accent: "#E8B84A" },
      { id: "poster", kind: "poster", label: "poster", plane: "wall", x: 960, y: 210, accent: "#3F8A86" },
      { id: "lamp-a", kind: "pendant", label: "lamp", plane: "wall", x: 720, y: 30, color: "#2F4C4E" },
      { id: "lamp-b", kind: "pendant", label: "lamp", plane: "wall", x: 1200, y: 30, color: "#2F4C4E" },
      { id: "counter", kind: "counter", label: "counter", plane: "floor", x: 300, color: "#2F5E5A", accent: "#E9DCC0" },
      { id: "table", kind: "table", label: "table", plane: "floor", x: 1640, color: "#C98A5A" },
      { id: "chair", kind: "chair", label: "chair", plane: "floor", x: 1830, color: "#7A4A30", accent: "#D9624F" },
      { id: "plant", kind: "plant", label: "plant", plane: "front", x: 1880, scale: 0.85 },
    ],
  },
  street: {
    kind: "exterior",
    time: "day",
    ground: { color: "#C2B09A", pattern: "pavement" },
    view: "city",
    pieces: [
      { id: "flats", kind: "building", label: "flats", plane: "mid", x: 110, color: "#C98A6A", accent: "#F3E7CF" },
      { id: "bakery", kind: "shopfront", label: "bakery", plane: "mid", x: 690, color: "#5E8C9A", accent: "#D9624F" },
      { id: "office", kind: "building", label: "office block", plane: "mid", x: 1330, color: "#8C8FB8", accent: "#E9DCC0", scale: 1.1 },
      { id: "tree", kind: "tree", label: "tree", plane: "mid", x: 1800 },
      { id: "lamp", kind: "streetlamp", label: "street lamp", plane: "floor", x: 1560 },
      { id: "sign", kind: "sign", label: "sign", plane: "floor", x: 300, color: "#2F5E6E" },
      { id: "bush", kind: "bush", label: "bush", plane: "front", x: 1860 },
    ],
  },
  park: {
    kind: "exterior",
    time: "golden",
    ground: { color: "#86A35A", pattern: "grass" },
    view: "hills",
    pieces: [
      { id: "tree-l", kind: "tree", label: "tree", plane: "mid", x: 170, scale: 1.1 },
      { id: "tree-r", kind: "tree", label: "tree", plane: "mid", x: 1760, scale: 1.2, color: "#6C8A52" },
      { id: "hedge", kind: "bush", label: "hedge", plane: "mid", x: 1420, color: "#5E8A50", accent: "#F2D08A" },
      { id: "fence", kind: "fence", label: "fence", plane: "mid", x: 900 },
      { id: "lamp", kind: "streetlamp", label: "lamp", plane: "floor", x: 420 },
      { id: "bench", kind: "bench", label: "bench", plane: "floor", x: 1500 },
      { id: "bush-l", kind: "bush", label: "bush", plane: "front", x: 90, color: "#4F6E48" },
    ],
  },
  rooftop: {
    kind: "exterior",
    time: "night",
    ground: { color: "#8A7E8E", pattern: "tiles" },
    view: "city",
    pieces: [
      { id: "rail-l", kind: "fence", label: "railing", plane: "mid", x: 300, color: "#B8BCD0" },
      { id: "rail-r", kind: "fence", label: "railing", plane: "mid", x: 1620, color: "#B8BCD0" },
      { id: "tank", kind: "drawn", label: "water tank", plane: "mid", x: 1720, width: 300, height: 400, scale: 1.2, color: "#8A6A5A", svg: WATER_TANK },
      { id: "lamp", kind: "streetlamp", label: "lamp", plane: "floor", x: 1320, scale: 0.85 },
      { id: "planter", kind: "plant", label: "planter", plane: "floor", x: 130, scale: 0.9 },
      { id: "bench", kind: "bench", label: "bench", plane: "floor", x: 450, color: "#9A6240" },
      { id: "crates", kind: "boxes", label: "crates", plane: "front", x: 90, scale: 0.9 },
    ],
  },
};
