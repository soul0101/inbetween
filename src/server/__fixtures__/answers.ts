/**
 * Canned model answers (hand-written, the way a model might return them) and small builders
 * shared by the server tests. Nothing here talks to a network.
 */
import type { CastItem, CharacterItem, PropItem, SceneDoc } from "@/studio/contract";
import { repairCharacterSpec, repairPropSpec, repairSet, walkSeconds } from "../validate";

/* ------------------------------ Breakdown ------------------------------ */

/** For DEMO_SCRIPT: four cast members (one a group, one a prop), five scenes, wrapped in a fence. */
export const BREAKDOWN_ANSWER = `Here is the breakdown.

\`\`\`json
{
  "title": "\\"The Quiet Studio\\"",
  "cast": [
    { "id": "founder", "name": "The Founder", "kind": "character", "features": ["olive jacket", "laptop bag"], "description": "Has the story and no way to show it. Olive jacket, laptop bag." },
    { "id": "master", "name": "The Master", "kind": "character", "features": ["grey apron", "round glasses", "ink smudged cuffs"], "description": "Draws each character once, carefully. Grey apron, round glasses." },
    { "id": "quick-hands", "name": "Quick Hands", "kind": "character", "count": 4, "features": ["small", "blue sleeves"], "description": "A crowd of helpers who make the drawings move. Blue sleeves." },
    { "id": "coffee", "name": "Coffee", "kind": "prop", "features": ["steaming mug", "clay glaze"], "description": "Goes cold while the film is made. A steaming clay mug." }
  ],
  "scenes": [
    { "mentions": [ { "castId": "founder", "phrase": "founder" } ],
      "set": { "wall": "#F3EDE2", "floor": "#E4D9C6", "shape": "arch", "shapeColor": "#EADCC4", "shapeX": 1400 } },
    { "mentions": [ { "castId": "founder", "phrase": "She" }, { "castId": "master", "phrase": "the studio" } ],
      "set": { "wall": "#202020", "floor": "#101010", "shape": "disc", "shapeColor": "#000000", "shapeX": 400 } },
    { "mentions": [ { "castId": "master", "phrase": "The master" } ],
      "set": { "wall": "#EEF1F4", "floor": "#DCE2E8", "shape": "window", "shapeColor": "#D6DEE6", "shapeX": 1200 } },
    { "mentions": [ { "castId": "quick-hands", "phrase": "quick hands" } ],
      "set": { "wall": "#F1EEE4", "floor": "#E2DECF", "shape": "panel", "shapeColor": "#E6E1D0", "shapeX": 900 } },
    { "mentions": [ { "castId": "coffee", "phrase": "her coffee" }, { "castId": "coffee", "phrase": "coffee" } ],
      "set": { "wall": "#F6ECE4", "floor": "#E8D8CA", "shape": "none", "shapeColor": "#EDE0D3", "shapeX": 960 } }
  ]
}
\`\`\`
`;

/**
 * The same breakdown with features the filters reject (anatomy, motion, abstract, a prop duplicate):
 * soft problems, so the work retries once and then keeps the filtered value.
 */
export const BREAKDOWN_SOFT_ANSWER = BREAKDOWN_ANSWER.replace('"ink smudged cuffs"', '"ink stained hands", "always pointing"').replace('"laptop bag"', '"story notebook", "tired"');

/** Cast count is fine but only 3 scenes for 5 lines: fails validation. */
export const BREAKDOWN_BAD = JSON.stringify({
  title: "Short",
  cast: [{ id: "founder", name: "The Founder", kind: "character", features: ["olive jacket", "laptop bag"] }],
  scenes: [{ mentions: [], set: {} }],
});

/* ------------------------------- Drawing ------------------------------- */

export const SCARF_SVG = `<g><path d="M-13 -168 Q0 -161 13 -168 L15 -157 Q0 -149 -15 -157 Z" fill="#B5473A"/><rect x="3" y="-157" width="8" height="26" fill="#A23F33"/></g>`;

/** A character spec as a model writes it: loose names and colour forms that repair normalises. */
export const CHARACTER_RAW = {
  build: { height: 1.05, width: 1, head: 1, limb: 1 },
  skin: "#E5B595",
  hair: { style: "curly", color: "#3b2a22" },
  face: { brows: true, glasses: "none", beard: "none" },
  top: { style: "jacket", color: "olive", sleeve: "long", trim: "#5F6B46" },
  bottom: { style: "trousers", color: "rgb(74, 78, 90)" },
  shoes: "#3A3330",
  extras: [],
};

export const CHARACTER_ANSWER = "```json\n" + JSON.stringify(CHARACTER_RAW, null, 2) + "\n```";

/** Same character with a synonym style, ready for the retry test as the second (valid) answer. */
export const CHARACTER_ANSWER_SYNONYM = JSON.stringify({ ...CHARACTER_RAW, top: { ...CHARACTER_RAW.top, style: "T-Shirt" } });

/** Invalid: no colours at all. */
export const CHARACTER_BAD = JSON.stringify({ build: {}, hair: { style: "curly" }, top: { style: "jacket" } });

export const PROP_ANSWER = `<think>A mug, simple shapes.</think>
{
  "svg": "<g><rect x='10' y='20' width='60' height='60' rx='6' fill='#C98A5E'/><path d='M70 35 Q92 35 92 52 Q92 68 70 68' fill='none' stroke='#C98A5E' stroke-width='6'/></g>",
  "width": 100,
  "height": 90,
  "grip": { "x": 40, "y": 55 },
}`;

/* ------------------------------- Animation ------------------------------ */

/**
 * Seconds a clip needs to walk `distance` px at half the natural time (the validator allows down to 40%).
 * Computed from the engine so the fixtures keep working when the walk cycle is retuned.
 */
export const walkTime = (distance: number): number => Math.ceil(walkSeconds(distance) * 0.5 * 10) / 10;

/** Founder walks in from the left to x 300, then waves. Distance from the wing (-140) is 440 px. */
export function animateAnswer(): string {
  const t1 = Math.round((0.2 + walkTime(440)) * 10) / 10;
  return `\`\`\`json
{
  "duration": 7,
  "focusX": 900,
  "actors": [ { "id": "founder", "rig": "founder", "facing": 1 } ],
  "clips": [
    { "actor": "founder", "verb": "enter", "t0": 0.2, "t1": ${t1}, "params": { "from": "left", "x": 300 } },
    { "actor": "founder", "verb": "do", "t0": ${Math.round((t1 + 0.1) * 10) / 10}, "t1": ${Math.round((t1 + 1.4) * 10) / 10}, "params": { "motion": "wave" } }
  ]
}
\`\`\``;
}

/**
 * A blocking answer (what the model now writes): the founder is on stage, the helper walks in, the founder
 * hands the mug over, then both react, then a held picture.
 */
export const BLOCKING_ANSWER = JSON.stringify({
  start: ["founder"],
  holding: { founder: "mug" },
  beats: [
    { kind: "set-up", seconds: 1.5, lineup: ["founder", "helper"], acts: [{ who: "founder", does: "talk", to: "helper" }] },
    { kind: "action", seconds: 2, lineup: ["founder", "helper"], acts: [{ who: "founder", does: "give", to: "helper" }] },
    { kind: "reaction", seconds: 1.5, lineup: ["founder", "helper"], acts: [{ who: "helper", does: "cheer" }] },
    { kind: "hold", seconds: 0.8, lineup: ["founder", "helper"], acts: [] },
  ],
  caption: "She hands it to the studio.",
  description: "The Founder talks to the Helper, hands over the mug, and the Helper cheers.",
});

export const ANIMATE_BAD = JSON.stringify({
  duration: 5,
  actors: [{ id: "founder", rig: "founder" }],
  clips: [{ actor: "founder", verb: "do", t0: 1, t1: 2, params: { motion: "moonwalk" } }],
});

/* --------------------------------- Notes -------------------------------- */

export const NOTE_CHARACTER_ANSWER = `\`\`\`json
{
  "changes": [
    {
      "summary": "She wears a red scarf",
      "ops": [
        { "target": { "kind": "cast", "id": "founder" }, "op": "add", "path": "/spec/extras/-",
          "value": { "id": "red-scarf", "label": "red scarf", "attach": "neck", "layer": "front", "svg": ${JSON.stringify(SCARF_SVG)} } }
      ]
    }
  ]
}
\`\`\``;

export const NOTE_SCENE_ANSWER = JSON.stringify({
  changes: [
    {
      summary: "The wave starts earlier",
      ops: [
        { target: { kind: "scene", id: "scene-2" }, op: "replace", path: "/clips/1/t0", value: 2.4 },
        { target: { kind: "scene", id: "scene-2" }, op: "replace", path: "/clips/1/t1", value: 3.9 },
      ],
    },
  ],
});

export const NOTE_REFUSED_ANSWER = JSON.stringify({ refused: "I cannot change the soundtrack from here.\nSorry." });

export const NOTE_BAD = JSON.stringify({ changes: [{ summary: "Nothing useful", ops: [] }] });

/* --------------------------------- Builders ------------------------------ */

export function founder(over: Partial<CharacterItem> = {}): CharacterItem {
  return {
    id: "founder",
    name: "The Founder",
    kind: "character",
    features: ["olive jacket", "laptop bag"],
    color: "peach",
    status: "ready",
    spec: repairCharacterSpec(CHARACTER_RAW).value,
    ...over,
  };
}

export function helper(over: Partial<CharacterItem> = {}): CharacterItem {
  const raw = { ...CHARACTER_RAW, skin: "tan", top: { style: "tee", color: "#5B7FA6", sleeve: "short" } };
  return {
    id: "helper",
    name: "Helper",
    kind: "character",
    features: ["blue tee", "small"],
    color: "sage",
    status: "ready",
    spec: repairCharacterSpec(raw).value,
    ...over,
  };
}

export function mug(over: Partial<PropItem> = {}): PropItem {
  return {
    id: "mug",
    name: "Mug",
    kind: "prop",
    features: ["clay", "steaming"],
    color: "sky",
    status: "ready",
    spec: repairPropSpec({ svg: `<rect x="10" y="20" width="60" height="60" fill="#C98A5E"/>`, width: 100, height: 90, grip: { x: 40, y: 55 } }).value,
    ...over,
  };
}

export const cast = (): CastItem[] => [founder(), helper(), mug()];

export function sceneBase(over: Partial<SceneDoc> = {}): SceneDoc {
  return {
    id: "scene-2",
    line: "She hands it to the studio.",
    mentions: [{ castId: "founder", start: 0, end: 3 }],
    status: "empty",
    set: repairSet({}).value,
    duration: 5,
    actors: [],
    clips: [],
    camera: [],
    ...over,
  };
}
