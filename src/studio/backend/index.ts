/**
 * Picks the backend the studio talks to: the real server ("http") or the fixture replay ("fake").
 */
import type { Backend } from "../contract";
import { createFakeBackend } from "./fake";
import { BackendError, createHttpBackend, replaySample, setReplaySample } from "./http";

export { BackendError, createFakeBackend, createHttpBackend, replaySample, setReplaySample };

export type BackendKind = "http" | "fake";

const STORAGE_KEY = "inbetween.backend";

function asKind(v: unknown): BackendKind | null {
  return v === "http" || v === "fake" ? v : null;
}

/** URL `?backend=`, then localStorage, then NEXT_PUBLIC_STUDIO_BACKEND, then "http". SSR-safe. */
export function backendKind(): BackendKind {
  if (typeof window !== "undefined") {
    try {
      const fromUrl = asKind(new URLSearchParams(window.location.search).get("backend"));
      if (fromUrl) {
        try {
          window.localStorage.setItem(STORAGE_KEY, fromUrl);
        } catch {
          // storage may be unavailable (private mode); the URL still wins
        }
        return fromUrl;
      }
      const stored = asKind(window.localStorage.getItem(STORAGE_KEY));
      if (stored) return stored;
    } catch {
      // fall through to the environment
    }
  }
  return asKind(process.env.NEXT_PUBLIC_STUDIO_BACKEND) ?? "http";
}

const cache: Partial<Record<BackendKind, Backend>> = {};

export function getBackend(kind: BackendKind = backendKind()): Backend {
  return (cache[kind] ??= kind === "fake" ? createFakeBackend({ failOnce: ["coffee"] }) : createHttpBackend());
}
