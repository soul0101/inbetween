/**
 * The motions a scene may use, with the words the interface and the prompts need.
 * Shape is frozen (MotionInfo). Durations are the natural lengths in the library.
 */
import { bipedMotions } from "./motions/biped";
import { propMotions } from "./motions/prop";
import type { MotionInfo } from "./spec";

const d = (id: string, lib: Record<string, { duration: number }> = bipedMotions) => Math.round(lib[id].duration * 100) / 100;

export const MOTION_CATALOG: MotionInfo[] = [
  { id: "idle", label: "waits", description: "Stands and breathes, shifts weight, blinks. The default between actions.", duration: d("idle"), loop: true, for: "character" },
  { id: "walk", label: "walks", description: "Walk cycle; use enter, move or exit to travel, stride and pace follow the clip length.", duration: d("walk"), loop: true, for: "character" },
  { id: "wave", label: "waves", description: "Raises the hand on the side it faces and waves three times, then lowers it.", duration: d("wave"), loop: false, for: "character" },
  { id: "point", label: "points", description: "Points out to the side it faces and holds, to draw attention to something.", duration: d("point"), loop: false, for: "character" },
  { id: "talk", label: "talks", description: "Talks with small hand gestures and nods; loops for the length of the clip.", duration: d("talk"), loop: true, for: "character" },
  { id: "nod", label: "nods", description: "Nods twice in agreement.", duration: d("nod"), loop: false, for: "character" },
  { id: "shrug", label: "shrugs", description: "Shrugs with open palms and raised brows: not sure, or no answer.", duration: d("shrug"), loop: false, for: "character" },
  { id: "clap", label: "claps", description: "Claps three times in front of the chest.", duration: d("clap"), loop: false, for: "character" },
  { id: "cheer", label: "cheers", description: "Dips, throws both arms up and pumps them once; for a win.", duration: d("cheer"), loop: false, for: "character" },
  { id: "jump", label: "jumps", description: "Crouches, jumps straight up and lands with a squash; for joy or surprise.", duration: d("jump"), loop: false, for: "character" },
  { id: "react", label: "reacts", description: "Startles: a quick dip, hands up, brows up, mouth open, then partly recovers.", duration: d("react"), loop: false, for: "character" },
  { id: "think", label: "thinks", description: "Folds the arms, tilts the head and looks up; holds while the clip lasts.", duration: d("think"), loop: false, for: "character" },
  { id: "lift", label: "lifts", description: "Crouches, picks something up and raises it overhead. A hold clip with at: overhead plays it.", duration: d("lift"), loop: false, for: "character" },
  { id: "carry", label: "carries", description: "Walks with both hands overhead holding a load. A move while holding overhead plays it.", duration: d("carry"), loop: true, for: "character" },
  { id: "give", label: "gives", description: "Reaches out and hands over what it holds. Use a give clip with { to }.", duration: d("give"), loop: false, for: "character" },
  { id: "take", label: "takes", description: "Reaches out, takes something and brings it in. Plays for the receiver of a give.", duration: d("take"), loop: false, for: "character" },
  { id: "present", label: "presents", description: "Sweeps an open palm out to the side, presenting something, and holds.", duration: d("present"), loop: false, for: "character" },
  { id: "press", label: "presses", description: "Reaches forward and down and presses a button or surface with a small snap, holds a beat, returns. Uses the free hand.", duration: d("press"), loop: false, for: "character" },
  { id: "write", label: "draws", description: "Draws or writes: quick small strokes in front of the chest, on a held pad or a nearby board; loops for the clip.", duration: d("write"), loop: true, for: "character" },
  { id: "type", label: "types", description: "Types: both hands tap at waist height, head down, as at a keyboard or desk; loops for the clip.", duration: d("type"), loop: true, for: "character" },
  { id: "putdown", label: "puts down", description: "Crouches and sets what it holds on the floor in front, then stands; the thing stays there. Pairs with lift.", duration: d("putdown"), loop: false, for: "character" },
  { id: "pop", label: "pops in", description: "Scales up from nothing with a small overshoot.", duration: d("pop", propMotions), loop: false, for: "prop" },
  { id: "drop", label: "drops in", description: "Falls from above, squashes on the floor and bounces once.", duration: d("drop", propMotions), loop: false, for: "prop" },
  { id: "slide", label: "slides in", description: "Slides in from the side, overshoots a little and settles.", duration: d("slide", propMotions), loop: false, for: "prop" },
  { id: "float", label: "floats", description: "Bobs gently up and down with a slight sway; loops.", duration: d("float", propMotions), loop: true, for: "prop" },
  { id: "pulse", label: "pulses", description: "Swells a little and settles, like a heartbeat; loops.", duration: d("pulse", propMotions), loop: true, for: "prop" },
  { id: "shake", label: "shakes", description: "Wobbles side to side and settles, for attention or a no.", duration: d("shake", propMotions), loop: false, for: "prop" },
  {
    id: "break",
    label: "breaks down",
    description: "Breaks down: rattles for a moment, slumps to a slight tilt with a small bounce, then puffs a little smoke from its top. Stays slumped for the rest of the scene. For a machine or thing that stops working.",
    duration: d("break", propMotions),
    loop: false,
    for: "prop",
  },
  { id: "spin", label: "spins", description: "Winds back, spins once and settles.", duration: d("spin", propMotions), loop: false, for: "prop" },
];
