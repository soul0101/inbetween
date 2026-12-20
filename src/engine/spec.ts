/**
 * What a model designs. The engine turns a spec into drawings in the house style
 * (see `kit/`): the skeleton, limbs and garments are ours, so every character moves
 * cleanly; the model chooses proportions, palette and garments and draws the parts
 * that make a character specific.
 *
 * FROZEN CONTRACT shared by the engine, the server prompts and the UI.
 * Additive optional fields only.
 */

/** "#RRGGBB" */
export type Hex = string;

/**
 * Character space at rest: x right, y down, origin on the ground between the feet.
 * L and R are screen-left and screen-right with the character facing the viewer.
 * The default figure is 208 units tall. `build` multipliers scale these.
 */
export const HOUSE = {
  height: 208,
  /** Half-width of the head (film look v5: a big readable head). */
  headRadius: 23,
  joints: {
    head: [0, -176],
    neck: [0, -150],
    chest: [0, -112],
    hips: [0, -86],
    shoulderL: [-19, -141],
    shoulderR: [19, -141],
    elbowL: [-25, -109],
    elbowR: [25, -109],
    handL: [-27, -80],
    handR: [27, -80],
    hipL: [-9, -85],
    hipR: [9, -85],
    kneeL: [-10, -45],
    kneeR: [10, -45],
    footL: [-11, -8],
    footR: [11, -8],
  },
  /** Torso box (shoulders to hem of a default top). */
  torso: { x: -24, y: -151, w: 48, h: 70 },
  /** Limb thickness. */
  limb: { arm: 12, leg: 16 },
} as const;

export type HairStyle =
  | "short"
  | "side-part"
  | "curly"
  | "afro"
  | "bob"
  | "long"
  | "bun"
  | "ponytail"
  | "cap"
  | "beanie"
  | "bald";

export type TopStyle = "tee" | "shirt" | "sweater" | "hoodie" | "jacket" | "coat" | "dress" | "apron";
export type BottomStyle = "trousers" | "shorts" | "skirt";
export type AttachPoint = "head" | "neck" | "chest" | "hips" | "handL" | "handR";

/**
 * SVG rules for anything a model draws: elements g, path, rect, circle, ellipse,
 * polygon, polyline, line only; flat fills and plain strokes; no text, images,
 * gradients, filters, styles, scripts or links.
 */
export interface DrawnPart {
  /** kebab-case, unique within the character. */
  id: string;
  /** Plain name, e.g. "red scarf". */
  label: string;
  /** The body part it moves with. */
  attach: AttachPoint;
  layer: "front" | "back";
  /** SVG fragment in character space at rest (see HOUSE). */
  svg: string;
}

export interface CharacterSpec {
  /** Multipliers around the house default. Each 0.85 to 1.2. */
  build: { height: number; width: number; head: number; limb: number };
  skin: Hex;
  hair: { style: HairStyle; color: Hex };
  face: { brows: boolean; glasses: "none" | "round" | "square"; beard: "none" | "stubble" | "full"; moustache?: boolean };
  /** Iris colour. Default dark brown. */
  eye?: Hex;
  top: { style: TopStyle; color: Hex; sleeve: "long" | "short"; trim?: Hex };
  bottom: { style: BottomStyle; color: Hex };
  shoes: Hex;
  /** 0 to 4 drawn pieces: scarf, hat, badge, tool belt, a tool in the hand. */
  extras: DrawnPart[];
}

export interface PropSpec {
  /** SVG fragment drawn in a box 0..width by 0..height (each at most 240). Same SVG rules as DrawnPart. */
  svg: string;
  width: number;
  height: number;
  /** Where a hand holds it, in the same box. Omit for things that stand on the floor. */
  grip?: { x: number; y: number };
  /** On-stage size multiplier. Default 1. */
  scale?: number;
}

export type SetShape = "arch" | "disc" | "panel" | "window" | "none";

/** A flat studio set: wall, floor band and one geometric shape. All paler than the cast. */
export interface SetSpec {
  wall: Hex;
  floor: Hex;
  shape: SetShape;
  shapeColor: Hex;
  /** Stage x of the shape's centre, 0..1920. */
  shapeX: number;
}

/* ------------------------------ Places (film look v5) ------------------------------ */

export type TimeOfDay = "morning" | "day" | "golden" | "dusk" | "night";

/** The planes of a scene, back to front. The cast stands between "floor" and "front". */
export type PlaneId = "sky" | "far" | "mid" | "wall" | "floor" | "front" | "light";

/** Pieces in the house set library (see `sets/`). "drawn" is a piece a model draws. */
export type PieceKind =
  | "window" | "door" | "frame" | "clock" | "shelf" | "whiteboard" | "screen" | "poster" | "pendant" | "sconce"
  | "bookcase" | "desk" | "table" | "chair" | "sofa" | "counter" | "plant" | "floor-lamp" | "easel" | "rug" | "boxes" | "server"
  | "tree" | "bush" | "building" | "shopfront" | "bench" | "streetlamp" | "fence" | "sign"
  | "drawn";

export interface SetPiece {
  /** kebab-case, unique within the place. */
  id: string;
  kind: PieceKind;
  /** Plain name for the layers list, e.g. "window". */
  label: string;
  /**
   * "wall": hangs on the wall. "floor": stands on the floor behind or beside the cast.
   * "mid": outdoors, behind the ground line. "front": foreground, cropped by the frame, a little out of focus.
   */
  plane: "wall" | "floor" | "mid" | "front";
  /** Stage x of the piece's centre, 0..1920. */
  x: number;
  /** Wall pieces only: stage y of the centre, 120..600. */
  y?: number;
  /** 0.6 to 1.6, default 1. */
  scale?: number;
  color?: Hex;
  accent?: Hex;
  /** kind "drawn" only: SVG in a box 0..width by 0..height (each at most 400). Same SVG rules as DrawnPart. */
  svg?: string;
  width?: number;
  height?: number;
}

/**
 * A place the film is set in, designed once and reused by every scene set there.
 * The engine builds it as a stack of planes (sky, far, wall or mid, floor, front, light).
 */
export interface PlaceSpec {
  kind: "interior" | "exterior";
  time: TimeOfDay;
  /** Interiors only. */
  wall?: { color: Hex; pattern: "plain" | "stripes" | "panels" | "brick" | "tiles"; accent: Hex; wainscot?: Hex };
  ground: { color: Hex; pattern: "boards" | "plain" | "tiles" | "carpet" | "pavement" | "grass" | "sand" };
  /** The far plane: seen through the windows indoors, behind everything outdoors. */
  view: "city" | "hills" | "sea" | "trees" | "sky";
  /** 4 to 9 pieces. */
  pieces: SetPiece[];
}

/** Faces a character can act (an `emote` clip names one). */
export type Emotion = "neutral" | "warm" | "happy" | "proud" | "determined" | "worried" | "sad" | "shocked" | "thinking";

export interface MotionInfo {
  /** Id used in a `do` clip. */
  id: string;
  /** Third-person verb for the timeline, e.g. "waves". */
  label: string;
  /** One line for the model that writes scenes. */
  description: string;
  /** Natural length in seconds (one cycle if it loops). */
  duration: number;
  loop: boolean;
  /** "character" motions need a rig; "prop" motions work on any drawing. */
  for: "character" | "prop";
}
