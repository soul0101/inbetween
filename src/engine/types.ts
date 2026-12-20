/**
 * Core data types for the 2D character animation engine.
 *
 * Coordinate conventions
 * - Character space: origin at ground centre between the feet, SVG y-down
 *   (so "up" is negative y). A rig faces +x (screen right) at rest.
 * - Rotations are in degrees, positive = clockwise on screen (SVG convention).
 * - Stage space: logical 1920 x 1080, y-down.
 */

export type Vec2 = { x: number; y: number };
export type BoneId = string;

export type EaseName =
  | "linear"
  | "inQuad"
  | "outQuad"
  | "inOutQuad"
  | "inCubic"
  | "outCubic"
  | "inOutCubic"
  | "inQuint"
  | "outQuint"
  | "inOutQuint"
  | "inOutSine"
  | "inBack"
  | "outBack"
  | "inOutBack"
  | "settle"
  | "step"
  | "hold";

/* ------------------------------------------------------------------ */
/* Skeleton template                                                   */
/* ------------------------------------------------------------------ */

export interface BoneDef {
  id: BoneId;
  parent: BoneId | null;
  /** Secondary bone (tail, ear, hair). Its rotation gets follow-through. */
  appendage?: boolean;
  /** A rig may omit optional bones. */
  optional?: boolean;
  /** Allowed local rotation range in degrees (used by the screen test). */
  limits?: [number, number];
  /** Follow-through settings for appendage bones. */
  follow?: { lag: number; gain: number };
}

export interface SkeletonTemplate {
  id: string;
  /** Bones in topological order (every parent precedes its children). */
  bones: BoneDef[];
}

/* ------------------------------------------------------------------ */
/* Rig                                                                 */
/* ------------------------------------------------------------------ */

export interface RigPart {
  id: string;
  bone: BoneId;
  /** Draw order: higher draws on top. Ties keep declaration order. */
  z: number;
  /** SVG markup drawn in rest pose, in character space. */
  svg: string;
  /** Optional alternate drawing shown when a pose channel is >= threshold (default 0.5). */
  alt?: { channel: string; svg: string; threshold?: number };
  /**
   * Optional offset in bone space driven by a pose channel: the part moves by
   * (x, y) * channel value. Used for eyes and shoes that look toward the direction of travel.
   */
  shift?: { channel: string; x: number; y?: number }[];
  /**
   * Limb chain (film look v5): every part sharing a chain id draws its `outline` first, then its
   * fill, so a whole arm or leg reads as one outlined shape across its bones.
   */
  chain?: string;
  /** Outline pass of a chained part, in the same space as `svg`. */
  outline?: string;
  /**
   * Alternate drawings chosen by pose channels (hand shapes): the variant whose channel is highest
   * and at least 0.5 replaces `svg`.
   */
  variants?: { channel: string; svg: string }[];
  /** A part drawn every frame from the pose's face channels (the acting face). */
  face?: FaceSpec;
  /** Pose channel (0..1) that fades this part out, e.g. a hand-held extra while that hand holds a prop. */
  fade?: string;
}

/**
 * A front-plane piece moved aside for the cast in this shot (layer-local units): drawn as
 * translate(dx dy) then scaled by `scale` about (ox, oy); `hidden` leaves it out.
 */
export interface PieceFit {
  id: string;
  dx: number;
  dy: number;
  scale: number;
  ox: number;
  oy: number;
  hidden?: boolean;
}

/** What the per-frame face drawing needs to know about a character (see look/face.ts). */
export interface FaceSpec {
  /** Head centre in character space and scale of the unit head (half-width 23). */
  cx: number;
  cy: number;
  k: number;
  /** "ears" draws under the head; "front" draws the features over it. */
  layer: "ears" | "front";
  skin: string;
  hair: string;
  eye: string;
  /** Line colour of the character. */
  line: string;
  glasses: "none" | "round" | "square";
  beard: "none" | "stubble" | "full";
  moustache: boolean;
  brows: boolean;
  /** Side the light comes from, for the ears' shade. */
  light: 1 | -1;
}

/** A point attached to a bone, given in rest-pose character space. */
export interface Anchor {
  bone: BoneId;
  x: number;
  y: number;
}

export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Rig {
  id: string;
  name: string;
  /** SkeletonTemplate id, e.g. "biped". */
  template: string;
  /** Pivot position of every bone at rest, in character space. */
  joints: Record<BoneId, Vec2>;
  parts: RigPart[];
  anchors: { handL: Anchor; handR: Anchor; mouth: Anchor; top: Anchor };
  /** Rest-pose bounds of the drawing, in character space. */
  bounds: Bounds;
  palette: string[];
  /**
   * Stage units per character unit when the actor's own scale is 1. House rigs are drawn
   * 208 units tall and use about 2.6 so a figure fills half the 1080 stage. Default 1.
   */
  scale?: number;
}

/** A non-rig drawing that can be held or placed (grip point at its origin). */
export interface Prop {
  id: string;
  name: string;
  svg: string;
  bounds: Bounds;
  /** True when the origin is a hand grip; false when the origin is the bottom centre. */
  grip?: boolean;
  /** Stage units per prop unit when the actor's scale is 1 (default 1). */
  scale?: number;
}

/* ------------------------------------------------------------------ */
/* Pose and motion                                                     */
/* ------------------------------------------------------------------ */

export interface RootTransform {
  dx: number;
  dy: number;
  /** Squash and stretch, scaled about the character origin (ground centre). */
  sx: number;
  sy: number;
}

export interface Pose {
  /** Rotation in degrees relative to rest, per bone. Missing = 0. */
  rot: Record<BoneId, number>;
  root: RootTransform;
  /** Named scalar channels, e.g. blink (0 open .. 1 closed), mouth (0 closed .. 1 open). */
  channels: Record<string, number>;
}

export interface Keyframe {
  /** Normalised time 0..1 within the motion. */
  t: number;
  value: number;
  /** Ease of the segment that starts at this key. Default "inOutSine". */
  ease?: EaseName;
}

export type RootChannel = keyof RootTransform;

export interface Motion {
  id: string;
  template: string;
  /** Seconds. */
  duration: number;
  loop: boolean;
  tracks: Record<BoneId, Keyframe[]>;
  root?: Partial<Record<RootChannel, Keyframe[]>>;
  channels?: Record<string, Keyframe[]>;
  /** Interpolate with a Catmull-Rom spline through keys instead of per-key eases (for baked motions). */
  spline?: boolean;
  /** For turn-like motions: normalised time at which the facing flips. */
  flipAt?: number;
}

export interface MotionParams {
  /** Playback rate multiplier. Default 1. */
  speed?: number;
  /** Scales rotations, root offsets and squash amount. Default 1. */
  amplitude?: number;
}

/* ------------------------------------------------------------------ */
/* Scene / action script                                               */
/* ------------------------------------------------------------------ */

export type Asset =
  | { kind: "rig"; id: string; rig: Rig }
  | { kind: "svg"; id: string; svg: string; bounds: Bounds }
  | { kind: "lottie"; id: string; src: string };

export interface SceneLayer {
  id: string;
  /** 0 = fixed to the screen (sky), 1 = moves with the stage/actors, above 1 = foreground. */
  depth: number;
  /** SVG markup in stage space (1920 x 1080). May bleed past the stage on every side. */
  svg: string;
  /** Which plane of the scene this is (spec.ts PlaneId). */
  plane?: "sky" | "far" | "mid" | "wall" | "floor" | "front" | "light";
  /** Plain name for the layers list, e.g. "Wall". */
  label?: string;
  /** Drawn after the actors (foreground, light). */
  front?: boolean;
  /** Blur in stage px (a foreground out of focus). */
  blur?: number;
  blend?: "normal" | "multiply" | "screen" | "soft-light";
  /** 0..1, default 1. */
  opacity?: number;
  /** Fixed to the frame, not the world (a light wash). */
  screen?: boolean;
  /** Pieces inside this layer, for selection and the layers list: stage-space boxes at rest. */
  pieces?: { id: string; label: string; x: number; y: number; w: number; h: number }[];
}

/** How a scene is lit and finished. */
export interface SceneLook {
  /** Side the light comes from: -1 screen-left, 1 screen-right. */
  light: 1 | -1;
  /** Colour of the light edge on the cast. */
  rim?: string;
  /** Paper grain strength 0..1 (0.34 is the house value). */
  grain: number;
  /** Vignette strength 0..1 (0.4 is the house value). */
  vignette: number;
}

export interface CameraKey {
  /** Seconds. */
  t: number;
  /** Centre of view in stage space. */
  x: number;
  y: number;
  zoom: number;
  ease?: EaseName;
}

export type Verb = "enter" | "exit" | "move" | "face" | "do" | "hold" | "give" | "emote" | "set" | "wait";

export interface SceneActor {
  id: string;
  /** Rig id (key into the rigs map passed to evaluateScene). */
  rig: string;
  /** Initial state. */
  x?: number;
  y?: number;
  facing?: 1 | -1;
  scale?: number;
  prop?: string | null;
  /** Hand holding `prop`. Default: the hand away from the facing direction, so the front hand is free to gesture. */
  hand?: "L" | "R";
  /**
   * Depth row. "back" stands further up the floor, a little smaller and muted toward the wall.
   * "fore" stands on the foreground plane, large and cropped by the frame at the chest (an
   * over-the-shoulder watcher). Default "front".
   */
  row?: "front" | "back" | "fore";
}

export interface Clip {
  id: string;
  actor: string;
  verb: Verb;
  /** Seconds. */
  t0: number;
  t1: number;
  /**
   * enter: { from: 'left'|'right', x }   exit: { to: 'left'|'right' }   move: { x }
   * face: { dir: 'left'|'right' }        do: { motion, speed?, amplitude? }
   * hold: { prop }                       give: { to: actorId }
   * emote: { emotion: 'surprise' }       set: { x?, y?, facing?, prop?, scale? }
   */
  params?: Record<string, unknown>;
}

export interface Scene {
  id: string;
  /** Seconds. */
  duration: number;
  /** Ground line (stage y of the actors' feet) used when an actor has no y. */
  groundY?: number;
  layers: SceneLayer[];
  camera: CameraKey[];
  actors: SceneActor[];
  clips: Clip[];
  props?: Record<string, Prop>;
  /** Kinetic caption, at most six words per line. */
  caption?: { text: string; position: "top" | "bottom" };
  look?: SceneLook;
}

/** A soft flat contact shadow on the floor, in stage space. */
export interface ShadowFrame {
  x: number;
  y: number;
  rx: number;
  ry: number;
  opacity: number;
}

export interface ActorFrame {
  id: string;
  rig: string;
  x: number;
  y: number;
  facing: 1 | -1;
  scale: number;
  pose: Pose;
  prop: string | null;
  /** Clip ids that contribute at this time (for timelines and debugging). */
  active: string[];
  /** "prop" for a prop or imported drawing used as an actor (its rig is a key in scene.props). */
  kind?: "rig" | "prop";
  /** 0..1, default 1. */
  opacity?: number;
  /** Degrees, props only. */
  rotation?: number;
  /** Not drawn on its own (a prop held in one hand is drawn by its holder). */
  hidden?: boolean;
  /** Where the held prop's origin sits, in the holder's character space. */
  propAt?: Vec2;
  /** Draw this prop actor just behind this actor id (props carried overhead by several). */
  behind?: string;
  /** Draw this prop actor just in front of all these actors (a big load carried low by a crew). */
  over?: string[];
  shadow?: ShadowFrame;
  /** Depth row (back-row actors are drawn muted toward the wall colour; fore-row actors on the foreground plane). */
  row?: "front" | "back" | "fore";
}

export interface CaptionWord {
  text: string;
  /** Stage x of the word's left edge and baseline y (before the camera). */
  x: number;
  y: number;
  opacity: number;
  /** Vertical offset while it rises into place. */
  dy: number;
  /** Captions v2: width of the word's tile in px (x is its left edge). */
  w?: number;
}

export interface SceneFrame {
  t: number;
  camera: { x: number; y: number; zoom: number };
  /** Per layer: offset and scale (zoom^depth) about the frame centre, in stage px. */
  layers: { id: string; dx: number; dy: number; opacity?: number; scale?: number; pieces?: PieceFit[] }[];
  actors: ActorFrame[];
  /** Transform of the foreground plane the fore-row actors stand on (screen space). */
  fore?: { dx: number; dy: number; scale: number };
  /** Captions v2: the chunk on screen; `on` is the spoken word (on the tile), `pop` the chunk's pop-in 0..1+. */
  caption?: { words: CaptionWord[]; size: number; position: "top" | "bottom"; on?: number; pop?: number };
  /** Accent marks (short ink strokes punctuating an action), drawn just after their actor. */
  marks?: AccentMark[];
}

/** Short strokes in world (stage) px; a zero-length stroke is a dot. */
export interface AccentMark {
  actor: string;
  strokes: [number, number, number, number][];
  width: number;
  opacity: number;
}

export const STAGE = { width: 1920, height: 1080 } as const;

/* ------------------------------------------------------------------ */
/* Templates                                                           */
/* ------------------------------------------------------------------ */

const HAIR_FOLLOW = { lag: 0.09, gain: 0.85 };
const EAR_FOLLOW = { lag: 0.07, gain: 0.6 };
const TAIL_FOLLOW = { lag: 0.1, gain: 0.9 };
const ACC_FOLLOW = { lag: 0.07, gain: 0.45 };

/**
 * Biped template, drawn FRONT-FACING (see spec.ts HOUSE). L and R are screen-left and
 * screen-right. Rotation is clockwise-positive on screen, so for a limb hanging down a
 * positive rotation swings its end toward screen-left.
 * - arm.L.upper positive raises the left arm out to the side; arm.R.upper negative does.
 * - Walks swing the legs in the picture plane; knees bend toward the direction of travel.
 * - Motions are authored facing screen-right; a scene mirrors the pose for facing left.
 * - acc.* are optional appendages that carry drawn extras with follow-through.
 */
export const biped: SkeletonTemplate = {
  id: "biped",
  bones: [
    { id: "root", parent: null },
    { id: "hips", parent: "root" },
    { id: "spine", parent: "hips" },
    { id: "chest", parent: "spine" },
    { id: "neck", parent: "chest" },
    { id: "head", parent: "neck" },
    { id: "arm.L.upper", parent: "chest" },
    { id: "arm.L.lower", parent: "arm.L.upper", limits: [-160, 160] },
    { id: "hand.L", parent: "arm.L.lower", limits: [-80, 80] },
    { id: "arm.R.upper", parent: "chest" },
    { id: "arm.R.lower", parent: "arm.R.upper", limits: [-160, 160] },
    { id: "hand.R", parent: "arm.R.lower", limits: [-80, 80] },
    { id: "leg.L.upper", parent: "hips", limits: [-80, 80] },
    { id: "leg.L.lower", parent: "leg.L.upper", limits: [-150, 150] },
    { id: "foot.L", parent: "leg.L.lower", limits: [-70, 70] },
    { id: "leg.R.upper", parent: "hips", limits: [-80, 80] },
    { id: "leg.R.lower", parent: "leg.R.upper", limits: [-150, 150] },
    { id: "foot.R", parent: "leg.R.lower", limits: [-70, 70] },
    { id: "tail.1", parent: "hips", appendage: true, optional: true, follow: TAIL_FOLLOW },
    { id: "tail.2", parent: "tail.1", appendage: true, optional: true, follow: TAIL_FOLLOW },
    { id: "ear.L", parent: "head", appendage: true, optional: true, follow: EAR_FOLLOW },
    { id: "ear.R", parent: "head", appendage: true, optional: true, follow: EAR_FOLLOW },
    { id: "hair.1", parent: "head", appendage: true, optional: true, follow: HAIR_FOLLOW },
    { id: "hair.2", parent: "hair.1", appendage: true, optional: true, follow: HAIR_FOLLOW },
    { id: "acc.head", parent: "head", appendage: true, optional: true, follow: ACC_FOLLOW },
    { id: "acc.neck", parent: "neck", appendage: true, optional: true, follow: ACC_FOLLOW },
    { id: "acc.chest", parent: "chest", appendage: true, optional: true, follow: ACC_FOLLOW },
    { id: "acc.hips", parent: "hips", appendage: true, optional: true, follow: ACC_FOLLOW },
  ],
};

/** Props and imported drawings: one bone, animated through the root transform. */
export const propTemplate: SkeletonTemplate = { id: "prop", bones: [{ id: "root", parent: null }] };

export const TEMPLATES: Record<string, SkeletonTemplate> = { biped, prop: propTemplate };

export function getTemplate(id: string): SkeletonTemplate {
  const t = TEMPLATES[id];
  if (!t) throw new Error(`Unknown skeleton template: ${id}`);
  return t;
}
