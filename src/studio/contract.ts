/**
 * The studio's data model and the wire format between the browser and the server.
 *
 * FROZEN CONTRACT shared by the UI, the server and the engine glue.
 * Additive optional fields only; anything else needs the orchestrator.
 */
import type { CameraKey, Clip, SceneActor } from "@/engine/types";
import type { CharacterSpec, PlaceSpec, PropSpec, SetSpec, TimeOfDay } from "@/engine/spec";

export type { CharacterSpec, PlaceSpec, PropSpec, SetSpec, TimeOfDay };

/* ------------------------------ Cast ------------------------------ */

/** Identity colour in the interface. Imports have none. */
export type CastColor = "peach" | "sage" | "sky" | "rose" | "butter" | "sand";
export type CastStatus = "proposed" | "drawing" | "ready" | "failed";

interface CastBase {
  /** kebab-case, unique in the project. Scene actors refer to it as `rig`. */
  id: string;
  name: string;
  /** Short editable features, e.g. "olive jacket". */
  features: string[];
  /** One or two plain sentences on who or what this is and its part in the story. Written by Breakdown, editable, read by Drawing. */
  description?: string;
  color: CastColor | null;
  status: CastStatus;
  error?: string;
}

export interface CharacterItem extends CastBase {
  kind: "character";
  /** A group drawn once and used several times, e.g. three quick hands. Default 1. */
  count?: number;
  spec?: CharacterSpec;
}

export interface PropItem extends CastBase {
  kind: "prop";
  spec?: PropSpec;
}

export interface ImportItem extends CastBase {
  kind: "import";
  format: "svg" | "lottie";
  fileName: string;
  /** Sanitised drawing for SVG imports. */
  spec?: PropSpec;
  /** Parsed animation JSON for Lottie imports. */
  lottie?: unknown;
  /** Plain-language list of what could not be kept. Empty when nothing was dropped. */
  dropped: string[];
}

/** A place scenes are set in (film look v5). Designed once by the Drawing department, reused by every scene set there. */
export interface PlaceItem extends CastBase {
  kind: "place";
  spec?: PlaceSpec;
}

export type CastItem = CharacterItem | PropItem | ImportItem | PlaceItem;

/* ----------------------------- Scenes ----------------------------- */

/** Where a cast member is named in a scene's line (character offsets, end exclusive). */
export interface Mention {
  castId: string;
  start: number;
  end: number;
}

export interface Caption {
  text: string;
  position: "top" | "bottom";
}

export interface SceneDoc {
  id: string;
  /** The script sentence this scene plays. */
  line: string;
  /** One plain sentence on what happens on screen, written by Animation after staging, e.g. "Rosa pats the oven; it rattles and slumps; she steps back, worried." */
  description?: string;
  mentions: Mention[];
  status: "empty" | "animating" | "ready" | "failed";
  error?: string;
  set: SetSpec;
  /** Cast id of the place this scene is set in. When set, the place is drawn instead of `set`. */
  place?: string;
  /** Light for this scene; overrides the place's own time of day. */
  time?: TimeOfDay;
  /** Seconds. */
  duration: number;
  caption?: Caption;
  /** `actor.rig` is a cast id (character, prop or import). */
  actors: SceneActor[];
  clips: Clip[];
  camera: CameraKey[];
}

/* ---------------------- Notes and changes ------------------------- */

/**
 * A plane of the scene, or one piece on it, picked in the layers list (film look v5). `plane` is
 * an id from the engine's scenePlanes (sky, far, mid, wall, floor, cast, front, light, captions);
 * `piece` a piece id on it (an actor id on "cast"); `label` how the person sees it, e.g. "Wall · Window".
 */
export interface Focus {
  plane: string;
  piece?: string;
  label: string;
}

export type Scope =
  /** The script and its breakdown as a whole: cast list, places, scene lines. */
  | { kind: "project" }
  /** One cast item of any kind (character, prop, place, import). */
  | { kind: "character"; castId: string; focus?: Focus }
  | { kind: "scene"; sceneId: string; castId?: string; clipId?: string; focus?: Focus };

/** One JSON Patch operation (RFC 6902) applied inside one cast item or one scene. */
export interface PatchOp {
  /**
   * `project` (id "project") patches the project itself: "/cast/-" adds a cast item, "/cast/<castId>" removes one,
   * "/scenes/-" adds a scene, "/scenes/<sceneId>" removes one, "/scenes/<sceneId>/line" and "/scenes/<sceneId>/place"
   * replace, "/script" replaces the script text. Paths use ids, not indexes. An added scene's value may carry
   * `after` (the scene id it follows; null for first; absent for last). Removing a cast item with value
   * `{ into: castId }` merges it into that item. Apply and invert with applyProjectOps in src/server/project.ts.
   */
  target: { kind: "cast" | "scene" | "project"; id: string };
  op: "add" | "remove" | "replace";
  /** JSON pointer inside the target, e.g. "/spec/extras/-" or "/clips/3/t1". */
  path: string;
  value?: unknown;
}

export interface Change {
  id: string;
  /** One plain sentence in the present tense, e.g. "They walk in one by one". */
  summary: string;
  ops: PatchOp[];
  /** Filled by the client when applied, so the change can be undone on its own. */
  inverse?: PatchOp[];
}

export interface Note {
  id: string;
  scope: Scope;
  text: string;
  status: "sending" | "applied" | "refused" | "failed";
  changes: Change[];
  /** Ids of changes the user has undone. */
  undone: string[];
  /** Why it was refused or failed, in one line. */
  message?: string;
  /** What the agent said back, one or two sentences. Present on every finished turn, including answers that change nothing. */
  reply?: string;
  /** Which model served the turn, as the provider reported it; provider "anthropic" when Claude served it directly. */
  served?: { model: string; ms: number; cost: number; provider?: Receipt["provider"] };
  at: string;
}

/* --------------------------- Receipts ----------------------------- */

export type Department = "breakdown" | "drawing" | "skeleton" | "animation" | "notes";

/** A measured record of one piece of work. Never estimated. */
export interface Receipt {
  id: string;
  department: Department;
  /** "code" is deterministic work done without a model. */
  provider: "nexus" | "anthropic" | "openai" | "replay" | "code";
  /** The serving model exactly as the provider reported it. */
  model: string;
  /** Cast id or scene id the work was for. */
  target?: string;
  ms: number;
  inputTokens: number;
  outputTokens: number;
  /** The part of inputTokens served from the provider's prompt cache, when reported. */
  cachedInputTokens?: number;
  /** US dollars, when the provider reports it. */
  cost?: number;
  /** 1 when the first answer passed validation; requests refused by a named model and retried on auto count too. */
  attempts: number;
  /** The model asked for first when it refused the request and Nexus Auto served it instead. */
  fallbackFrom?: string;
  /** "nexus" when Nexus failed or was skipped and Claude served the call directly on the Anthropic API. */
  failoverFrom?: "nexus";
  /** Why it failed over, e.g. "Nexus answered 401" or "no Nexus key". */
  failoverReason?: string;
  at: string;
}

/* ---------------------------- Project ----------------------------- */

export interface Project {
  id: string;
  version: 1;
  title: string;
  script: string;
  cast: CastItem[];
  scenes: SceneDoc[];
  notes: Note[];
  receipts: Receipt[];
}

/* ------------------------- Wire format ---------------------------- */
/* POST /api/studio/<name> with a JSON body; the response is newline-delimited JSON events. */

export type ReceiptEvent = { type: "receipt"; receipt: Receipt };
export type ErrorEvent = { type: "error"; message: string; retryable: boolean };
export type DoneEvent = { type: "done" };

export interface BreakdownRequest {
  script: string;
}
export type BreakdownEvent =
  | { type: "title"; title: string }
  | { type: "cast"; item: CastItem }
  | { type: "scene"; scene: SceneDoc }
  | ReceiptEvent
  | ErrorEvent
  | DoneEvent;

export interface DrawRequest {
  item: CastItem;
  script: string;
  /** The rest of the cast, so the drawing can differ from them. */
  others: Pick<CastItem, "id" | "name" | "kind" | "features">[];
}
export type DrawEvent =
  | { type: "spec"; id: string; kind: "character"; spec: CharacterSpec }
  | { type: "spec"; id: string; kind: "prop"; spec: PropSpec }
  | { type: "spec"; id: string; kind: "place"; spec: PlaceSpec }
  | ReceiptEvent
  | ErrorEvent
  | DoneEvent;

export interface AnimateRequest {
  scene: SceneDoc;
  cast: CastItem[];
  script: string;
  /** Position of this scene in the film, from 0. */
  index: number;
  total: number;
}
export type AnimateEvent = { type: "scene"; scene: SceneDoc } | ReceiptEvent | ErrorEvent | DoneEvent;

export interface NoteRequest {
  scope: Scope;
  text: string;
  cast: CastItem[];
  /** Present when the scope is a scene. */
  scene?: SceneDoc;
  /** The script text. Present when the scope is the project. */
  script?: string;
  /** Every scene's id, line, place and description. Present when the scope is the project. */
  scenes?: (Pick<SceneDoc, "id" | "line" | "place" | "time" | "description"> & { mentions?: Mention[] })[];
  /** Earlier turns in this scope, oldest first, at most six. */
  history?: { role: "user" | "agent"; text: string }[];
}
export type NoteEvent =
  | { type: "change"; change: Change }
  /** What the agent says back; sent once per turn, also when nothing changes (a question answered). */
  | { type: "reply"; text: string }
  | { type: "refused"; message: string }
  | ReceiptEvent
  | ErrorEvent
  | DoneEvent;

/** GET /api/studio/health */
export interface Health {
  /** The route model calls take first. */
  provider: "nexus" | "anthropic" | "replay";
  /** True when at least one route can serve. */
  ready: boolean;
  /** The route behind the primary, when armed. */
  fallback?: "anthropic";
  /** Per live route: key configured, and whether a free authenticated probe (list models) answered. */
  routes?: Record<"nexus" | "anthropic", { configured: boolean; ok: boolean; status?: number }>;
  /** Set while Nexus is skipped after an auth, payment or outage failure. */
  nexusPausedUntil?: string;
  /** False when STUDIO_LIVE=off: only the samples run. */
  live: boolean;
}

/** What the client store talks to. Implemented over HTTP, and by a fixture-driven fake. */
export interface Backend {
  breakdown(req: BreakdownRequest, on: (e: BreakdownEvent) => void, signal?: AbortSignal): Promise<void>;
  draw(req: DrawRequest, on: (e: DrawEvent) => void, signal?: AbortSignal): Promise<void>;
  animate(req: AnimateRequest, on: (e: AnimateEvent) => void, signal?: AbortSignal): Promise<void>;
  note(req: NoteRequest, on: (e: NoteEvent) => void, signal?: AbortSignal): Promise<void>;
}

/** The story the demo walks. */
export const DEMO_SCRIPT = [
  "A founder has a story to tell and no one to animate it.",
  "She hands it to the studio.",
  "The master draws each character once.",
  "A crowd of quick hands makes them move.",
  "Nexus decides who does what, so the film is ready before her coffee is cold.",
].join("\n");
