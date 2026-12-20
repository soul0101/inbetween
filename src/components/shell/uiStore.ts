"use client";

import { create } from "zustand";
import type { Scope } from "@/studio/contract";

/** What a screen points the agent at when it knows more than the route does (a scene, a picked piece). */
export interface PageScope {
  scope: Scope;
  /** Header of the conversation, e.g. "Scene 3", and its quiet second part, e.g. "Studio, morning". */
  title: string;
  sub?: string;
  /** The first composer chip, e.g. "Scene 3". */
  chip: string;
  /** The narrowing picked on the screen, e.g. "Wall · Window"; shown as the selected chip. */
  narrow?: string;
  /** Widens back to the whole scene or item. */
  clear?: () => void;
}

interface ShellUi {
  agentOpen: boolean;
  toggleAgent(): void;
  page: PageScope | null;
  setPage(p: PageScope | null): void;
  /** The sidebar's slot for a screen's own list (Scenes puts its scenes and layers there). */
  sideSlot: HTMLElement | null;
  setSideSlot(el: HTMLElement | null): void;
}

export const useShell = create<ShellUi>()((set) => ({
  agentOpen: true,
  toggleAgent: () => set((s) => ({ agentOpen: !s.agentOpen })),
  page: null,
  setPage: (page) => set({ page }),
  sideSlot: null,
  setSideSlot: (sideSlot) => set({ sideSlot }),
}));
