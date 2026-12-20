/**
 * The demo film, derived at build time from the project recorded live from Nexus
 * (`fixtures/demo/project.json`), and a project for each stage of the demo.
 *
 * Nothing here hard-codes the recording: ids, names and notes are read from it, so a re-recording
 * with a different cast or notes still works. A tiny hand-written film stands in only when the
 * recording is unreadable.
 */
import recorded from "../../../fixtures/demo/project.json";
import recordedShip from "../../../fixtures/ship/project.json";
import recordedBakery from "../../../fixtures/bakery/project.json";
import recordedOven from "../../../fixtures/oven/project.json";
import recordedBorrow from "../../../fixtures/borrow/project.json";
import { DEMO_SCRIPT, type CastItem, type Change, type Note, type Project, type Receipt, type SceneDoc } from "../contract";
import { undoChange } from "../patch";
import { FOUNDER_SPEC, STORY_SPEC } from "./fallback-specs";
import { DEMO_IMPORTS } from "./imports";
import { SAMPLE_PLACES } from "@/engine/sets";

export { DEMO_IMPORTS };

function isProject(v: unknown): v is Project {
  const p = v as Project | null;
  return (
    !!p &&
    typeof p.script === "string" &&
    Array.isArray(p.cast) &&
    p.cast.length > 0 &&
    Array.isArray(p.scenes) &&
    p.scenes.length > 0 &&
    Array.isArray(p.notes) &&
    Array.isArray(p.receipts)
  );
}

const FALLBACK: Project = {
  id: "demo",
  version: 1,
  title: "The studio",
  script: DEMO_SCRIPT,
  cast: [
    { id: "founder", kind: "character", name: "Founder", features: ["olive jacket", "curly hair"], color: "peach", status: "ready", spec: FOUNDER_SPEC },
    { id: "story", kind: "prop", name: "Story", features: ["a few typed pages"], color: "sand", status: "ready", spec: STORY_SPEC },
  ],
  scenes: DEMO_SCRIPT.split("\n").map(
    (line, i): SceneDoc => ({
      id: `scene-${i + 1}`,
      line,
      mentions: i === 0 ? [{ castId: "founder", start: 0, end: 9 }] : [],
      status: "ready",
      set: { wall: "#EFE9DC", floor: "#E3DAC8", shape: i % 2 ? "disc" : "arch", shapeColor: "#E6DDCB", shapeX: 1320 },
      duration: 5,
      actors: [{ id: "founder", rig: "founder" }],
      clips: [
        { id: `c${i}-1`, actor: "founder", verb: "enter", t0: 0, t1: 2.4, params: { from: "left", x: 820 } },
        { id: `c${i}-2`, actor: "founder", verb: "do", t0: 2.6, t1: 4.8, params: { motion: "talk" } },
      ],
      camera: [],
    }),
  ),
  notes: [],
  receipts: [],
};

/**
 * Until recordings contain places, give a place-less recording the house studio and set every
 * scene in it, so every screen can be reviewed with the layered film look.
 */
function withPlace(p: Project): Project {
  if (p.cast.some((c) => c.kind === "place")) return p;
  const spec = SAMPLE_PLACES.studio;
  if (!spec) return p;
  const place: CastItem = {
    id: "studio",
    kind: "place",
    name: "The Studio",
    features: ["tall windows", "city view", "wooden floor"],
    color: "sand",
    status: "ready",
    spec: structuredClone(spec),
  };
  return { ...p, cast: [...p.cast, place], scenes: p.scenes.map((s) => (s.place ? s : { ...s, place: place.id })) };
}

/** The recording as it ends: every note applied. */
export const RECORDED: Project = withPlace(isProject(recorded) ? (structuredClone(recorded) as unknown as Project) : FALLBACK);

/** The recording before its notes: each applied change undone, newest first. */
function beforeNotes(p: Project): Project {
  let out = p;
  for (const note of [...p.notes].reverse()) {
    for (const ch of [...note.changes].reverse()) {
      if (note.undone.includes(ch.id) || !ch.inverse) continue;
      try {
        out = undoChange(out, ch);
      } catch {
        /* a change that no longer inverts stays applied */
      }
    }
  }
  return { ...out, notes: [] };
}

const BASE = beforeNotes(RECORDED);

export const DEMO_TITLE = RECORDED.title || "The studio";
export const DEMO_CAST: CastItem[] = BASE.cast;
export const DEMO_SCENES: SceneDoc[] = BASE.scenes;
export const DEMO_NOTES: Note[] = RECORDED.notes;
export const DEMO_RECEIPTS: Receipt[] = RECORDED.receipts;

/** The demo's stages, and "ship": the second recorded film, as it ends. */
export type DemoStage = "empty" | "script" | "proposed" | "drawing" | "drawn" | "ready" | "noted" | "ship" | "bakery" | "oven" | "borrow" | "rosa";

/** The second recording (fixtures/ship), when readable. */
const SHIP: Project | null = isProject(recordedShip) ? (recordedShip as unknown as Project) : null;

/** The third recording (fixtures/bakery), when readable. */
const BAKERY: Project | null = isProject(recordedBakery) ? (recordedBakery as unknown as Project) : null;

/** A cast item as the breakdown proposes it: no drawing yet. */
export function proposedCastItem(item: CastItem): CastItem {
  const copy = structuredClone(item);
  delete copy.spec;
  delete copy.error;
  copy.status = "proposed";
  return copy;
}

/** A scene as the breakdown proposes it: line, mentions, set and length, nothing animated. */
export function proposedScene(scene: SceneDoc): SceneDoc {
  const copy = structuredClone(scene);
  delete copy.error;
  return { ...copy, status: "empty", actors: [], clips: [], camera: [] };
}

/** The recorded note whose text best matches, for the fake backend. Its changes get fresh ids. */
export function recordedChanges(text: string, scope: Note["scope"]): Change[] {
  const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]+/g) ?? []);
  if (scope.kind === "project") return [];
  const asked = words(text);
  let best: Note | undefined;
  let score = 0;
  for (const n of DEMO_NOTES) {
    const sameTarget =
      n.scope.kind === scope.kind &&
      (n.scope.kind === "character"
        ? n.scope.castId === (scope as { castId: string }).castId
        : n.scope.kind === "scene"
          ? n.scope.sceneId === (scope as { sceneId: string }).sceneId
          : false);
    if (!sameTarget) continue;
    const mine = words(n.text);
    const hit = [...asked].filter((w) => w.length > 2 && mine.has(w)).length / Math.max(1, mine.size);
    if (hit > score) {
      score = hit;
      best = n;
    }
  }
  if (!best || score < 0.4) return [];
  return best.changes.map((c) => {
    const copy = structuredClone(c);
    delete copy.inverse;
    return copy;
  });
}

const by = (dept: Receipt["department"][]) => DEMO_RECEIPTS.filter((r) => dept.includes(r.department)).map((r) => structuredClone(r));

function base(): Project {
  return { id: "demo", version: 1, title: DEMO_TITLE, script: RECORDED.script || DEMO_SCRIPT, cast: [], scenes: [], notes: [], receipts: [] };
}

export function demoProject(stage: DemoStage): Project {
  if (stage === "bakery") return BAKERY ? { ...structuredClone(BAKERY), id: "bakery" } : demoProject("noted");
  if (stage === "oven") {
    const oven = isProject(recordedOven) ? (recordedOven as unknown as Project) : null;
    return oven ? { ...structuredClone(oven), id: "oven", notes: [] } : demoProject("noted");
  }
  // The live demo's start: Rosa's five-line script in the editor, nothing broken down yet.
  if (stage === "rosa") {
    const oven = recordedOven as unknown as Partial<Project>;
    return { id: "rosa", version: 1, title: oven.title || "Rosa's New Oven", script: oven.script || "", cast: [], scenes: [], notes: [], receipts: [] };
  }
  if (stage === "borrow") return isProject(recordedBorrow) ? { ...structuredClone(recordedBorrow as unknown as Project), id: "borrow" } : demoProject("noted");
  if (stage === "ship") return SHIP ? { ...structuredClone(SHIP), id: "ship" } : demoProject("noted");
  const p = base();
  if (stage === "empty") return { ...p, script: "" };
  if (stage === "script") return p;

  p.receipts = by(["breakdown"]);
  if (stage === "proposed") {
    p.cast = DEMO_CAST.map(proposedCastItem);
    p.scenes = DEMO_SCENES.map(proposedScene);
    return p;
  }

  if (stage === "drawing") {
    // Two drawn, one arriving, one failed in place, the rest waiting.
    const chars = DEMO_CAST.filter((c) => c.kind === "character").map((c) => c.id);
    const props = DEMO_CAST.filter((c) => c.kind !== "character").map((c) => c.id);
    const done = new Set(chars.slice(0, 2));
    const arriving = chars[2] ?? props[0];
    const failed = props[props.length - 1];
    p.cast = [
      ...DEMO_CAST.map((c): CastItem => {
        if (done.has(c.id)) return structuredClone(c);
        const item = proposedCastItem(c);
        if (c.id === arriving) item.status = "drawing";
        if (c.id === failed) {
          item.status = "failed";
          item.error = "The drawing did not pass the check";
        }
        return item;
      }),
      ...structuredClone(DEMO_IMPORTS),
    ];
    p.scenes = DEMO_SCENES.map(proposedScene);
    p.receipts.push(...DEMO_RECEIPTS.filter((r) => r.target && done.has(r.target) && r.department !== "notes").map((r) => structuredClone(r)));
    return p;
  }

  p.cast = [...structuredClone(DEMO_CAST), ...structuredClone(DEMO_IMPORTS)];
  p.receipts.push(...by(["drawing", "skeleton"]));
  if (stage === "drawn") {
    p.scenes = DEMO_SCENES.map(proposedScene);
    return p;
  }

  p.scenes = structuredClone(DEMO_SCENES);
  p.receipts.push(...by(["animation"]));
  if (stage === "ready") return p;

  // noted: the recording as it ends, with its notes.
  return {
    ...p,
    cast: [...structuredClone(RECORDED.cast), ...structuredClone(DEMO_IMPORTS)],
    scenes: structuredClone(RECORDED.scenes),
    notes: structuredClone(RECORDED.notes),
    receipts: by(["breakdown", "drawing", "skeleton", "animation", "notes"]),
  };
}
