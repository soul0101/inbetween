/**
 * The film as a video file, rendered frame by frame (not captured in real time) and encoded
 * with WebCodecs. H.264 in MP4 where the browser can encode it, otherwise VP9 or VP8 in WebM.
 */
import type { CastItem, SceneDoc } from "@/studio/contract";
import { FPS, filmDuration, frameCount, frames } from "./schedule";
import { FrameRenderer } from "./render";
import { hasLottie, loadLottie } from "@/studio/lottie";

export interface VideoResult {
  blob: Blob;
  ext: "mp4" | "webm";
  frames: number;
  ms: number;
}

const abortError = () => new DOMException("The export was cancelled", "AbortError");

export async function renderVideo(
  film: SceneDoc[],
  cast: CastItem[],
  onProgress: (done: number, total: number) => void,
  signal: AbortSignal,
): Promise<VideoResult> {
  const started = performance.now();
  const mb = await import("mediabunny");
  // Lottie imports are drawn through the same frame path as the player, once lottie-web is in.
  if (hasLottie(cast)) await loadLottie();
  const total = frameCount(filmDuration(film), FPS);
  if (!total) throw new Error("The film is empty");

  const renderer = new FrameRenderer();
  const size = { width: renderer.width, height: renderer.height, frameRate: FPS };
  const choice = (await mb.canEncodeVideo("avc", { ...size, quality: mb.QUALITY_HIGH }))
    ? ({ codec: "avc", format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), ext: "mp4" } as const)
    : (await mb.canEncodeVideo("vp9", { ...size, quality: mb.QUALITY_HIGH }))
      ? ({ codec: "vp9", format: new mb.WebMOutputFormat(), ext: "webm" } as const)
      : ({ codec: "vp8", format: new mb.WebMOutputFormat(), ext: "webm" } as const);

  const target = new mb.BufferTarget();
  const output = new mb.Output({ format: choice.format, target });
  const source = new mb.CanvasSource(renderer.canvas, {
    codec: choice.codec,
    quality: mb.QUALITY_HIGH,
    keyFrameInterval: 2,
    latencyMode: "quality",
  });
  output.addVideoTrack(source, { frameRate: FPS });

  try {
    await output.start();
    const dt = 1 / FPS;
    for (const f of frames(film, FPS)) {
      if (signal.aborted) throw abortError();
      await renderer.draw(film[f.scene], cast, f.local, signal);
      await source.add(f.time, dt);
      onProgress(f.index + 1, total);
    }
    if (signal.aborted) throw abortError();
    await output.finalize();
  } catch (e) {
    if (output.state !== "finalized" && output.state !== "canceled") await output.cancel().catch(() => {});
    throw e;
  } finally {
    renderer.dispose();
  }
  if (!target.buffer) throw new Error("The video came back empty");
  const blob = new Blob([target.buffer], { type: choice.ext === "mp4" ? "video/mp4" : "video/webm" });
  return { blob, ext: choice.ext, frames: total, ms: performance.now() - started };
}
