/**
 * The studio's one store: the project (persisted, versioned), selection, playback and work in flight.
 * Work runs through a `Backend` (http or fake); this file never talks to fetch directly.
 */
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type {
  Backend,
  CastColor,
  CastItem,
  Change,
  Note,
  NoteRequest,
  PatchOp,
  Project,
  Receipt,
  SceneDoc,
  Scope,
  TimeOfDay,
} from "./contract";
import { getBackend, setReplaySample } from "./backend";
import { applyProjectOps } from "@/server/project";
import { importLottie, importSvg } from "./importers";
import { demoProject, type DemoStage } from "./fixtures";
import { isSampleId, sampleProject, type SampleId } from "./samples";

export const DRAW_AT_ONCE = 4;
export const ANIMATE_AT_ONCE = 5;
export const PALETTE: CastColor[] = ["peach", "sky", "sage", "butter", "sand", "rose"];

export interface Problem {
  message: string;
  retryable: boolean;
  /** The live studio is busy or closed: point to the samples. */
  samples?: boolean;
}

export interface Selection {
  sceneId?: string;
  /** Cast id (a timeline row's rig). */
  castId?: string;
  actorId?: string;
  clipId?: string;
  /** A plane picked in the layers list, and optionally one piece on it. */
  plane?: string;
  piece?: string;
}

/** What each time of day reads as in the change list. */
const TIME_SUMMARY: Record<TimeOfDay, string> = {
  morning: "Morning light comes in",
  day: "It is the middle of the day",
  golden: "The light turns golden",
  dusk: "Dusk falls",
  night: "Night falls",
};

export interface StudioState {
  hydrated: boolean;
  project: Project;
  selection: Selection;
  /** `scrubbed`: the person placed the playhead (Play resumes there). `until`: stop and rest at this time. */
  playback: { playing: boolean; t: number; scrubbed?: boolean; until?: number };
  compare: "before" | "after";
  /** Keys like "breakdown", "draw:founder", "animate:s2", "note:n3". */
  running: Record<string, true>;
  breakdownError: Problem | null;
  /** One-line message when an undo could not be applied. */
  undoError: string | null;

  setHydrated(): void;
  loadDemo(stage: DemoStage): void;
  /** A sample's script, ready to run against the answers recorded for it (no live model call). */
  loadReplay(id: SampleId): void;
  reset(): void;
  setScript(text: string): void;

  breakdown(): Promise<void>;
  cancelBreakdown(): void;

  updateCast(id: string, patch: Partial<Pick<CastItem, "name" | "features" | "description">>): void;
  /** Applies project ops (a line edited or written in place) through the same helper the agent's changes use. */
  editProject(ops: PatchOp[]): string | null;
  removeCast(id: string): void;
  addDescribed(text: string): string;
  importFile(file: File): Promise<string>;

  drawAll(): void;
  retryDraw(id: string): void;
  animateAll(): void;
  retryAnimate(id: string): void;

  sendNote(scope: Scope, text: string): Promise<void>;
  /**
   * Relight a scene (its `time`) or a place (its drawing's default `spec.time`) as one undoable
   * change, with no model call.
   */
  setTime(target: { kind: "scene" | "cast"; id: string }, time: TimeOfDay): void;
  retryNote(noteId: string): void;
  toggleChange(noteId: string, changeId: string): void;
  undoLast(): void;
  setCompare(v: "before" | "after"): void;

  select(sel: Selection): void;
  setPlaying(p: boolean): void;
  setT(t: number): void;
}

/* ------------------------------------------------------------------ */

const emptyProject = (): Project => ({
  id: "local",
  version: 1,
  title: "",
  script: "",
  cast: [],
  scenes: [],
  notes: [],
  receipts: [],
});

const controllers = new Map<string, AbortController>();
const drawQueue: string[] = [];
const animateQueue: string[] = [];
let backendOverride: Backend | null = null;

/** Tests inject a backend; the app picks one from the environment. */
export function setBackend(b: Backend | null) {
  backendOverride = b;
}
const backend = () => backendOverride ?? getBackend();

const isAbort = (e: unknown) => e instanceof Error && e.name === "AbortError";
const messageOf = (e: unknown) =>
  e instanceof Error && e.message ? e.message : "Something went wrong";
const samplesOf = (e: unknown) => typeof e === "object" && e !== null && (e as { samples?: unknown }).samples === true;
const retryableOf = (e: unknown) =>
  typeof e === "object" && e !== null && "retryable" in e ? Boolean((e as { retryable: unknown }).retryable) : true;

const isPatchError = (e: unknown) => e instanceof Error && e.name === "PatchError";

/** Applies ops (cast, scene and project targets) to the project; returns the new project and the inverse ops. */
function applyToProject(p: Project, ops: PatchOp[]): { project: Project; inverse: PatchOp[] } {
  const r = applyProjectOps({ script: p.script, cast: p.cast, scenes: p.scenes }, ops);
  // A new cast item gets an identity colour if it came without one.
  const cast = r.state.cast.map((c, i, all) =>
    c.kind !== "import" && !c.color ? ({ ...c, color: nextColor(all.slice(0, i)) } as CastItem) : c,
  );
  return { project: { ...p, ...r.state, cast }, inverse: r.inverse };
}
const applyChange = (p: Project, change: Change) => {
  const r = applyToProject(p, change.ops);
  return { project: r.project, change: { ...change, inverse: r.inverse } };
};
const undoChange = (p: Project, change: Change) => {
  if (!change.inverse) throw Object.assign(new Error("This change was never applied"), { name: "PatchError" });
  return applyToProject(p, change.inverse).project;
};

/** Notes in the same conversation: the project, one cast item, or one scene (however narrowed). */
export function sameThread(a: Scope, b: Scope) {
  if (a.kind !== b.kind) return false;
  if (a.kind === "character") return a.castId === (b as { castId: string }).castId;
  if (a.kind === "scene") return a.sceneId === (b as { sceneId: string }).sceneId;
  return true;
}

/** A relight made with the Light control: shown as a change, not as something the person said. */
export const isLocalNote = (n: Note) => !n.served && !n.reply && n.changes.length > 0 && n.changes.every((c) => c.ops.every((o) => /\/time$/.test(o.path)));

/** Earlier turns in a note's thread, oldest first, at most six. */
function historyOf(notes: Note[], note: Note): { role: "user" | "agent"; text: string }[] {
  const out: { role: "user" | "agent"; text: string }[] = [];
  for (const n of notes) {
    if (n.id === note.id) break;
    if (!sameThread(n.scope, note.scope) || isLocalNote(n) || n.status === "sending") continue;
    out.push({ role: "user", text: n.text });
    const said = n.reply ?? n.message;
    if (said) out.push({ role: "agent", text: said });
  }
  return out.slice(-6);
}

let seq = 0;
const uid = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

function slug(text: string, taken: Set<string>) {
  const base =
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 24) || "item";
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
  return id;
}

function nextColor(cast: CastItem[]): CastColor {
  const used = new Set(cast.map((c) => c.color));
  return PALETTE.find((c) => !used.has(c)) ?? PALETTE[cast.length % PALETTE.length];
}

const PROP_WORDS =
  /\b(cup|mug|book|box|sign|logo|phone|laptop|bag|paper|pages?|chair|table|desk|board|ball|gift|key|card|bottle|lamp|plant|pen|pencil|megaphone)\b/i;

/** "a barista with a green apron" -> name "Barista", features ["green apron"]. */
export function parseDescription(text: string): { name: string; features: string[]; kind: "character" | "prop" } {
  const t = text.trim().replace(/\s+/g, " ");
  const [head, ...rest] = t.split(/,|\bwith\b|\bwho\b|\bthat\b/i);
  const name = head.replace(/^(a|an|the|some)\s+/i, "").trim() || t;
  const features = rest
    .join(",")
    .split(/,|\band\b/i)
    .map((f) => f.replace(/^\s*(a|an|the)\s+/i, "").trim())
    .filter(Boolean)
    .slice(0, 4);
  const pretty = name.charAt(0).toUpperCase() + name.slice(1);
  return { name: pretty, features, kind: PROP_WORDS.test(name) ? "prop" : "character" };
}

/** Work that died with the tab is put back to the state it started from. */
function settle(p: Project): Project {
  return {
    ...p,
    cast: p.cast.map((c) =>
      c.status === "drawing" ? { ...c, status: c.spec ? "ready" : "proposed" } : c,
    ) as CastItem[],
    scenes: p.scenes.map((s) => (s.status === "animating" ? { ...s, status: s.clips.length ? "ready" : "empty" } : s)),
    notes: p.notes.map((n) =>
      n.status === "sending" ? { ...n, status: "failed", message: "The note was interrupted" } : n,
    ),
  };
}

/** The project as it was before the latest note's applied changes (for Before/After). */
export function beforeProject(p: Project): Project {
  const note = latestNote(p);
  if (!note) return p;
  let out = p;
  for (const ch of [...note.changes].reverse()) {
    if (note.undone.includes(ch.id) || !ch.inverse) continue;
    try {
      out = undoChange(out, ch);
    } catch {
      /* a change that no longer inverts is shown as is */
    }
  }
  return out;
}

export function latestNote(p: Project): Note | undefined {
  for (let i = p.notes.length - 1; i >= 0; i--) if (p.notes[i].status !== "sending") return p.notes[i];
  return undefined;
}

export function drawProgress(cast: CastItem[]) {
  return { done: cast.filter((c) => c.status === "ready").length, total: cast.length };
}

export function animateProgress(scenes: SceneDoc[]) {
  return { done: scenes.filter((s) => s.status === "ready").length, total: scenes.length };
}

/** Drawing has started once any non-imported item has left "proposed". */
export function drawingStarted(cast: CastItem[]) {
  return cast.some((c) => c.kind !== "import" && c.status !== "proposed");
}

/** Outside the browser (tests), the project is kept in memory. */
const memory = new Map<string, string>();
const memoryStorage = {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
};

/* ------------------------------------------------------------------ */

export const useStudio = create<StudioState>()(
  persist(
    (set, get) => {
      const patchProject = (fn: (p: Project) => Project) => set((s) => ({ project: fn(s.project) }));
      const setCast = (id: string, fn: (c: CastItem) => CastItem) =>
        patchProject((p) => ({ ...p, cast: p.cast.map((c) => (c.id === id ? fn(c) : c)) }));
      const setScene = (id: string, fn: (s: SceneDoc) => SceneDoc) =>
        patchProject((p) => ({ ...p, scenes: p.scenes.map((s) => (s.id === id ? fn(s) : s)) }));
      const setNote = (id: string, fn: (n: Note) => Note) =>
        patchProject((p) => ({ ...p, notes: p.notes.map((n) => (n.id === id ? fn(n) : n)) }));
      const addReceipt = (r: Receipt) => patchProject((p) => ({ ...p, receipts: [...p.receipts, r] }));
      const begin = (key: string) => {
        controllers.get(key)?.abort();
        const ac = new AbortController();
        controllers.set(key, ac);
        set((s) => ({ running: { ...s.running, [key]: true } }));
        return ac;
      };
      const end = (key: string, ac: AbortController) => {
        if (controllers.get(key) !== ac) return;
        controllers.delete(key);
        set((s) => {
          const running = { ...s.running };
          delete running[key];
          return { running };
        });
      };
      const abortAll = () => {
        for (const ac of controllers.values()) ac.abort();
        controllers.clear();
        drawQueue.length = 0;
        animateQueue.length = 0;
      };

      const activeOf = (prefix: string) => Object.keys(get().running).filter((k) => k.startsWith(prefix)).length;

      async function drawOne(id: string) {
        const item = get().project.cast.find((c) => c.id === id);
        if (!item || item.kind === "import") return;
        const key = `draw:${id}`;
        const ac = begin(key);
        setCast(id, (c) => ({ ...c, status: "drawing", error: undefined }));
        try {
          const { project } = get();
          await backend().draw(
            {
              item: { ...item, status: "drawing" },
              script: project.script,
              others: project.cast.filter((c) => c.id !== id).map(({ id, name, kind, features }) => ({ id, name, kind, features })),
            },
            (e) => {
              if (ac.signal.aborted) return;
              if (e.type === "spec" && e.id === id) setCast(id, (c) => ({ ...c, spec: e.spec }) as CastItem);
              else if (e.type === "receipt") addReceipt(e.receipt);
            },
            ac.signal,
          );
          if (ac.signal.aborted) return;
          setCast(id, (c) =>
            c.spec ? { ...c, status: "ready" } : { ...c, status: "failed", error: "No drawing came back" },
          );
        } catch (e) {
          if (isAbort(e) || ac.signal.aborted) return;
          setCast(id, (c) => ({ ...c, status: "failed", error: messageOf(e) }));
        } finally {
          end(key, ac);
        }
      }

      function pumpDraw() {
        while (activeOf("draw:") < DRAW_AT_ONCE && drawQueue.length) {
          const id = drawQueue.shift()!;
          void drawOne(id).finally(pumpDraw);
        }
      }

      async function animateOne(id: string) {
        const { project } = get();
        const index = project.scenes.findIndex((s) => s.id === id);
        const scene = project.scenes[index];
        if (!scene) return;
        const key = `animate:${id}`;
        const ac = begin(key);
        setScene(id, (s) => ({ ...s, status: "animating", error: undefined }));
        let got = false;
        try {
          await backend().animate(
            { scene: { ...scene, status: "animating" }, cast: project.cast, script: project.script, index, total: project.scenes.length },
            (e) => {
              if (ac.signal.aborted) return;
              if (e.type === "scene" && e.scene.id === id) {
                got = true;
                setScene(id, () => ({ ...e.scene, status: "animating" }));
              } else if (e.type === "receipt") addReceipt(e.receipt);
            },
            ac.signal,
          );
          if (ac.signal.aborted) return;
          setScene(id, (s) => (got ? { ...s, status: "ready" } : { ...s, status: "failed", error: "No scene came back" }));
        } catch (e) {
          if (isAbort(e) || ac.signal.aborted) return;
          setScene(id, (s) => ({ ...s, status: "failed", error: messageOf(e) }));
        } finally {
          end(key, ac);
        }
      }

      function pumpAnimate() {
        while (activeOf("animate:") < ANIMATE_AT_ONCE && animateQueue.length) {
          const id = animateQueue.shift()!;
          void animateOne(id).finally(pumpAnimate);
        }
      }

      async function runNote(noteId: string) {
        const note = get().project.notes.find((n) => n.id === noteId);
        if (!note) return;
        const key = `note:${noteId}`;
        const ac = begin(key);
        setNote(noteId, (n) => ({ ...n, status: "sending", message: undefined, reply: undefined, served: undefined, changes: [], undone: [] }));
        set({ compare: "after" });
        let refused: string | null = null;
        let skipped = 0;
        try {
          const { project } = get();
          const scope = note.scope;
          const req: NoteRequest = { scope, text: note.text, cast: project.cast, history: historyOf(project.notes, note) };
          if (scope.kind === "scene") req.scene = project.scenes.find((s) => s.id === scope.sceneId);
          if (scope.kind === "project") {
            req.script = project.script;
            req.scenes = project.scenes.map(({ id, line, place, time, description, mentions }) => ({ id, line, place, time, description, mentions }));
          }
          await backend().note(
            req,
            (e) => {
              if (ac.signal.aborted) return;
              if (e.type === "change") {
                try {
                  const r = applyChange(get().project, e.change);
                  set({ project: r.project });
                  setNote(noteId, (n) => ({ ...n, changes: [...n.changes, r.change] }));
                } catch (err) {
                  if (isPatchError(err)) skipped++;
                  else throw err;
                }
              } else if (e.type === "reply") setNote(noteId, (n) => ({ ...n, reply: e.text }));
              else if (e.type === "refused") refused = e.message;
              else if (e.type === "receipt") {
                addReceipt(e.receipt);
                setNote(noteId, (n) => ({ ...n, served: { model: e.receipt.model, ms: e.receipt.ms, cost: e.receipt.cost ?? 0, provider: e.receipt.provider } }));
              }
            },
            ac.signal,
          );
          if (ac.signal.aborted) return;
          setNote(noteId, (n) => {
            if (n.changes.length) {
              return { ...n, status: "applied", message: skipped ? `${skipped} of the changes did not fit and were left out` : undefined };
            }
            if (refused || skipped) return { ...n, status: "refused", message: refused ?? "The changes did not fit" };
            // A question answered changes nothing.
            if (n.reply) return { ...n, status: "applied" };
            return { ...n, status: "refused", message: "Nothing to change" };
          });
        } catch (e) {
          if (isAbort(e) || ac.signal.aborted) return;
          setNote(noteId, (n) => ({ ...n, status: n.changes.length ? "applied" : "failed", message: messageOf(e) }));
        } finally {
          end(key, ac);
        }
      }

      return {
        hydrated: false,
        project: emptyProject(),
        selection: {},
        playback: { playing: false, t: 0 },
        compare: "after",
        running: {},
        breakdownError: null,
        undoError: null,

        setHydrated: () => set((s) => ({ hydrated: true, project: settle(s.project) })),

        loadDemo(stage) {
          abortAll();
          setReplaySample(null);
          const project = demoProject(stage);
          const note = latestNote(project);
          set({
            project,
            selection: note && note.scope.kind === "scene" ? { sceneId: note.scope.sceneId, castId: note.scope.castId } : {},
            playback: { playing: false, t: 0 },
            compare: "after",
            running: {},
            breakdownError: null,
            undoError: null,
          });
        },

        loadReplay(id) {
          abortAll();
          const sample = sampleProject(id);
          set({
            project: { ...emptyProject(), id: `replay-${id}`, title: sample.title, script: sample.script },
            selection: {},
            playback: { playing: false, t: 0 },
            compare: "after",
            running: {},
            breakdownError: null,
            undoError: null,
          });
          setReplaySample(id);
        },

        reset() {
          abortAll();
          setReplaySample(null);
          set({ project: emptyProject(), selection: {}, running: {}, breakdownError: null, undoError: null, compare: "after" });
        },

        setScript: (text) => {
          // An edited script has no recorded answers: from here on the studio works live.
          if (text !== get().project.script) setReplaySample(null);
          patchProject((p) => ({ ...p, script: text }));
        },

        async breakdown() {
          const script = get().project.script.trim();
          if (!script) return;
          abortAll();
          const ac = begin("breakdown");
          set((s) => ({
            breakdownError: null,
            selection: {},
            compare: "after",
            project: { ...emptyProject(), id: uid("p"), script: s.project.script },
          }));
          try {
            await backend().breakdown(
              { script },
              (e) => {
                if (ac.signal.aborted) return;
                if (e.type === "title") patchProject((p) => ({ ...p, title: e.title }));
                else if (e.type === "cast")
                  patchProject((p) => {
                    const item = { ...e.item, status: e.item.status ?? "proposed", color: e.item.kind === "import" ? null : (e.item.color ?? nextColor(p.cast)) } as CastItem;
                    return { ...p, cast: [...p.cast.filter((c) => c.id !== item.id), item] };
                  });
                else if (e.type === "scene")
                  patchProject((p) => ({ ...p, scenes: [...p.scenes.filter((s) => s.id !== e.scene.id), e.scene] }));
                else if (e.type === "receipt") addReceipt(e.receipt);
              },
              ac.signal,
            );
            if (!ac.signal.aborted && get().project.cast.length === 0)
              set({ breakdownError: { message: "No cast came back from the script", retryable: true } });
          } catch (e) {
            if (isAbort(e) || ac.signal.aborted) return;
            set({ breakdownError: { message: messageOf(e), retryable: retryableOf(e), ...(samplesOf(e) ? { samples: true } : {}) } });
          } finally {
            end("breakdown", ac);
          }
        },

        cancelBreakdown() {
          controllers.get("breakdown")?.abort();
          set((s) => {
            const running = { ...s.running };
            delete running.breakdown;
            return { running };
          });
        },

        updateCast: (id, patch) => setCast(id, (c) => ({ ...c, ...patch })),

        editProject(ops) {
          try {
            set({ project: applyToProject(get().project, ops).project });
            return null;
          } catch (e) {
            return messageOf(e);
          }
        },

        removeCast(id) {
          controllers.get(`draw:${id}`)?.abort();
          const qi = drawQueue.indexOf(id);
          if (qi >= 0) drawQueue.splice(qi, 1);
          patchProject((p) => ({
            ...p,
            cast: p.cast.filter((c) => c.id !== id),
            scenes: p.scenes.map((s) => ({ ...s, mentions: s.mentions.filter((m) => m.castId !== id) })),
          }));
        },

        addDescribed(text) {
          const { project } = get();
          const d = parseDescription(text);
          const id = slug(d.name, new Set(project.cast.map((c) => c.id)));
          const base = { id, name: d.name, features: d.features, color: nextColor(project.cast), status: "proposed" as const };
          const item: CastItem = d.kind === "prop" ? { ...base, kind: "prop" } : { ...base, kind: "character" };
          patchProject((p) => ({ ...p, cast: [...p.cast, item] }));
          if (drawingStarted(project.cast)) {
            drawQueue.push(id);
            pumpDraw();
          }
          return id;
        },

        async importFile(file) {
          const text = await file.text();
          const { project } = get();
          const isLottie = /\.json$/i.test(file.name) || file.type === "application/json";
          const id = slug(file.name.replace(/\.[^.]+$/, ""), new Set(project.cast.map((c) => c.id)));
          const item = isLottie ? importLottie(text, file.name, id) : importSvg(text, file.name, id);
          patchProject((p) => ({ ...p, cast: [...p.cast, item] }));
          return id;
        },

        drawAll() {
          const ids = get()
            .project.cast.filter((c) => c.kind !== "import" && (c.status === "proposed" || c.status === "failed"))
            .map((c) => c.id);
          for (const id of ids) if (!drawQueue.includes(id) && !get().running[`draw:${id}`]) drawQueue.push(id);
          // Mark queued items as started so the board shows at once.
          for (const id of ids) setCast(id, (c) => ({ ...c, status: c.status === "failed" ? "proposed" : c.status, error: undefined }));
          pumpDraw();
        },

        retryDraw(id) {
          if (!drawQueue.includes(id)) drawQueue.unshift(id);
          pumpDraw();
        },

        animateAll() {
          const ids = get()
            .project.scenes.filter((s) => s.status === "empty" || s.status === "failed")
            .map((s) => s.id);
          for (const id of ids) if (!animateQueue.includes(id) && !get().running[`animate:${id}`]) animateQueue.push(id);
          pumpAnimate();
        },

        retryAnimate(id) {
          if (!animateQueue.includes(id)) animateQueue.unshift(id);
          pumpAnimate();
        },

        async sendNote(scope, text) {
          const t = text.trim();
          if (!t) return;
          const note: Note = { id: uid("n"), scope, text: t, status: "sending", changes: [], undone: [], at: new Date().toISOString() };
          patchProject((p) => ({ ...p, notes: [...p.notes, note] }));
          set({ undoError: null });
          await runNote(note.id);
        },

        setTime(target, time) {
          const { project } = get();
          let current: TimeOfDay | undefined;
          let path = "/time";
          if (target.kind === "scene") {
            const sc = project.scenes.find((x) => x.id === target.id);
            if (!sc) return;
            current = sc.time;
          } else {
            const c = project.cast.find((x) => x.id === target.id);
            if (!c || c.kind !== "place" || !c.spec) return;
            current = c.spec.time;
            path = "/spec/time";
          }
          if (current === time) return;
          try {
            const r = applyChange(project, {
              id: uid("c"),
              summary: TIME_SUMMARY[time],
              ops: [{ target, op: current === undefined ? "add" : "replace", path, value: time }],
            });
            const scope: Scope = target.kind === "scene" ? { kind: "scene", sceneId: target.id } : { kind: "character", castId: target.id };
            const note: Note = { id: uid("n"), scope, text: TIME_SUMMARY[time], status: "applied", changes: [r.change], undone: [], at: new Date().toISOString() };
            set({ project: { ...r.project, notes: [...r.project.notes, note] }, compare: "after", undoError: null });
          } catch (e) {
            set({ undoError: messageOf(e) });
          }
        },

        retryNote(noteId) {
          void runNote(noteId);
        },

        toggleChange(noteId, changeId) {
          const { project } = get();
          const note = project.notes.find((n) => n.id === noteId);
          const change = note?.changes.find((c) => c.id === changeId);
          if (!note || !change) return;
          try {
            if (note.undone.includes(changeId)) {
              const r = applyChange(project, change);
              set({ project: r.project, undoError: null });
              setNote(noteId, (n) => ({
                ...n,
                undone: n.undone.filter((x) => x !== changeId),
                changes: n.changes.map((c) => (c.id === changeId ? r.change : c)),
              }));
            } else {
              set({ project: undoChange(project, change), undoError: null });
              setNote(noteId, (n) => ({ ...n, undone: [...n.undone, changeId] }));
            }
          } catch (e) {
            set({ undoError: isPatchError(e) ? "This change no longer applies on its own" : messageOf(e) });
          }
        },

        undoLast() {
          const notes = get().project.notes;
          for (let i = notes.length - 1; i >= 0; i--) {
            const n = notes[i];
            const ch: Change | undefined = [...n.changes].reverse().find((c) => !n.undone.includes(c.id));
            if (ch) {
              get().toggleChange(n.id, ch.id);
              return;
            }
          }
        },

        setCompare: (v) => set({ compare: v }),
        select: (sel) => set({ selection: sel }),
        setPlaying: (playing) => set((s) => ({ playback: { ...s.playback, playing } })),
        setT: (t) => set((s) => ({ playback: { ...s.playback, t } })),
      };
    },
    {
      name: "inbetween.project",
      version: 1,
      storage: createJSONStorage(() => (typeof window !== "undefined" ? window.localStorage : memoryStorage)),
      partialize: (s) => ({ project: s.project }),
      skipHydration: true,
    },
  ),
);

/** Read once on the client: restores the saved project, then applies `?demo=` if present. */
export async function bootStudio() {
  await useStudio.persist.rehydrate();
  useStudio.getState().setHydrated();
  const demo = new URLSearchParams(window.location.search).get("demo") as DemoStage | null;
  const stages: DemoStage[] = ["empty", "script", "proposed", "drawing", "drawn", "ready", "noted", "ship", "bakery", "oven", "borrow", "rosa"];
  if (demo && stages.includes(demo)) useStudio.getState().loadDemo(demo);
  const replay = new URLSearchParams(window.location.search).get("replay");
  if (isSampleId(replay)) useStudio.getState().loadReplay(replay);
}
