"use client";

import { memo, useMemo } from "react";
import { SceneStage } from "@/components/StageView";
import type { CastItem, SceneDoc } from "@/studio/contract";
import { posterTime } from "@/engine/scene";
import { composeScene } from "@/studio/compose";
import { lottieProps, useLottie } from "@/studio/lottie";

/** Compose once per (scene, cast) pair; playback only changes t. */
export function useComposed(doc: SceneDoc | undefined, cast: CastItem[], withActors = true) {
  return useMemo(() => {
    if (!doc) return null;
    const d = withActors && doc.status === "ready" ? doc : { ...doc, actors: [], clips: [] };
    try {
      return composeScene(d, cast);
    } catch {
      try {
        return composeScene({ ...doc, actors: [], clips: [] }, cast);
      } catch {
        return null;
      }
    }
  }, [doc, cast, withActors]);
}

/** A scene at time t. Falls back to the bare set when the scene cannot play. */
export const ScenePicture = memo(function ScenePicture({
  doc,
  cast,
  t,
  className,
  noCaption,
  noGrain,
  live,
}: {
  doc: SceneDoc;
  cast: CastItem[];
  /** Seconds, or "poster" for the engine's settled moment of the scene. */
  t: number | "poster";
  className?: string;
  noCaption?: boolean;
  /** Small pictures skip the paper grain. */
  noGrain?: boolean;
  /** Live playback: stacked sheets the browser composites (not for export or small pictures). */
  live?: boolean;
}) {
  const composed = useComposed(doc, cast);
  useLottie(cast);
  if (!composed) return null;
  try {
    const at = t === "poster" ? posterTime(composed.scene) : t;
    const props = lottieProps(composed.scene.props, cast, at);
    const scene = props === composed.scene.props ? composed.scene : { ...composed.scene, props };
    // SceneStage has no hooks: calling it here lets a bad clip fall back instead of breaking the screen.
    return SceneStage({ scene, rigs: composed.rigs, t: at, className, noCaption, noGrain, live });
  } catch {
    return null;
  }
});
