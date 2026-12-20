/**
 * A fixture-driven backend with realistic delays, for demos and tests without a server.
 * Receipts are honest about it: provider "replay". Work the recording also did carries the model,
 * tokens and cost the recording measured for it; anything else is "replay/fixture" with no tokens.
 */
import type {
  AnimateRequest,
  Backend,
  CastColor,
  CastItem,
  Change,
  CharacterSpec,
  Department,
  NoteRequest,
  PlaceSpec,
  PropSpec,
  Receipt,
  SceneDoc,
  SetSpec,
} from "../contract";
import { DEMO_SCRIPT } from "../contract";
import { SAMPLE_PLACES } from "@/engine/sets";
import type { Clip, SceneActor } from "@/engine/types";
import { DEMO_CAST, DEMO_IMPORTS, DEMO_RECEIPTS, DEMO_SCENES, DEMO_TITLE, proposedCastItem, proposedScene, recordedChanges } from "../fixtures";
import { BackendError } from "./http";

export interface FakeOptions {
  /** Multiplies every delay. 0 means no waiting. Default 1. */
  speed?: number;
  /** Ids whose first draw fails with a retryable error. */
  failOnce?: string[];
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function abortError(): DOMException {
  return new DOMException("The operation was aborted.", "AbortError");
}

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

const TOPS = ["#7C8A5E", "#6F8FAF", "#86AE8B", "#DDB64A", "#B07A6A", "#8A7BA8", "#5E8C8A", "#C48B5A"];
const HAIRS = ["#3B2A22", "#D6C49C", "#4B3A2E", "#2E2320", "#7A4B32", "#9A9282"];
const SKINS = ["#E5B595", "#D9A788", "#C99A78", "#B98563", "#8D5E45", "#F0C9A8"];
const HAIR_STYLES: CharacterSpec["hair"]["style"][] = ["short", "side-part", "curly", "bob", "long", "bun", "ponytail", "afro"];

const BASE_CHARACTERS = DEMO_CAST.filter((c) => c.kind === "character");

/** A plausible drawing for a character the fixtures do not know: a variant of a fixture spec. */
function inventCharacter(id: string): CharacterSpec {
  const h = hash(id);
  const base = BASE_CHARACTERS[h % BASE_CHARACTERS.length].spec!;
  const spec = structuredClone(base);
  spec.top.color = TOPS[(h >>> 3) % TOPS.length];
  delete spec.top.trim;
  spec.hair = { style: HAIR_STYLES[(h >>> 7) % HAIR_STYLES.length], color: HAIRS[(h >>> 11) % HAIRS.length] };
  spec.skin = SKINS[(h >>> 15) % SKINS.length];
  spec.extras = [];
  return spec;
}

function inventProp(id: string): PropSpec {
  const fill = TOPS[hash(id) % TOPS.length];
  return {
    width: 80,
    height: 80,
    grip: { x: 40, y: 50 },
    svg: `<rect x="6" y="6" width="68" height="68" rx="14" fill="${fill}" stroke="#4A4E5A" stroke-width="2"/>`,
  };
}

/** A house place, coloured by id, for places the recording does not know. */
function inventPlace(id: string): PlaceSpec {
  const base = structuredClone(SAMPLE_PLACES.studio ?? Object.values(SAMPLE_PLACES)[0]);
  if (base.wall) base.wall = { ...base.wall, color: TOPS[hash(id) % TOPS.length] };
  return base;
}

const SETS: SetSpec[] = DEMO_SCENES.map((s) => s.set);

/** A simple ready scene: the characters it mentions walk in and wait. */
function inventScene(req: AnimateRequest): SceneDoc {
  const scene = req.scene;
  const ids = [...new Set(scene.mentions.map((m) => m.castId))].filter((id) => req.cast.some((c) => c.id === id && c.kind === "character"));
  const duration = scene.duration > 0 ? scene.duration : 6;
  const actors: SceneActor[] = [];
  const clips: Clip[] = [];
  ids.forEach((id, i) => {
    const fromLeft = i % 2 === 0;
    const x = 960 + (fromLeft ? -1 : 1) * (160 + Math.floor(i / 2) * 220);
    actors.push({ id, rig: id });
    const t0 = 0.3 * i;
    clips.push({ id: `${scene.id}-c${clips.length + 1}`, actor: id, verb: "enter", t0, t1: t0 + Math.min(3, duration * 0.5), params: { from: fromLeft ? "left" : "right", x } });
    clips.push({ id: `${scene.id}-c${clips.length + 1}`, actor: id, verb: "do", t0: t0 + Math.min(3, duration * 0.5) + 0.2, t1: duration - 0.2, params: { motion: "idle" } });
  });
  return {
    ...structuredClone(scene),
    status: "ready",
    set: scene.set ?? SETS[hash(scene.id) % SETS.length],
    ...(scene.place || !req.cast.some((c) => c.kind === "place") ? {} : { place: req.cast.find((c) => c.kind === "place")!.id }),
    duration,
    actors,
    clips,
    camera: [
      { t: 0, x: 960, y: 540, zoom: 1, ease: "inOutSine" },
      { t: duration, x: 960, y: 590, zoom: 1.08 },
    ],
  };
}

/** Breakdown of an arbitrary script: demo lines map to the fixture scenes, other lines get a plain scene. */
function breakdownScenes(script: string, cast: CastItem[]): SceneDoc[] {
  const lines = script
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.map((line, i) => {
    const known = DEMO_SCENES.find((s) => s.line === line);
    if (known) return proposedScene(known);
    const id = `scene-${i + 1}`;
    const lower = line.toLowerCase();
    const mentions = cast.flatMap((c) => {
      const start = lower.indexOf(c.name.toLowerCase());
      return start >= 0 ? [{ castId: c.id, start, end: start + c.name.length }] : [];
    });
    const place = cast.find((c) => c.kind === "place")?.id;
    return { id, line, mentions, status: "empty", set: structuredClone(SETS[i % SETS.length]), ...(place ? { place } : {}), duration: 6, actors: [], clips: [], camera: [] };
  });
}


const COLORS: CastColor[] = ["peach", "sage", "sky", "rose", "butter", "sand"];
const OBJECT_WORDS = /\b(lamp|cup|mug|table|chair|box|book|phone|laptop|bag|cake|bread|key|clock|plant|letter|map|ball|hat|sign|door|window|car|bike|bottle|tray|basket)\b/;

/** What a project note asks to add: "Add a dog that follows her" becomes a dog. */
function parseAddition(text: string, cast: CastItem[]): CastItem {
  const m = /\badd\s+(?:an?\s+|the\s+|some\s+)?([^.,;!?]*)/i.exec(text);
  const phrase = (m?.[1] ?? "").split(/\s+(?:that|which|who|where|when|to|for|in|on|at|with|and)\s+/i)[0].trim();
  const words = phrase.toLowerCase().match(/[a-z]+/g)?.slice(0, 3) ?? [];
  const base = words.length ? words.join(" ") : "newcomer";
  const name = base.replace(/^./, (c) => c.toUpperCase());
  const stem = words.join("-") || "newcomer";
  let id = stem;
  for (let n = 2; cast.some((c) => c.id === id); n++) id = `${stem}-${n}`;
  const used = new Set(cast.map((c) => c.color));
  const color = COLORS.find((c) => !used.has(c)) ?? COLORS[hash(id) % COLORS.length];
  const isObject = OBJECT_WORDS.test(base);
  const lower = base.toLowerCase();
  return {
    id,
    kind: isObject ? "prop" : "character",
    name,
    features: words.length > 1 ? [lower] : [],
    description: isObject ? `A ${lower} that the story can pick up.` : `A ${lower} who joins the story.`,
    color,
    status: "proposed",
  };
}

const tighten = (script: string) =>
  script
    .split("\n")
    .map((l) => l.replace(/\s{2,}/g, " ").trim())
    .filter(Boolean)
    .join("\n");

function answer(req: NoteRequest): string {
  const scope = req.scope;
  if (scope.kind === "project") {
    const names = req.cast.slice(0, 3).map((c) => c.name);
    return `The film has ${req.cast.length} cast ${req.cast.length === 1 ? "member" : "members"}${names.length ? `, starting with ${names.join(", ")}` : ""}. Ask me to add someone or tighten the script and I will.`;
  }
  if (scope.kind === "character") {
    const item = req.cast.find((c) => c.id === scope.castId);
    return item ? `${item.name} is ${item.description ?? "part of the story"}. Tell me what to change and I will redraw it.` : "That is part of the story. Tell me what to change and I will redraw it.";
  }
  const line = req.scene?.line;
  return line ? `This scene reads "${line}". Tell me what to change in how it plays.` : "Tell me what to change in how this scene plays.";
}

export function createFakeBackend(opts: FakeOptions = {}): Backend {
  const speed = opts.speed ?? 1;
  const failing = new Set(opts.failOnce ?? []);
  let seq = 0;

  const sleep = (ms: number, signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) return reject(abortError());
      const onAbort = () => {
        clearTimeout(timer);
        reject(abortError());
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      }, Math.max(0, ms * speed));
      signal?.addEventListener("abort", onAbort, { once: true });
    });

  const receipt = (department: Department, target: string | undefined, ms: number): Receipt => {
    const rec = DEMO_RECEIPTS.find((r) => r.department === department && r.provider !== "code" && (department === "breakdown" || (target !== undefined && r.target === target)));
    // Rigging is code on the real server too.
    const code = department === "skeleton";
    return {
      id: `r-fake-${++seq}`,
      department,
      provider: code ? "code" : "replay",
      model: code ? "house-kit" : (rec?.model ?? "replay/fixture"),
      ...(target ? { target } : {}),
      ms: Math.round(ms),
      inputTokens: rec?.inputTokens ?? 0,
      outputTokens: rec?.outputTokens ?? 0,
      ...(rec?.cost !== undefined ? { cost: rec.cost } : {}),
      attempts: 1,
      at: new Date().toISOString(),
    };
  };

  /** Emits only while not aborted. */
  const guard = <E>(on: (e: E) => void, signal?: AbortSignal) => (e: E) => {
    if (signal?.aborted) throw abortError();
    on(e);
  };

  return {
    async breakdown(req, onEvent, signal) {
      const on = guard(onEvent, signal);
      const start = now();
      await sleep(300, signal);
      on({ type: "title", title: DEMO_TITLE });
      const cast = DEMO_CAST.map(proposedCastItem);
      for (const item of cast) {
        await sleep(150, signal);
        on({ type: "cast", item });
      }
      for (const scene of breakdownScenes(req.script, cast)) {
        await sleep(100, signal);
        on({ type: "scene", scene });
      }
      await sleep(80, signal);
      on({ type: "receipt", receipt: receipt("breakdown", undefined, now() - start) });
      on({ type: "done" });
    },

    async draw(req, onEvent, signal) {
      const on = guard(onEvent, signal);
      const item = req.item;
      const start = now();
      await sleep(2000 + (hash(item.id) % 3000), signal);
      if (failing.has(item.id)) {
        failing.delete(item.id);
        const message = "The drawing did not pass the check";
        on({ type: "error", message, retryable: true });
        throw new BackendError(message, true);
      }
      const known = [...DEMO_CAST, ...DEMO_IMPORTS].find((c) => c.id === item.id && c.kind === item.kind);
      if (item.kind === "character") {
        const spec = known?.kind === "character" && known.spec ? structuredClone(known.spec) : inventCharacter(item.id);
        on({ type: "spec", id: item.id, kind: "character", spec });
        on({ type: "receipt", receipt: receipt("drawing", item.id, now() - start) });
        const s2 = now();
        await sleep(40, signal);
        on({ type: "receipt", receipt: receipt("skeleton", item.id, now() - s2) });
      } else if (item.kind === "place") {
        const spec = known?.kind === "place" && known.spec ? structuredClone(known.spec) : inventPlace(item.id);
        on({ type: "spec", id: item.id, kind: "place", spec });
        on({ type: "receipt", receipt: receipt("drawing", item.id, now() - start) });
      } else {
        const own = known && (known.kind === "prop" || known.kind === "import") ? known.spec : item.kind === "prop" || item.kind === "import" ? item.spec : undefined;
        const spec = own ? structuredClone(own) : inventProp(item.id);
        on({ type: "spec", id: item.id, kind: "prop", spec });
        on({ type: "receipt", receipt: receipt("drawing", item.id, now() - start) });
      }
      on({ type: "done" });
    },

    async animate(req, onEvent, signal) {
      const on = guard(onEvent, signal);
      const start = now();
      await sleep(2500 + (hash(req.scene.id) % 2500), signal);
      const known = DEMO_SCENES.find((s) => s.id === req.scene.id && s.line === req.scene.line);
      const scene = known ? structuredClone(known) : inventScene(req);
      on({ type: "scene", scene });
      on({ type: "receipt", receipt: receipt("animation", req.scene.id, now() - start) });
      on({ type: "done" });
    },

    async note(req, onEvent, signal) {
      const on = guard(onEvent, signal);
      const start = now();
      await sleep(1200, signal);
      const text = req.text.trim();
      const scope = req.scope;
      const target = scope.kind === "character" ? scope.castId : scope.kind === "scene" ? scope.sceneId : undefined;
      const mk = (summary: string, ops: Change["ops"]): Change => ({ id: `change-${++seq}`, summary, ops });
      const project = { kind: "project" as const, id: "project" };
      const lower = text.toLowerCase();
      let changes: Change[] = [];
      let reply: string;
      let refusal: string | undefined;

      if (text.endsWith("?")) {
        reply = answer(req);
      } else if (scope.kind === "project") {
        if (/\badd\b/.test(lower)) {
          const item = parseAddition(text, req.cast);
          changes = [mk(`Adds ${/^[aeiou]/i.test(item.name) ? "an" : "a"} ${item.name.toLowerCase()}`, [{ target: project, op: "add", path: "/cast/-", value: item }])];
          reply = `I added the ${item.name.toLowerCase()}. It needs drawing.`;
        } else if (/\b(write|tighten|script)\b/.test(lower)) {
          const current = req.script ?? "";
          const next = current.trim() ? tighten(current) : DEMO_SCRIPT;
          if (next === current) {
            reply = "The script is already as tight as I can make it without changing the story.";
            refusal = "There was nothing to tighten";
          } else {
            changes = [mk(current.trim() ? "Tightens the script" : "Writes a script", [{ target: project, op: "replace", path: "/script", value: next }])];
            reply = current.trim() ? "I tightened the script: one line each, no stray spaces." : "I wrote a short script to start from.";
          }
        } else if (/\bline\b/.test(lower) && req.scenes?.length) {
          const scene = req.scenes[0];
          const line = tighten(scene.line);
          if (line && line !== scene.line) {
            changes = [mk("Tidies the first scene's line", [{ target: project, op: "replace", path: `/scenes/${scene.id}/line`, value: line }])];
            reply = "I tidied the first scene's line.";
          } else {
            reply = "That line already reads cleanly.";
            refusal = "There was nothing to change in that line";
          }
        } else {
          reply = "I can add someone or something to the cast, or write and tighten the script. I could not do that one.";
          refusal = "The replay studio could not make that change";
        }
      } else {
        changes = recordedChanges(text, scope).map((c) => ({ ...c, id: `change-${++seq}-${c.id}` }));
        if (changes.length) {
          reply = `Done. ${changes.map((c) => c.summary.replace(/\.$/, "")).join(". ")}.`;
        } else {
          reply = "I could not make that change here.";
          refusal = "The replay studio only knows the demo notes, so it could not make that change";
        }
      }

      for (const change of changes) on({ type: "change", change });
      on({ type: "reply", text: reply });
      if (refusal) on({ type: "refused", message: refusal });
      on({ type: "receipt", receipt: receipt("notes", target, now() - start) });
      on({ type: "done" });
    },
  };
}
