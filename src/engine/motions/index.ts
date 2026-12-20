import type { Motion } from "../types";
import { bipedMotions } from "./biped";
import { propMotions } from "./prop";

/** Motion libraries keyed by skeleton template id. */
export const LIBRARY: Record<string, Record<string, Motion>> = {
  biped: bipedMotions,
  prop: propMotions,
};

export function getMotion(template: string, id: string): Motion {
  const m = LIBRARY[template]?.[id];
  if (!m) throw new Error(`No motion "${id}" for template "${template}"`);
  return m;
}

export function hasMotion(template: string, id: string): boolean {
  return Boolean(LIBRARY[template]?.[id]);
}
