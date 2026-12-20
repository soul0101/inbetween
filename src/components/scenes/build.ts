"use client";

/**
 * Build-in: the first time a scene is shown after Animate, its planes arrive back to front
 * (about 1.4 s), then the film plays as before. Once per scene per page session; any key or
 * click skips it. `?build=<ms>` holds the build-in at that moment (screenshots).
 */
import { useSyncExternalStore } from "react";
import { useStudio } from "@/studio/store";
import type { SceneDoc } from "@/studio/contract";
import { reducedMotion } from "./player";

/** When each plane starts arriving (ms), back to front. Pieces pop between the wall and the floor. */
export const ARRIVE: Record<string, number> = {
  sky: 0,
  far: 140,
  mid: 280,
  wall: 280,
  floor: 640,
  cast: 820,
  front: 960,
  light: 1100,
  finish: 1100,
  captions: 1220,
};
export const PIECES_AT = 520;
export const PIECE_STEP = 60;
export const BUILD_MS = 1450;

type Build = { sceneId: string; freeze?: number } | null;

let current: Build = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

/** Scenes that became ready in this session, and those already built in. */
const fresh = new Set<string>();
const built = new Set<string>();

if (typeof window !== "undefined") {
  let prev = new Map<string, SceneDoc["status"]>();
  const watch = (scenes: SceneDoc[]) => {
    const next = new Map<string, SceneDoc["status"]>();
    for (const sc of scenes) {
      const was = prev.get(sc.id);
      if (sc.status === "ready" && was && was !== "ready") fresh.add(sc.id);
      next.set(sc.id, sc.status);
    }
    prev = next;
  };
  watch(useStudio.getState().project.scenes);
  useStudio.subscribe((s, p) => {
    if (s.project.scenes !== p.project.scenes) watch(s.project.scenes);
  });
}

function skip() {
  endBuild();
}

function listen(on: boolean) {
  const f = on ? window.addEventListener : window.removeEventListener;
  f("keydown", skip, true);
  f("pointerdown", skip, true);
}

export function startBuild(sceneId: string, freeze?: number) {
  clearTimeout(timer);
  built.add(sceneId);
  current = { sceneId, freeze };
  if (freeze === undefined) {
    timer = setTimeout(endBuild, BUILD_MS);
    listen(true);
  }
  emit();
}

export function endBuild() {
  if (!current) return;
  clearTimeout(timer);
  listen(false);
  current = null;
  emit();
}

/** Build the scene in if it was just animated and has not been shown since. */
export function maybeBuild(sceneId: string) {
  if (!fresh.has(sceneId) || built.has(sceneId)) return;
  if (reducedMotion()) {
    built.add(sceneId);
    return;
  }
  startBuild(sceneId);
}

export const isBuilding = (sceneId: string) => current?.sceneId === sceneId;

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};

/** The build-in running now, if any. */
export function useBuild(): Build {
  return useSyncExternalStore(subscribe, () => current, () => null);
}
