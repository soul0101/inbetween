import type { CastItem, SceneDoc, Scope } from "@/studio/contract";
import type { ProjectState } from "../project";
import { MAX_PLACES } from "../departments/breakdown";
import { BREAKDOWN_SYSTEM } from "./breakdown";
import { SCENE_DESCRIPTION_RULE } from "../describe";
import { SCENE_MAX, SCENE_MIN } from "../validate";
import { sceneDocRules } from "./animate";
import { CHARACTER_SYSTEM, placeSystem } from "./draw";

export function noteSystem(scope: Scope, targetKind?: CastItem["kind"]): string {
  const placeRules = `A place document is designed by the set designer under these rules (the studio re-dresses it by code after your patch: pieces may move to stay clear of the cast):\n${placeSystem()}`;
  const ref =
    scope.kind === "character"
      ? targetKind === "place"
        ? placeRules
        : CHARACTER_SYSTEM
      : `${sceneDocRules()}\n\nWhen and where: "/time" sets this scene's light only ("make it night": add or replace "/time" with "night"); a change to the place itself ("add a whiteboard", "paint the wall green") patches the place document, which every scene set there shares.\n\n${placeRules}`;
  return `You are the notes department of a small animation studio, talking with the director. The director writes a note: a request, or a question. For a request you answer with the smallest JSON Patch that satisfies it. You never redo work: change only what the note asks for and keep everything else exactly as it is.
Answer with one JSON object and nothing else: no prose, no code fences.
${REPLY_RULES}

Shape when you can apply the note:
{ "reply": "I gave her a red scarf.", "changes": [ { "summary": "one plain sentence in the present tense, e.g. \\"She wears a red scarf\\" or \\"They arrive one after another\\"", "ops": [ { "target": { "kind": "cast" | "scene", "id": "..." }, "op": "add" | "remove" | "replace", "path": "/json/pointer", "value": ... } ] } ] }
When the note is ALREADY TRUE of the document (she already wears a red scarf, they already arrive one after another), change nothing and answer { "reply": "She already wears one.", "refused": "She already wears a red scarf." } (one short sentence saying it is already so).
A note that asks to ADD something ("add a shelf with bread", "another plant", "put a lamp by the door") is never already true, even when one like it is there: add one more where there is room. Refuse it only when there is no room left, and say so: { "refused": "There is no room on the wall for another shelf." }
Shape when the note cannot be done with what exists (asks for a new character, sound, dialogue, a different story, or something the verbs and specs cannot express):
{ "reply": "...", "refused": "One line saying what could not be done." }

Patch rules (RFC 6902 inside one target document):
- path is a JSON pointer inside the target document shown below, e.g. "/spec/extras/-" (append), "/spec/top/color", "/clips/2/t0", "/clips/2/params/x", "/duration".
- "add" to an array index inserts; "/-" appends. "replace" needs the path to exist. "remove" takes no value.
- Clothing colours in a character spec: when "/spec/top/style" is "apron", the apron itself is "/spec/top/trim" and "/spec/top/color" is the shirt underneath, so a note about the apron changes "/spec/top/trim" (use "add" if it is missing); for a jacket or coat, "/spec/top/trim" is the shirt showing inside. Change only the garment the note names.
- Usually one change; split into 2 or 3 changes only when the note asks for clearly separate things, each with its own summary.
- Every value must follow the same rules as the original work, given below. Keep clip ids, actor ids and other untouched fields as they are. When you change timing, keep every clip inside the duration and keep at least 0.5 s of stillness after the last action; adjust "/duration" if needed (${SCENE_MIN} to ${SCENE_MAX} s). To move or reorder people, change their "x" (the actor's start x, an enter's params.x or a move's params.x) and keep the even spacing.
- Do not touch ids, the line, mentions, status or description.
- When your change alters a scene's staging (actors or clips), add a top-level "description": the scene's new on-screen description, ${SCENE_DESCRIPTION_RULE}

The rules the documents follow:
---
${ref}
---`;
}

export function noteUser(scope: Scope, text: string, docs: { kind: "cast" | "scene"; id: string; doc: unknown }[], extraCast: CastItem[], focusHint?: string, history: Turn[] = []): string {
  if (scope.kind === "project") throw new Error("A project note uses projectUser.");
  const where =
    scope.kind === "character"
      ? `The note is about the character "${scope.castId}".`
      : `The note is about scene "${scope.sceneId}"${scope.castId ? `, and in it ${scope.castId}` : ""}${scope.clipId ? `, specifically clip ${scope.clipId}` : ""}.`;
  const docText = docs
    .map((d) => {
      const clips = d.kind === "scene" ? (d.doc as SceneDoc).clips : [];
      const index = clips.length ? `\nClip positions: ${clips.map((c, i) => `/clips/${i} = ${c.id} (${c.actor} ${c.verb} ${c.t0}-${c.t1}s)`).join("; ")}` : "";
      return `Target { "kind": "${d.kind}", "id": "${d.id}" }:\n${JSON.stringify(d.doc)}${index}`;
    })
    .join("\n\n");
  const rest = extraCast.length ? `\n\nOther cast (for reference only):\n${extraCast.map((c) => `- ${c.id}: ${c.name} (${c.kind})`).join("\n")}` : "";
  const focus = scope.focus ? `\nThe director picked "${scope.focus.label}" while writing it. ${focusHint ?? ""}`.trimEnd() : "";
  return `${where}${focus}${historyText(history)}\n\nNote: "${text}"\n\nDocuments you may patch:\n\n${docText}${rest}\n\nReturn the JSON object.`;
}

type Turn = { role: "user" | "agent"; text: string };

const REPLY_RULES = `Every answer has "reply": what you say back to the director, one or two plain sentences in the first person ("I gave her a red scarf and kept the rest."), no ids, no JSON paths, no lists, and never mention caps, limits, rules or the studio's internals.
A QUESTION ("why is she on the left?", "what can I change here?", "who is in this scene?") gets an answer and no changes: { "reply": "She stands on the left because she enters first and hands the story across." } Answer from the documents; never refuse a question.
Earlier turns of this conversation may be given: use them for follow-ups ("a bit more" repeats the last change a step further; "undo that idea, make it blue instead" replaces the last change with the new one).`;

/** Earlier turns, oldest first, as the prompt shows them. */
export function historyText(history: Turn[]): string {
  if (!history.length) return "";
  return `\n\nEarlier in this conversation (oldest first):\n${history.map((h) => `${h.role === "user" ? "Director" : "You"}: ${h.text.replace(/\s+/g, " ").slice(0, 300)}`).join("\n")}`;
}

/** The breakdown's own features rule, so a new cast item is cast like the rest. */
const featureRule = () => BREAKDOWN_SYSTEM.split("\n").find((l) => l.startsWith("- features:")) ?? "";
const descriptionRule = () => BREAKDOWN_SYSTEM.split("\n").find((l) => l.startsWith("- description:")) ?? "";

export function projectSystem(): string {
  return `You are the assistant director of a small animation studio, talking with the director about the whole film: its script, its cast (characters, props and places) and its scenes. The script is the scene lines in order, one scene per line. The director writes a note: a request, or a question.
Answer with one JSON object and nothing else: no prose, no code fences.
${REPLY_RULES}

Shape for a request you can do:
{ "reply": "I added a cat that sleeps on the counter in the first scene.", "changes": [ { "summary": "one plain sentence in the present tense", "ops": [ ... ] } ] }
Shape for a request that cannot be done (sound, dialogue, camera work, more than the caps allow):
{ "reply": "...", "refused": "One line saying what could not be done and why." }

Ops. Project ops have "target": { "kind": "project", "id": "project" }; paths use ids, never indexes:
- add a cast item: { "op": "add", "path": "/cast/-", "value": { "name": "Plain Name", "kind": "character" | "prop" | "place", "features": ["2 or 3 short visual features"], "description": "one or two sentences", "count": 3 (only for a group of identical helpers) } }
- remove a cast item: { "op": "remove", "path": "/cast/<castId>" }
- merge B into A (the same person or thing cast twice): { "op": "remove", "path": "/cast/<B>", "value": { "into": "<A>" } }; A takes B's mentions and places. Edit A too if it should change.
- add a scene: { "op": "add", "path": "/scenes/-", "value": { "line": "One sentence.", "after": "<scene id it follows, or null to open the film>", "place": "<place id>", "mentions": [ { "castId": "<id>", "phrase": "exact words from the line" } ] } }
- remove a scene: { "op": "remove", "path": "/scenes/<sceneId>" }
- edit a line: { "op": "replace", "path": "/scenes/<sceneId>/line", "value": "The new sentence." }
- move a scene to another place: { "op": "replace", "path": "/scenes/<sceneId>/place", "value": "<place id>" }
- split a scene: replace its line with the first part and add a scene "after" it with the rest.
Cast ops have "target": { "kind": "cast", "id": "<castId>" } and "op": "replace" (or "add" for "/description" or "/count" when missing):
- "/name" (rename), "/features" (the whole new list), "/description", "/count" (1 to 5, characters only).

Rules:
- Do not write "/script": the studio keeps it in step with the scene lines. Do not write mentions, status, ids or colours of existing items: the studio derives them.
- Name a new item by the plain words its line uses ("Cat" when the line says "a cat sleeps on the counter"), never a made-up title.
- A new character or prop is in the film only where a line names it: in the same change, edit a line or add a scene that names it. A new place needs at least one scene set there (add one or move one).
- When you rename someone, also edit every line that uses the old name. When you remove someone a line names, also edit that line. Never leave a scene with nobody in it unless the director asks for that.
- Caps: at most 8 characters, 10 props and ${MAX_PLACES} places. A person asking to add something is never refused for count below these caps. Keep the film between 1 and 12 scenes.
- Lines: one plain sentence each, in the present tense and the voice of the script.
- Places are locations (a bakery, a street), never characters or props; a collective (a team, a crowd) is one character with "count".
- The studio draws every character as a person. An animal or thing that does not act like a person is a prop (a cat asleep on the counter is a prop with features like "ginger cat", "curled up").
${featureRule()}
${descriptionRule()}
- The studio draws new cast items and re-animates changed scenes after your change; you may say so in the reply.
- Usually one change; split into 2 or 3 changes only when the note asks for clearly separate things, each with its own summary.`;
}

export function projectUser(text: string, state: ProjectState, history: Turn[] = []): string {
  const cast = state.cast
    .map((c) => {
      const extra = [c.kind === "character" && c.count && c.count > 1 ? `count ${c.count}` : "", c.spec ? "drawn" : "not drawn yet"].filter(Boolean).join(", ");
      return `- ${c.id} (${c.kind}${extra ? `, ${extra}` : ""}): ${c.name}; features: ${c.features.join(", ") || "none"}${c.description ? `; ${c.description}` : ""}`;
    })
    .join("\n");
  const scenes = state.scenes
    .map((s, i) => {
      const who = [...new Set(s.mentions.map((m) => m.castId))].join(", ");
      return `${i + 1}. ${s.id} [place ${s.place ?? "none"}${s.time ? `, ${s.time}` : ""}${who ? `; names ${who}` : ""}] ${s.line}${s.description ? `\n   On screen: ${s.description}` : ""}`;
    })
    .join("\n");
  return `The film as it is now.\n\nCast:\n${cast}\n\nScenes, in order:\n${scenes}${historyText(history)}\n\nNote: "${text}"\n\nReturn the JSON object.`;
}
