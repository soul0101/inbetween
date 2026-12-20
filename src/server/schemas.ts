/**
 * zod schemas derived from the frozen contracts (src/studio/contract.ts, src/engine/spec.ts,
 * src/engine/types.ts). Each is typed against the contract so a drift fails the type check.
 */
import { z } from "zod";
import type { CameraKey, Clip, SceneActor } from "@/engine/types";
import type { CharacterSpec, DrawnPart, PlaceSpec, PropSpec, SetPiece, SetSpec } from "@/engine/spec";
import type { Caption, CastItem, Change, Mention, PatchOp, SceneDoc, Scope } from "@/studio/contract";

export const hex = z.string().regex(/^#[0-9A-F]{6}$/, "must be a colour like #A1B2C3");
export const kebab = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "must be kebab-case");
const unit = (lo: number, hi: number) => z.number().min(lo).max(hi);

export const HAIR_STYLES = ["short", "side-part", "curly", "afro", "bob", "long", "bun", "ponytail", "cap", "beanie", "bald"] as const;
export const TOP_STYLES = ["tee", "shirt", "sweater", "hoodie", "jacket", "coat", "dress", "apron"] as const;
export const BOTTOM_STYLES = ["trousers", "shorts", "skirt"] as const;
export const ATTACH_POINTS = ["head", "neck", "chest", "hips", "handL", "handR"] as const;
export const SET_SHAPES = ["arch", "disc", "panel", "window", "none"] as const;
export const VERBS = ["enter", "exit", "move", "face", "do", "hold", "give", "emote", "set", "wait"] as const;
export const CAST_COLORS = ["peach", "sage", "sky", "rose", "butter", "sand"] as const;

export const drawnPartSchema: z.ZodType<DrawnPart> = z.object({
  id: kebab,
  label: z.string().min(1).max(40),
  attach: z.enum(ATTACH_POINTS),
  layer: z.enum(["front", "back"]),
  svg: z.string().min(1),
});

export const characterSpecSchema: z.ZodType<CharacterSpec> = z.object({
  build: z.object({ height: unit(0.85, 1.2), width: unit(0.85, 1.2), head: unit(0.85, 1.2), limb: unit(0.85, 1.2) }),
  skin: hex,
  hair: z.object({ style: z.enum(HAIR_STYLES), color: hex }),
  face: z.object({
    brows: z.boolean(),
    glasses: z.enum(["none", "round", "square"]),
    beard: z.enum(["none", "stubble", "full"]),
    moustache: z.boolean().optional(),
  }),
  eye: hex.optional(),
  top: z.object({ style: z.enum(TOP_STYLES), color: hex, sleeve: z.enum(["long", "short"]), trim: hex.optional() }),
  bottom: z.object({ style: z.enum(BOTTOM_STYLES), color: hex }),
  shoes: hex,
  extras: z.array(drawnPartSchema).max(4),
});

export const propSpecSchema: z.ZodType<PropSpec> = z.object({
  svg: z.string().min(1),
  width: unit(1, 240),
  height: unit(1, 240),
  grip: z.object({ x: z.number(), y: z.number() }).optional(),
  scale: unit(0.1, 3).optional(),
});

export const TIMES_OF_DAY = ["morning", "day", "golden", "dusk", "night"] as const;
export const PIECE_KINDS = [
  "window", "door", "frame", "clock", "shelf", "whiteboard", "screen", "poster", "pendant", "sconce",
  "bookcase", "desk", "table", "chair", "sofa", "counter", "plant", "floor-lamp", "easel", "rug", "boxes", "server",
  "tree", "bush", "building", "shopfront", "bench", "streetlamp", "fence", "sign", "drawn",
] as const;

export const setPieceSchema: z.ZodType<SetPiece> = z.object({
  id: kebab,
  kind: z.enum(PIECE_KINDS),
  label: z.string().min(1).max(40),
  plane: z.enum(["wall", "floor", "mid", "front"]),
  x: unit(0, 1920),
  y: unit(120, 600).optional(),
  scale: unit(0.6, 1.6).optional(),
  color: hex.optional(),
  accent: hex.optional(),
  svg: z.string().optional(),
  width: unit(1, 400).optional(),
  height: unit(1, 400).optional(),
});

export const placeSpecSchema: z.ZodType<PlaceSpec> = z.object({
  kind: z.enum(["interior", "exterior"]),
  time: z.enum(TIMES_OF_DAY),
  wall: z.object({ color: hex, pattern: z.enum(["plain", "stripes", "panels", "brick", "tiles"]), accent: hex, wainscot: hex.optional() }).optional(),
  ground: z.object({ color: hex, pattern: z.enum(["boards", "plain", "tiles", "carpet", "pavement", "grass", "sand"]) }),
  view: z.enum(["city", "hills", "sea", "trees", "sky"]),
  pieces: z.array(setPieceSchema).min(4).max(9),
});

export const setSpecSchema: z.ZodType<SetSpec> = z.object({
  wall: hex,
  floor: hex,
  shape: z.enum(SET_SHAPES),
  shapeColor: hex,
  shapeX: unit(0, 1920),
});

export const sceneActorSchema: z.ZodType<SceneActor> = z.object({
  id: z.string().min(1),
  rig: z.string().min(1),
  x: z.number().optional(),
  y: z.number().optional(),
  facing: z.union([z.literal(1), z.literal(-1)]).optional(),
  scale: z.number().optional(),
  prop: z.string().nullable().optional(),
  hand: z.enum(["L", "R"]).optional(),
  row: z.enum(["front", "back", "fore"]).optional(),
});

export const clipSchema: z.ZodType<Clip> = z.object({
  id: z.string().min(1),
  actor: z.string().min(1),
  verb: z.enum(VERBS),
  t0: z.number().min(0),
  t1: z.number().min(0),
  params: z.record(z.string(), z.unknown()).optional(),
});

const EASES = [
  "linear", "inQuad", "outQuad", "inOutQuad", "inCubic", "outCubic", "inOutCubic", "inQuint", "outQuint",
  "inOutQuint", "inOutSine", "inBack", "outBack", "inOutBack", "settle", "step", "hold",
] as const;

export const cameraKeySchema: z.ZodType<CameraKey> = z.object({
  t: z.number().min(0),
  x: z.number(),
  y: z.number(),
  zoom: z.number().positive(),
  ease: z.enum(EASES).optional(),
});

export const mentionSchema: z.ZodType<Mention> = z.object({ castId: z.string(), start: z.number().int().min(0), end: z.number().int().min(0) });
export const captionSchema: z.ZodType<Caption> = z.object({ text: z.string().max(140), position: z.enum(["top", "bottom"]) });

export const sceneDocSchema: z.ZodType<SceneDoc> = z.object({
  id: z.string().min(1),
  line: z.string(),
  description: z.string().max(400).optional(),
  mentions: z.array(mentionSchema),
  status: z.enum(["empty", "animating", "ready", "failed"]),
  error: z.string().optional(),
  set: setSpecSchema,
  duration: z.number().positive(),
  caption: captionSchema.optional(),
  actors: z.array(sceneActorSchema),
  clips: z.array(clipSchema),
  camera: z.array(cameraKeySchema),
  place: z.string().optional(),
  time: z.enum(TIMES_OF_DAY).optional(),
});

const castBase = {
  id: kebab,
  name: z.string().min(1),
  features: z.array(z.string()),
  description: z.string().max(400).optional(),
  color: z.enum(CAST_COLORS).nullable(),
  status: z.enum(["proposed", "drawing", "ready", "failed"]),
  error: z.string().optional(),
};

export const castItemSchema: z.ZodType<CastItem> = z.discriminatedUnion("kind", [
  z.object({ ...castBase, kind: z.literal("character"), count: z.number().int().min(1).optional(), spec: characterSpecSchema.optional() }),
  z.object({ ...castBase, kind: z.literal("prop"), spec: propSpecSchema.optional() }),
  z.object({ ...castBase, kind: z.literal("place"), spec: placeSpecSchema.optional() }),
  z.object({
    ...castBase,
    kind: z.literal("import"),
    format: z.enum(["svg", "lottie"]),
    fileName: z.string(),
    spec: propSpecSchema.optional(),
    lottie: z.unknown().optional(),
    dropped: z.array(z.string()),
  }),
]);

export const focusSchema = z.object({ plane: z.string().min(1).max(40), piece: z.string().min(1).max(80).optional(), label: z.string().max(120) });

export const scopeSchema: z.ZodType<Scope> = z.union([
  z.object({ kind: z.literal("project") }),
  z.object({ kind: z.literal("character"), castId: z.string().min(1), focus: focusSchema.optional() }),
  z.object({ kind: z.literal("scene"), sceneId: z.string().min(1), castId: z.string().optional(), clipId: z.string().optional(), focus: focusSchema.optional() }),
]);

export const patchOpSchema: z.ZodType<PatchOp> = z.object({
  target: z.object({ kind: z.enum(["cast", "scene", "project"]), id: z.string().min(1) }),
  op: z.enum(["add", "remove", "replace"]),
  path: z.string().regex(/^\//, "must be a JSON pointer starting with /"),
  value: z.unknown().optional(),
});

export const changeSchema: z.ZodType<Change> = z.object({
  id: z.string().min(1),
  summary: z.string().min(1),
  ops: z.array(patchOpSchema).min(1),
  inverse: z.array(patchOpSchema).optional(),
});

/* ----------------------------- Requests ---------------------------- */

const MAX_SCRIPT = 4000;
const castRef = z.object({ id: z.string(), name: z.string(), kind: z.enum(["character", "prop", "import", "place"]), features: z.array(z.string()) });

export const breakdownRequestSchema = z.object({ script: z.string().trim().min(1, "The script is empty.").max(MAX_SCRIPT, "The script is too long.") });
export const drawRequestSchema = z.object({ item: castItemSchema, script: z.string().max(MAX_SCRIPT), others: z.array(castRef).max(24) });
export const animateRequestSchema = z.object({
  scene: sceneDocSchema,
  cast: z.array(castItemSchema).max(24),
  script: z.string().max(MAX_SCRIPT),
  index: z.number().int().min(0),
  total: z.number().int().min(1),
});
export const noteRequestSchema = z.object({
  scope: scopeSchema,
  text: z.string().trim().min(1, "The note is empty.").max(500, "The note is too long."),
  cast: z.array(castItemSchema).max(24),
  scene: sceneDocSchema.optional(),
  script: z.string().max(MAX_SCRIPT).optional(),
  /** Each scene's id, line, place, time and description; `mentions` too when the client sends them (better than names alone). */
  scenes: z
    .array(
      z.object({
        id: z.string().min(1),
        line: z.string().max(400),
        place: z.string().optional(),
        time: z.enum(TIMES_OF_DAY).optional(),
        description: z.string().max(400).optional(),
        mentions: z.array(mentionSchema).optional(),
      }),
    )
    .max(24)
    .optional(),
  history: z.array(z.object({ role: z.enum(["user", "agent"]), text: z.string().max(1000) })).max(12).optional(),
});

/** zod issues as short lines a model can act on. */
export function issueLines(error: z.ZodError, prefix = ""): string[] {
  return error.issues.slice(0, 12).map((i) => `${prefix}${i.path.length ? i.path.join(".") : "(root)"}: ${i.message}`);
}
