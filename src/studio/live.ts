"use client";

import { useEffect, useState } from "react";
import type { Health } from "./contract";

let cached: Promise<boolean> | null = null;

/** Whether the live studio takes new work (STUDIO_LIVE on the server). Null until known; asked once per page load. */
export function useStudioLive(): boolean | null {
  const [live, setLive] = useState<boolean | null>(null);
  useEffect(() => {
    cached ??= fetch("/api/studio/health", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<Health>) : null))
      .then((h) => h?.live !== false)
      .catch(() => true);
    let on = true;
    void cached.then((v) => on && setLive(v));
    return () => {
      on = false;
    };
  }, []);
  return live;
}
