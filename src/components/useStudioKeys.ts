"use client";

import { useEffect, useRef } from "react";
import { useStudio } from "@/studio/store";

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/**
 * Screen keys: Cmd/Ctrl+Z undoes the last change, Escape clears the selection;
 * Space and the arrow keys go to the screen's handlers when given.
 */
export function useStudioKeys(h: { onSpace?: () => void; onStep?: (dir: 1 | -1, big: boolean) => void }) {
  const ref = useRef(h);
  useEffect(() => {
    ref.current = h;
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        if (typing(e.target)) return;
        e.preventDefault();
        useStudio.getState().undoLast();
        return;
      }
      if (typing(e.target)) return;
      if (e.key === "Escape") {
        const st = useStudio.getState();
        st.select({ sceneId: st.selection.sceneId });
        return;
      }
      if (e.key === " " && ref.current.onSpace) {
        if (e.target instanceof HTMLButtonElement || (e.target as Element)?.getAttribute?.("role") === "slider") return;
        e.preventDefault();
        ref.current.onSpace();
      }
      if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && ref.current.onStep) {
        if ((e.target as Element)?.closest?.("[role=radiogroup],[role=slider]")) return;
        e.preventDefault();
        ref.current.onStep(e.key === "ArrowRight" ? 1 : -1, e.shiftKey);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
}
