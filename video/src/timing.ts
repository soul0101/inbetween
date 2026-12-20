/**
 * THE timing file. Every beat of the script, in seconds, relative to the start of its part.
 * To retime to the recorded voice: move a part's `dur` or a beat's seconds here; the parts and the
 * subtitles (src/data/subtitles.json, which name a part and give part-relative times) follow.
 */
import { FPS } from "./lib/anim";

/**
 * Each part's take (public/me/<part>.webm/.wav) is cut at TAKE_TRIM seconds: part time = take time - TAKE_TRIM.
 * The voice is the master clock; scripts/align-cues.py uses the same trims to write src/data/subtitles.json.
 */
export const TAKE_TRIM = { pain: 1.0, product: 0.55, build: 0.6, nexus: 0.5, walkthrough: 0, feature: 0.6 } as const;
/** Part time where each take's speech ends (the voice fades out just after, so breaths/clicks after it are not heard). */
export const SPEECH_END = { pain: 26.55, product: 11.11, build: 31.0, nexus: 11.1, walkthrough: 84.3, feature: 29.1 } as const;

const DURS = { pain: 28.3, product: 11.7, build: 31.6, nexus: 11.7, walkthrough: 84.9, feature: 31.6 } as const;
const ORDER = ["pain", "product", "build", "nexus", "walkthrough", "feature"] as const;
export const PARTS = ORDER.reduce(
  (acc, id, i) => {
    const prev = i ? acc[ORDER[i - 1]] : null;
    acc[id] = { start: prev ? Math.round((prev.start + prev.dur) * 100) / 100 : 0, dur: DURS[id] };
    return acc;
  },
  {} as Record<(typeof ORDER)[number], { start: number; dur: number }>,
);
export type PartId = keyof typeof PARTS;

export const TOTAL_SECONDS = PARTS.feature.start + PARTS.feature.dur;
export const TOTAL_FRAMES = Math.round(TOTAL_SECONDS * FPS);
/** Absolute seconds of a part-relative time. */
export const abs = (part: PartId, t: number) => PARTS[part].start + t;

/** Beat start times (seconds, part-relative), on the words they illustrate (src/data/subtitles.json has every word). */
export const BEATS = {
  pain: {
    timeline: 0, // "Animation is slow, expensive and skilled work." (presenter host; the paper world assembles behind him)
    rig: 3.3, // "Rigging one character takes a day." (3.48)
    price: 6.0, // "And a one-minute explainer from a studio costs thousands." (6.18)
    ai: 10.5, // "AI video looks like a shortcut ..." (10.66)
    between: 20.2, // "Small teams ... stuck in between." (20.34)
    title: 25.6, // INBETWEEN lands on "So, I built Inbetween." (built 25.84, Inbetween 26.12); Rosa steps in beside it
    end: 28.3,
  },
  /** The product in one breath: the finished film, then it pulls apart into its layers. */
  product: {
    film: 0, // "You paste a script and a team of models make the parts of a film." (0.32)
    layers: 2.4, // "the parts of a film" (2.55): the frame pulls apart into its layers
    change: 9.0, // "and every piece can be changed with a sentence." (every 9.09)
    end: 11.7,
  },
  /** How I built it, through Nexus (src/parts/Part2Build.tsx). */
  build: {
    terminal: 0, // "I built it in Claude Code, through Fireworks Nexus." (0.32)
    org: 3.1, // "Open plus closed: one orchestrator, 53 agents." (3.22)
    auto: 12.8, // "Then Nexus Auto went further." (13.22); DeepSeek lane on "DeepSeek" (17.82)
    eightyEight: 16.0, // "It sent 88 routine turns" (88 at 16.02): the kinetic number
    dash: 20.85, // "Here's the receipt from my Nexus dashboard." (21.0)
    saved: 23.72, // "$54 saved in two days."
    spent: 26.6, // "$3 spent, against an estimated $57 on Claude Opus." ($57 at 29.24)
    end: 31.6,
  },
  /** Two ledgers, one shape: the film's jobs through Nexus. */
  nexus: {
    script: 0, // "That gave me the design." build ledger (left) and Rosa's script (right)
    split: 1.45, // "A film has many small jobs." (1.58)
    hub: 1.7, // the Nexus hub appears
    route: 6.85, // "Each is a call to Nexus, and Nexus picks the best model." (6.98)
    compare: 99, // (not spoken in the take: the Opus comparison lives only at the walkthrough's end)
    layers: 11.7, // end of the ledger
  },
  /** Walkthrough step starts live in src/data/walkthrough.ts (each step has its own duration). */
  /** Nexus Auto, in the build and in the app. No dollar figures here: the build's $ were given in part 02. */
  feature: {
    chart: 0, // "My favorite feature about Fireworks Nexus is Auto." -> "Nexus Auto" (Auto 2.92)
    agent: 5.9, // "not in my coding agent" (coding 6.32): the coding agent's model line, "auto"
    app: 7.5, // "and not in my app." (app 7.88): Inbetween's model line, "auto"
    chartIn: 8.35, // "While Opus was building the animation engine," (8.52): the dashboard's spend chart
    auto: 12.25, // "Auto noticed 88 of my turns were routine" (88 at 12.4): the turn count runs up
    inside: 16.75, // "Inside Inbetween, it does the same thing, job by job." (16.9): the "Stage a scene" card
    rows: 19.2, // "job by job" -> the five staging jobs run; DeepSeek (21.7) / GLM (23.0) chips land as said
    endcard: 26.15, // "It just picks the right model, every single time." (26.24): the end card assembles
    end: 31.6,
  },
} as const;

export const f = (s: number) => Math.round(s * FPS);
