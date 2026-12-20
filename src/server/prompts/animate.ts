import { MOTION_CATALOG } from "@/engine";
import type { CastItem, SceneDoc } from "@/studio/contract";
import { ACTS, FRONT_MAX, PROP_ACTS, spacingFor } from "../blocking";
import { SCENE_DESCRIPTION_RULE } from "../describe";
import { EMOTIONS } from "../faces";
import { actingCast, isProp } from "../kinds";
import { CAPTION_MAX, KEY_HOLD, MIN_GAP, SCENE_MAX, SCENE_MIN, characterMotions, propMotions, walkSeconds } from "../validate";

/** Read at call time: the catalog grows while the app runs. */
function catalogLines(ids?: readonly string[]): string {
  const allowed = new Set(ids ?? [...characterMotions(), ...propMotions()]);
  return MOTION_CATALOG.filter((m) => allowed.has(m.id))
    .map((m) => `- "${m.id}" (${m.for}, ${m.loop ? `loops every ${m.duration}s` : `about ${m.duration}s`}): ${m.description}`)
    .join("\n");
}

/** The animation department writes a blocking; code turns it into clips (see ../blocking.ts). */
export function animateSystem(): string {
  const charActs = ACTS.filter((a) => !["give", "lift", "pick-up", "putdown", "press", "write", "type", "emote", "exit"].includes(a));
  return `You are the animation director of a small animation studio. You direct one short scene of a silent explainer film. You decide WHO is on stage, in what ORDER from left to right, and WHAT each one does, beat by beat; the studio's stage manager turns that into exact positions, walks and timings, and the engine animates the bodies.
Answer with one JSON object and nothing else: no prose, no code fences.

Shape:
{
  "start": ["actor ids on stage when the scene opens, left to right"],
  "holding": { "actor id": "prop cast id in that character's hand at the start" },
  "beats": [
    { "kind": "set-up" | "action" | "reaction" | "hold",
      "seconds": 1-3,
      "lineup": ["every actor id on stage in this beat, left to right"],
      "acts": [ { "who": "actor id", "does": "...", "to": "actor id (optional)", "prop": "prop id (for lift, pick-up, press, write, type)", "emotion": "(for emote)", "face": "optional face while acting" } ] }
  ],
  "caption": "only when the line is longer than ${CAPTION_MAX} characters: a shorter plain sentence with the same meaning, articles and verbs kept (not telegraphic). Otherwise leave it out: the line itself is the caption.",
  "description": "what happens on screen in your blocking, ${SCENE_DESCRIPTION_RULE.replace(/"/g, "\\\"")}"
}

Actor ids: a character's cast id; a character with count N is N actors "<id>-1" ... "<id>-N" (or the cast id alone to mean all of them). A prop that stands on the floor is an actor too (its cast id) and takes a place in the lineup; a prop in someone's hand is not in the lineup.

Beats: 2 to 4 beats, in order: "set-up" (the situation), "action" (the line happens), "reaction" (the others respond), "hold" (the final picture, no acts, about 0.8 s). The whole scene lasts ${SCENE_MIN} to ${SCENE_MAX} seconds, so aim for about 6 s of beats in all: a beat lasts about as long as its main act (1.2 to 2 s), and every beat shows a different picture.
Lineup: the stage manager spaces the lineup evenly, centred (about ${spacingFor(2)} px apart for two, ${spacingFor(4)} for four). Someone who appears in a lineup and was not on stage walks in from the side with nobody in the way, so put an arrival at one END of the lineup; change the order to make people cross or swap places; "exit" walks someone off. Put the character the beat is about in the middle when you can.

What a character can do ("does"):
${catalogLines(charActs)}
- "give" { "to" }: hands what it holds to another character, who takes it. The giver steps in to reach.
- "lift" { "prop" }: lifts a floor prop overhead (several characters lifting the same prop carry it together, low in front; a later lineup that moves them carries it there). Without a floor prop: raises what it holds overhead.
- "pick-up" { "prop" }: picks up a floor prop in one hand.
- "putdown": sets down what it holds (or carries) on the floor in front; it stays there.
- "press" { "prop" }: presses a button or surface; with "prop" set to a standing prop the character steps up to it first. Uses the free hand.
- "write" { "prop" }: draws or writes, on what it holds or at a standing prop such as a board (steps up to it). Loops for the beat.
- "type" { "prop" }: types at a desk or laptop (steps up to it). Loops for the beat.
A character holding something still gestures with the free hand: no need to put it down first.
- "emote" { "emotion": ${EMOTIONS.map((e) => `"${e}"`).join(" | ")} }: a quick reaction with that face.
Faces: every motion already shows a fitting face, and characters who are not acting look at whoever is. Add "face" (one of ${EMOTIONS.map((e) => `"${e}"`).join(" | ")}) to an act only when the story needs a different feeling: worried when something is missing or late, determined when someone works against time, proud when the finished thing is shown, sad, shocked, warm, happy, thinking.
- "exit": walks off stage.
"to" turns the character toward that actor first: use it with point, present, wave, talk, nod and give.
What a floor prop can do: ${PROP_ACTS.map((m) => `"${m}"`).join(", ")}, and "pop", "drop" or "slide" as the way it arrives.

Direction:
- Act out the line LITERALLY, using the motion that names the verb when there is one: draws, sketches or writes = "write"; presses, taps or launches = "press"; types, codes or builds software = "type"; puts down = "putdown"; hands over = "give"; shows or pitches = "present"; directs or assigns = "point" at each one in turn; decides or plans = "think" then "point"; a group makes something happen = they arrive, "lift" it together, then the lineup moves them; done or ready = "cheer" or "clap"; a problem = "shrug".
- Every object the line names is used on screen: held and presented, given, lifted, pressed, drawn on, typed at, or (a floor prop) it pulses or spins. An object nobody touches is not staged.
- Every character on stage does something in EVERY beat except the hold, even if only a reaction ("nod" to agree, "react" to a surprise, "think", "clap", "cheer"). The one the beat is about does the main act; the others react to it with "to" set to that character.
- The beats must look different from each other: never the same act twice in a row for the same character.
- One focal point per beat: one main act, the others quieter.
- Props: a prop someone uses or hands over is already in their hand at the start ("holding"), unless the line is about picking it up.
- Continuity: characters already seen in earlier lines of the script start on stage ("start"). A character or group the script names for the FIRST time in this line arrives: leave them out of "start" and put them in the first beat's lineup, so they walk in (a group one after another). Do not stage a crowd: only who the line needs, plus at most one onlooker. Above ${FRONT_MAX} people on stage, members of a group stand in a second row behind, in the gaps (the stage manager does that).
- A group that "makes" or "moves" something: give them something to do together with a floor prop of the cast (lift it and carry it to a new place), or with the character they help (surround them, point, present, clap).
- Never add idle or walk acts; standing and breathing play by themselves. Use "talk" only when the line has someone speaking, telling, asking, explaining or pitching: the caption is narration, so otherwise mouths stay closed.
- Who only watches in a busy scene may be moved by the stage manager to the foreground (large, in a bottom corner); never the character the line is about.`;
}

/** The clip-level rules a scene document follows (for notes, which patch the clips directly). */
export function sceneDocRules(): string {
  const pxPerSec = Math.round(800 / walkSeconds(800));
  return `A scene document is played by the engine:
{ "duration": ${SCENE_MIN}-${SCENE_MAX} (seconds), "actors": [ { "id", "rig": cast id, "x": start x (absent if the actor enters), "facing": 1 | -1, "prop": prop cast id held at the start, "hand"?: "L" | "R", "row"?: "back" (a smaller figure behind, in a crowd) | "fore" (a watcher drawn large in a bottom corner, cropped at the chest) }, "place"?: place cast id, "time"?: "morning" | "day" | "golden" | "dusk" | "night" (this scene only) } ], "clips": [ { "id", "actor", "verb", "t0", "t1", "params" } ], "caption": { "text", "position" }, "camera": [] }

Stage: 1920 wide, x 0 is the left edge; everyone stands on the floor, so never give y. A character is about 540 px tall and 130 px wide on stage. The cast stands on evenly spaced places centred on the stage: one person at x 960, two about ${spacingFor(2)} px apart (790 and 1130), three about ${spacingFor(3)} apart, four about ${spacingFor(4)} apart; never closer than ${MIN_GAP} px where they end up (except characters carrying one thing together), and between x 160 and 1760. Facing 1 looks right, -1 looks left. To move someone to the right, swap places with whoever stands there or move them to the next free place on the right.

Verbs and params:
- enter { "from": "left" | "right", "x": where it stops }: a character walks in from off stage, from the side nearer to x. A prop enters with { "style": "pop" | "drop" | "slide" | "fade", "x" }.
- exit { "to": "left" | "right" }: walks off stage (a prop: { "style": "pop" | "fade" | "slide" }).
- move { "x": target }: walks to x. A character holding something overhead walks as a carry.
- face { "dir": "left" | "right" }: turns around (0.4 s).
- do { "motion": id, "speed"?: 0.5-2, "hand"?: "L" | "R" }: plays a motion from the catalog below; a character holding something gestures with the free hand by itself. Use the motion that names the verb: "write" to draw, "press" to press, "type" to type, "putdown" to set down what it holds.
- hold { "prop": prop cast id or prop actor id, or null to let go; "at"?: "hand" | "chest" | "overhead" }: picks up or puts down a prop; several characters holding the same prop actor "overhead" carry it together.
- give { "to": actor id }: hands the held prop to another character, who takes it (about 1.4 s).
- emote { "emotion": ${EMOTIONS.map((e) => `"${e}"`).join(" | ")} }: sets the character's face from t0 until the next emote (keep it short, about 0.3 s).
- set { "x"?, "facing"?, "prop"? }: instant change at t0 (t1 = t0).
- wait {}: nothing.

Motion catalog (use only these ids):
${catalogLines()}

Timing: a natural walk covers about ${pxPerSec} px per second; never walk faster than twice that. Actors enter from x -140 (left) or 2060 (right). One walk at a time per actor. Each clip's t0 < t1 and t1 <= duration. To make arrivals one after another, start each "enter" 0.3 to 0.6 s after the previous one; to make them faster, shorten each walk (not below half its length). After the last action keep at least ${KEY_HOLD} s of stillness; adjust "duration" if needed. Every character on stage keeps doing something: nobody stands idle for more than about 1.5 s. Leave "camera" empty: the engine frames the shot.`;
}

export function animateUser(scene: SceneDoc, cast: CastItem[], script: string, index: number, total: number): string {
  const place = cast.find((c) => c.id === scene.place && c.kind === "place");
  const castLines = actingCast(cast)
    .map((c) => {
      const bits = [`id "${c.id}"`, c.kind, c.name, c.features.join(", ")];
      if (c.kind === "character" && (c.count ?? 1) > 1) bits.push(`count ${c.count}: actors ${Array.from({ length: c.count! }, (_, i) => `"${c.id}-${i + 1}"`).join(", ")}`);
      if (isProp(c) && c.spec) bits.push(c.spec.grip ? "held in a hand (use holding / give / present)" : "stands on the floor (an actor in the lineup; press, write or type at it, lift it, or it pulses)");
      return `- ${bits.filter(Boolean).join("; ")}`;
    })
    .join("\n");
  const named = scene.mentions.map((m) => `"${scene.line.slice(m.start, m.end)}" = ${m.castId}`).join(", ");
  const main = scene.mentions.map((m) => cast.find((c) => c.id === m.castId)).find((c) => c?.kind === "character");
  return [
    `Script:\n${script}`,
    `Cast:\n${castLines}`,
    `Scene ${index + 1} of ${total}. Its line: "${scene.line}"`,
    named ? `The line names: ${named}` : "",
    place ? `The scene is set in: ${place.name}${place.features.length ? ` (${place.features.join(", ")})` : ""}${scene.time ? `, ${scene.time}` : ""}.` : "",
    scene.line.length > CAPTION_MAX ? `The line is ${scene.line.length} characters: give a "caption", a plain sentence of at most ${CAPTION_MAX} characters.` : "",
    index === 0
      ? `This is the opening scene: it opens with ${main ? `${main.id}` : "the main character"} already on stage (in "start"), so the first frame is not empty.`
      : index === total - 1
        ? "This is the final scene: end on the payoff of the film, matching the line: the finished thing presented or lifted overhead, the others reacting (clap or cheer), then a hold."
        : "",
    "Return the JSON object.",
  ]
    .filter(Boolean)
    .join("\n\n");
}
