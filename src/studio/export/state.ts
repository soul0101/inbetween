/**
 * Export state shared by the Export screen (format choice) and the top bar (primary action).
 * Kept apart from the studio store: nothing here is part of the project or persisted.
 */
import { create } from "zustand";
import type { Project } from "@/studio/contract";
import { exportFileName } from "./naming";

export type ExportFormat = "video" | "lottie" | "characters";

export type ExportJob =
  | { status: "idle" }
  | { status: "running"; done: number; total: number }
  | { status: "failed"; message: string };

interface ExportState {
  format: ExportFormat;
  job: ExportJob;
  /** Measured duration of the last finished video export, ms. */
  lastMs: number | null;
  setFormat(f: ExportFormat): void;
  exportVideo(project: Project): Promise<void>;
  cancel(): void;
}

/** WebCodecs is what makes a video; without it the Video choice is unavailable. */
export const canEncodeVideoHere = () => typeof window !== "undefined" && "VideoEncoder" in window;

let controller: AbortController | null = null;

/** Whole percent, never 100 until the file exists. */
export function percent(done: number, total: number): number {
  if (!(total > 0)) return 0;
  return Math.min(99, Math.floor((done / total) * 100));
}

export function saveBlob(fileName: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const useExport = create<ExportState>()((set, get) => ({
  format: "video",
  job: { status: "idle" },
  lastMs: null,

  setFormat(format) {
    if (get().job.status === "running") return;
    set({ format, job: { status: "idle" } });
  },

  async exportVideo(project) {
    controller?.abort();
    const ac = new AbortController();
    controller = ac;
    const film = project.scenes.filter((x) => x.status === "ready");
    set({ job: { status: "running", done: 0, total: 1 } });
    let shown = -1;
    try {
      const { renderVideo } = await import("./video");
      const r = await renderVideo(
        film,
        project.cast,
        (done, total) => {
          const p = percent(done, total);
          if (p !== shown && controller === ac) {
            shown = p;
            set({ job: { status: "running", done, total } });
          }
        },
        ac.signal,
      );
      if (controller !== ac) return;
      saveBlob(exportFileName(project.title, r.ext), r.blob);
      set({ job: { status: "idle" }, lastMs: r.ms });
    } catch (e) {
      if (controller !== ac) return;
      if (ac.signal.aborted || (e instanceof DOMException && e.name === "AbortError")) set({ job: { status: "idle" } });
      else {
        console.error("Video export failed", e);
        set({ job: { status: "failed", message: "Export failed" } });
      }
    } finally {
      if (controller === ac) controller = null;
    }
  },

  cancel() {
    controller?.abort();
    controller = null;
    set({ job: { status: "idle" } });
  },
}));
