"use client";

import { CastArt, HeadArt } from "@/components/art/Art";
import { cx } from "@/components/ui";
import { Ring } from "@/components/ui/icons";
import type { CastItem, SceneDoc } from "@/studio/contract";
import s from "./shell.module.css";

/** A cast item small: a character's head, an object or place whole; a quiet tile before it is drawn. */
export function Thumb({ item, className }: { item: CastItem; className?: string }) {
  const drawn = !!item.spec || (item.kind === "import" && !!item.lottie);
  return (
    <span className={cx(s.thumb, item.kind === "character" ? s.thumbHead : s.thumbWhole, className)} aria-hidden="true">
      {drawn ? item.kind === "character" ? <HeadArt item={item} /> : <CastArt item={item} /> : null}
    </span>
  );
}

/** Live state of a cast item, or null when there is nothing to say. Drawn once and since changed reads as "needs drawing". */
export function castState(item: CastItem, started: boolean): Exclude<StatusKind, null> | null {
  if (item.status === "drawing") return "working";
  if (item.status === "failed") return "failed";
  if (item.kind !== "import" && item.status === "proposed" && (started || item.spec)) return "redo";
  return null;
}

export function sceneState(scene: SceneDoc, queued: boolean): Exclude<StatusKind, null> | null {
  if (scene.status === "animating" || (scene.status === "empty" && queued)) return "working";
  if (scene.status === "failed") return "failed";
  if (scene.status === "empty") return "redo";
  return null;
}

type StatusKind = "working" | "failed" | "redo" | null;

const LABEL = { working: "Working", failed: "Failed", redo: "Needs work" } as const;

/** A small quiet mark for live state: a turning ring, a failed dot, a hollow dot for work to do. */
export function Status({ kind, title, className }: { kind: StatusKind; title?: string; className?: string }) {
  if (!kind) return null;
  return (
    <span className={cx(s.status, s[kind], className)} role="img" aria-label={title ?? LABEL[kind]} title={title ?? LABEL[kind]}>
      {kind === "working" ? <Ring size={12} /> : null}
    </span>
  );
}
