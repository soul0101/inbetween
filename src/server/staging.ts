/**
 * Prop staging check: every prop a scene's line names is an actor in that scene (standing, or held
 * from the start) and something uses it: held, given, taken, lifted, carried, presented, put down,
 * pressed, drawn or typed at, or its own prop motion.
 */
import type { CastItem, SceneDoc } from "@/studio/contract";
import { isProp } from "./kinds";

const HELD_USE = new Set(["present", "lift", "putdown", "press", "write", "type"]);
const AT_THING = new Set(["press", "write", "type", "present"]);
/** A press, drawing or typing this close to a standing prop uses it. */
const NEAR = 260;

export function mentionedProps(base: Pick<SceneDoc, "mentions">, cast: CastItem[]): string[] {
  const props = new Set(cast.filter((c) => isProp(c)).map((c) => c.id));
  return [...new Set(base.mentions.map((m) => m.castId).filter((id) => props.has(id)))];
}

/** Problems with how the line's props are staged; empty when every one is on stage and used. */
export function propProblems(doc: SceneDoc, cast: CastItem[], base: Pick<SceneDoc, "mentions"> = doc): string[] {
  const problems: string[] = [];
  const rigOf = new Map(doc.actors.map((a) => [a.id, a.rig]));
  const held = new Map<string, string | null>(doc.actors.filter((a) => a.prop).map((a) => [a.id, a.prop!]));
  const x = new Map(doc.actors.map((a) => [a.id, a.x ?? 960]));
  const used = new Set<string>();
  const keyOf = (v: unknown) => (typeof v === "string" ? (rigOf.get(v) ?? v) : null);
  for (const c of [...doc.clips].sort((p, q) => p.t0 - q.t0)) {
    const p = c.params ?? {};
    if (c.verb === "enter" || c.verb === "move") {
      if (typeof p.x === "number") x.set(c.actor, p.x);
      continue;
    }
    const rig = rigOf.get(c.actor);
    if (c.verb === "do" && rig && isProp(cast.find((k) => k.id === rig))) used.add(rig);
    if (c.verb === "hold" || c.verb === "set") {
      const k = keyOf(p.prop);
      held.set(c.actor, k);
      if (k) used.add(k);
    }
    if (c.verb === "give") {
      const k = held.get(c.actor);
      if (k) used.add(k);
      if (typeof p.to === "string") held.set(p.to, k ?? null);
      held.set(c.actor, null);
    }
    if (c.verb === "do" && HELD_USE.has(String(p.motion))) {
      const k = held.get(c.actor);
      if (k) used.add(k);
      if (p.motion === "putdown") held.set(c.actor, null);
      if (AT_THING.has(String(p.motion)))
        for (const a of doc.actors) if (a.id !== c.actor && cast.find((k2) => k2.id === a.rig)?.kind !== "character" && cast.find((k3) => k3.id === a.rig)?.kind !== "place" && Math.abs((x.get(a.id) ?? 0) - (x.get(c.actor) ?? 0)) <= NEAR) used.add(a.rig);
    }
  }
  for (const id of mentionedProps(base, cast)) {
    const present = doc.actors.some((a) => a.rig === id || a.prop === id) || doc.clips.some((c) => keyOf(c.params?.prop) === id);
    if (!present) problems.push(`props: the line names ${id} but it is not in the scene; hold it, stand it in the lineup, or act with it`);
    else if (!used.has(id)) problems.push(`props: ${id} is on stage but nobody uses it; someone presents, gives, lifts, presses or draws on it, or it pulses`);
  }
  return problems;
}
