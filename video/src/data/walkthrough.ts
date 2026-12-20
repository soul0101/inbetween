/**
 * Walkthrough steps (part 03). Everything is in SECONDS relative to the step's start, and in
 * SOURCE PIXELS of the recording (srcW x srcH, default 1440x900; the 1920x1200 recordings are mapped to that space).
 *
 * Each step is cut to the voice-over: its `dur` runs from 0.3 s before its first spoken word to the next step.
 *   1. `time`: the step-time -> clip-time map (see TimeKey). Between two keys the clip plays at a constant rate
 *      (kept within 0.8-1.25 so motion looks natural); two keys with the same clip time are a hold (<= 1.2 s);
 *      two keys at the same step time are a cut (only where the app itself changes page/scene, or onto an
 *      identical frame of another recording). After the last key the clip runs on at the last rate.
 *      Without `time` the clip simply plays from `recStart` at 1x.
 *      Use `stepAt(time, clipT)` to place anything at a clip moment.
 *   2. `cam`: the first key is the opening framing (WIDE = the whole window). A later key is ONE gentle push
 *      that starts at `at` and lasts `dur` s (>= 1.6), eased; the camera is still otherwise.
 *      x = source point to centre (clamped so the window stays inside the frame); y is implied: a push keeps the
 *      window's top edge fixed under the chapter title. z = zoom, <= 1.25.
 *      House rules: every step opens wide, at most one push per step, never zoom out inside a step, never push
 *      onto job/model/cost lists. Steps meet with a STEP_XFADE cross-dissolve (the outgoing step plays on
 *      underneath for that long past its `dur`, so its clip needs footage to dur + STEP_XFADE).
 *   3. `cursor` (only the soft highlight is drawn over recordings; the arrow is drawn on stills). Keys are
 *      arrival times; the highlight glides in over <= 0.7 s and fades out after the last key.
 *   4. `callouts` (2-4 words, anchored at a source pixel), timed to their spoken words, only while the camera is
 *      still, clear of the presenter box (screen x 30-226, y 760-1040) and the captions (y > 950, x 340-1580).
 * `stills` are the placeholders used while the recording is missing.
 */

export type CamKey = { at: number; x: number; y: number; z: number; dur?: number };
export type CursorKey = { at: number; x: number; y: number; click?: boolean };
export type Callout = { at: number; end: number; text: string; x: number; y: number; side: "left" | "right" | "above" | "below" };
/** Step time `at` shows clip time `clip` of `rec` (default: the step's rec). */
export type TimeKey = { at: number; clip: number; rec?: string };
export type Step = {
  id: string;
  /** Chapter title in the margin above the window; steps that share one keep it still across the dissolve. */
  title: string;
  dur: number;
  rec: string;
  recStart?: number;
  /** Step-time -> clip-time map (overrides recStart). */
  time?: TimeKey[];
  srcW?: number;
  srcH?: number;
  stills: { at: number; src: string }[];
  cam: CamKey[];
  cursor: CursorKey[];
  callouts: Callout[];
  /** Step 08: the finished film grows out of the export thumbnail. */
  film?: { at: number; end: number; from: { x: number; y: number; w: number; h: number }; srcAt: number };
  /** Stretches of the clip that were sped up when it was made (a muted mark in the window bar says so). */
  fast?: { at: number; end: number; label: string }[];
  /** Step 09: the savings overlay. */
  savings?: { at: number };
};

/** The step's time keys, filled in from recStart when the step has none. */
export const timeKeys = (s: Pick<Step, "rec" | "recStart" | "time">): Required<TimeKey>[] =>
  (s.time ?? [{ at: 0, clip: s.recStart ?? 0 }]).map((k) => ({ ...k, rec: k.rec ?? s.rec }));

/** Inverse of the time map, for authoring: the step time at which clip time `clip` (of `rec`) is on screen. */
export const stepAt = (time: TimeKey[], clip: number, rec?: string): number => {
  const k = time.filter((x) => !rec || !x.rec || x.rec === rec);
  for (let i = 0; i < k.length - 1; i++) {
    const a = k[i], b = k[i + 1];
    if (b.at > a.at && b.clip > a.clip && clip >= a.clip && clip <= b.clip) return a.at + ((clip - a.clip) * (b.at - a.at)) / (b.clip - a.clip);
  }
  const a = k[k.length - 2], b = k[k.length - 1];
  const rate = a && b.at > a.at ? (b.clip - a.clip) / (b.at - a.at) : 1;
  return b.at + (clip - b.clip) / rate;
};
const r2 = (x: number) => Math.round(x * 100) / 100;

const WIDE = (at: number): CamKey => ({ at, x: 720, y: 450, z: 1 });

/*
 * Real recordings (public/rec/, 1920x1200 = the app at 1440x900 CSS px, 4/3 DPR). Coordinates below are in that
 * 1440x900 space. Key moments are given in CLIP time; the voice lines in STEP time.
 */
export const STEP_XFADE = 0.4;

// 01 · "I paste in her story (5.66), five lines, and Nexus works out who's in it (8.74-10.6)."
// clip: empty editor 0-2.4 · script pasted 2.5 · Break down 3.9 · skeleton rows 4.5-7 · cast lands 7.35
// The window fades in under the intro card (0.7-2.0), so the first hold is mostly unseen; the second sits on the
// still-empty editor. Paste lands on "I paste", the cast on "who's in it".
const T1: TimeKey[] = [{ at: 0, clip: 0 }, { at: 2.0, clip: 0 }, { at: 3.3, clip: 1.04 }, { at: 4.4, clip: 1.04 }, { at: 5.66, clip: 2.48 }, { at: 9.6, clip: 7.35 }, { at: 10.9, clip: 8.65 }];

// 02 · "Then it draws everyone: Rosa (1.8), her neighbours (2.84), the bakery (3.6), even the bread (4.72).
//       This panel shows every job and the model Nexus picked for it (5.42-9.0). I never chose one."
// clip (02-draw-ramp: the drawing wait ramped to 6x): Draw cast 0.7 · 6x 1.0-5.47 · neighbours 2.2 · street 2.6 ·
// Rosa 3.1 · bakery 5.6-5.9 · then the full board + the Nexus job panel, still, to 9.93
// 1.2x through the drawing (Rosa lands on "Rosa", the bakery on "bakery"; the 6x ramp so plays at 7x and is labelled so);
// the still board then runs at 0.8x with two 1 s holds so it lasts (it does not move in the recording either).
const T2: TimeKey[] = [
  { at: 0, clip: 1.2 }, { at: 3.9, clip: 5.9 }, { at: 5.3, clip: 7.02 }, { at: 6.3, clip: 7.02 }, { at: 8.0, clip: 8.38 }, { at: 9.0, clip: 8.38 },
  { at: 10.9, clip: 9.9 },
];

// 03 · "And Rosa arrives already rigged. She can walk (3.66), wave, cheer, and she can look happy, worried or
//       properly shocked. Nobody placed a single bone (9.22-11.0). If I want a pose, I just grab her hand (13.66)
//       and move it. Same for the neighbours (16.0), all three of them."
// clip (03-rig-range): cast board 0-1.2 · Rosa opens 1.5 · Walk 2.3 · Wave 3.4 · Happy 3.7 · Cheer 4.6 ·
// Shrug+Worried 5.7 · React+Shocked 6.8 · Skeleton 7.9 (bones grow to ~9.8, screen test skipped 10.05) ·
// hand dragged 10.25-11.2 · foot 11.37-12.07 · Neighbours 12.4 · their Walk 13.1 · end 16.4
// One rate (0.82) lands Walk on "walk", the skeleton on "Nobody placed", the hand on "grab her hand", Neighbours on "neighbours".
const T3: TimeKey[] = [{ at: 0, clip: 0 }, { at: 0.85, clip: 0 }, { at: 17.96, clip: 14.03 }];
const s3 = (clip: number) => r2(stepAt(T3, clip));

// 04 · "I hit Animate (0.78), and under a minute after pasting (1.64-3.08), all five scenes are staged (3.6-5.4)."
// clip 04-animate (the live run): Animate clicked 1.3 · Scenes page, staging, from 1.4
// clip 04a-stage-ramp (the same run's staging wait, ramped to 6x): 6x 0.57-2.3 · scene 1 builds 2.4-4.1
// The cut from 04-animate to 04a is onto an identical frame (Scenes page, "0 of 5 animated").
const T4: TimeKey[] = [
  { at: 0, clip: 0.52, rec: "04-animate.mp4" }, { at: 1.2, clip: 1.72, rec: "04-animate.mp4" },
  { at: 1.2, clip: 0.2 }, { at: 5.82, clip: 4.82 },
];

// 05 · "And it's not a slideshow. The neighbours walk in (2.18-3.08), carry the new oven together (3.58-4.8),
//       and everybody cheers (5.24-6.3)."
// clip (04b-scenes-play): scene 1 0-1.2 · scene 3 plays 1.2 (neighbours walk in 1.5-3.5) · scene 4 from its 2 s mark
// 3.9 (they carry the oven in 4.5-7) · scene 5 7.1 (Rosa raises the bread 8.5, everyone cheers 9.5)
// Scene switches stay where the app switches; the one into scene 5 comes 2 s early in the clip (a scene switch either way).
const T5: TimeKey[] = [
  { at: 0, clip: 0 }, { at: 0.1, clip: 0 }, { at: 1.6, clip: 1.2 }, { at: 3.76, clip: 3.9 }, { at: 4.8, clip: 4.94 },
  { at: 4.8, clip: 7.5 }, { at: 6.76, clip: 9.46 },
];

// 06 · "Say I want Rosa in a red apron. I just ask (2.88). It's a tiny job, so Nexus hands it to a small, fast model
//       (6.44-7.8). And under two seconds (8.64-9.6), with under a tenth of a cent (10.1-12.1). And there's only one
//       Rosa, so she's red in every scene (14.3-16.4)."
// clip (05-note-apron): typing 1.5-3 · sent 3.5 · Rosa red 4.9 · reply + model line "deepseek… 1.5 s · $0.00083"
// (1097-1424, 761) · Appears-in thumbnails, all red (777-1043, 411-512) · job panel gone 10.8 · end 13.27
const T6: TimeKey[] = [
  { at: 0, clip: 0 }, { at: 2.9, clip: 3.5 }, { at: 4.65, clip: 4.9 }, { at: 11.9, clip: 10.7 }, { at: 12.3, clip: 11.02 },
  { at: 13.25, clip: 11.02 }, { at: 14.5, clip: 12.02 }, { at: 15.45, clip: 12.02 }, { at: 16.86, clip: 13.15 },
];

// 07 · "Or I pick the bookcase (1.18-1.96) and ask for bread shelves (2.22-3.3). Only that piece changes (3.82-4.6).
//       Nothing gets re-rolled."
// clip (06-note-shelves-ramp: typing and the job ramped to 3x): bookcase picked 0.4-1.17 · 3x 1.9-3.73 ·
// shelves swap 3.9-4.1 (bread shelves at 900-1048, 265-435)
const T7: TimeKey[] = [{ at: 0, clip: 0 }, { at: 0.5, clip: 0 }, { at: 7.56, clip: 7.06 }];

// 08 · "Export (0.3), and it's a real video file, ready to post."
// clip (07-export): scene 5 0-1.2 · export page 1.5 (video thumbnail 244-724, 72-342) · Download ~3
const T8: TimeKey[] = [{ at: 0, clip: 1.0 }];

// 09 · "The whole film: 15 jobs, 9 cents (0.3-3.6). On Claude Opus alone, about $1.30 (4.26-6.9)."
// clip (08-ledger): call sheet clicked ~1.4, open and still from 1.7 (dialog x 6-491, y 30-855)
const T9: TimeKey[] = [{ at: 0, clip: 0.7 }];

export const STEPS: Step[] = [
  {
    id: "01 breakdown",
    title: "Paste a script",
    dur: 10.48,
    rec: "01-breakdown.mp4",
    time: T1,
    stills: [{ at: 0, src: "shots/review2-empty.png" }, { at: 6.8, src: "shots/live6-01-breakdown.png" }],
    // wide while the script goes in and Break down is clicked; one gentle push onto script + cast as it lands
    cam: [WIDE(0), { at: 7.9, x: 650, y: 420, z: 1.2, dur: 1.7 }],
    // the editor is still until the paste: the highlight clicks into it (caret appears ~1.4 in the clip), then pastes
    cursor: [
      { at: 3.4, x: 620, y: 330 }, { at: r2(stepAt(T1, 1.4)), x: 620, y: 330, click: true },
      { at: r2(stepAt(T1, 2.4)), x: 700, y: 420 },
      { at: r2(stepAt(T1, 3.6)), x: 1005, y: 25 },
      { at: r2(stepAt(T1, 3.9)), x: 1005, y: 25, click: true },
    ],
    callouts: [{ at: 9.7, end: 10.9, text: "Cast, found by Nexus", x: 1000, y: 120, side: "right" }],
  },
  {
    id: "02 draw",
    title: "The cast, drawn",
    dur: 10.44,
    rec: "02-draw-ramp.mp4",
    time: T2,
    stills: [{ at: 0, src: "shots/live6-01-breakdown.png" }, { at: 1.7, src: "shots/live6-04-drawn.png" }],
    // wide the whole time: the drawings land one by one, then the full board and its job panel hold
    cam: [WIDE(0)],
    cursor: [],
    // on "This panel shows every job and the model Nexus picked for it"
    callouts: [{ at: 5.5, end: 9.0, text: "Every job, its model", x: 843, y: 700, side: "right" }],
    fast: [{ at: 0, end: r2(stepAt(T2, 5.47)), label: "7× speed" }],
  },
  {
    id: "03 rig",
    title: "Rigged on arrival",
    dur: 17.56,
    rec: "03-rig-range.mp4",
    time: T3,
    stills: [{ at: 0, src: "shots/ui-shots-9-character-skeleton-feel.png" }],
    // wide: the chips she is driven by stay readable, and nothing sits under the subtitles
    cam: [WIDE(0)],
    cursor: [
      { at: 1.1, x: 700, y: 560 }, { at: s3(1.3), x: 925, y: 383 }, { at: s3(1.5), x: 925, y: 383, click: true },
      { at: s3(2.3), x: 377, y: 823, click: true },
      { at: s3(3.4), x: 428, y: 823, click: true },
      { at: s3(3.7), x: 455, y: 856, click: true },
      { at: s3(4.6), x: 718, y: 823, click: true },
      { at: s3(5.7), x: 655, y: 856, click: true },
      { at: s3(6.8), x: 560, y: 823, click: true },
      { at: s3(7.9), x: 356, y: 100, click: true },
      { at: s3(10.25), x: 564, y: 381, click: true },
      { at: s3(11.2), x: 664, y: 271 },
      { at: s3(11.37), x: 474, y: 638, click: true },
      { at: s3(12.07), x: 414, y: 593 },
      { at: s3(12.4), x: 77, y: 302, click: true },
      { at: s3(13.1), x: 377, y: 823, click: true },
    ],
    callouts: [],
  },
  {
    id: "04 animate",
    title: "Five scenes, animated",
    dur: 5.42,
    rec: "04a-stage-ramp.mp4",
    time: T4,
    stills: [{ at: 0, src: "shots/live6-04-drawn.png" }, { at: 1.2, src: "shots/live6-05-scenes.png" }],
    cam: [WIDE(0)],
    cursor: [{ at: 0.45, x: 1006, y: 25 }, { at: r2(stepAt(T4, 1.3, "04-animate.mp4")), x: 1006, y: 25, click: true }],
    callouts: [],
    fast: [{ at: r2(stepAt(T4, 0.57, "04a-stage-ramp.mp4")), end: r2(stepAt(T4, 2.3, "04a-stage-ramp.mp4")), label: "6× speed" }],
  },
  {
    id: "04 scenes",
    title: "Five scenes, animated",
    dur: 6.36,
    rec: "04b-scenes-play.mp4",
    time: T5,
    stills: [{ at: 0, src: "shots/live6-06-scene4.png" }],
    // one slow push onto the stage: the film is the hero here
    cam: [WIDE(0), { at: 0.4, x: 652, y: 360, z: 1.2, dur: 2.0 }],
    cursor: [
      { at: 1.3, x: 145, y: 321 }, { at: 1.6, x: 145, y: 321, click: true },
      { at: 3.76, x: 145, y: 357, click: true }, { at: 4.8, x: 145, y: 391, click: true },
    ],
    callouts: [],
  },
  {
    id: "05 note: apron",
    title: "Change it with a sentence",
    dur: 16.46,
    rec: "05-note-apron.mp4",
    time: T6,
    stills: [{ at: 0, src: "shots/live6-o1-apron.png" }],
    // wide while the note is typed; a slight lean-in that lands as Rosa turns red, then still for the callouts
    cam: [WIDE(0), { at: 3.0, x: 700, y: 450, z: 1.12, dur: 1.7 }],
    cursor: [{ at: r2(stepAt(T6, 1.25)), x: 1150, y: 760 }, { at: r2(stepAt(T6, 1.5)), x: 1245, y: 818, click: true }],
    callouts: [
      { at: 6.3, end: 8.1, text: "Small, fast model", x: 1200, y: 761, side: "above" },
      { at: 8.6, end: 12.1, text: "Done in 1.5 s", x: 1372, y: 761, side: "above" },
      { at: 14.2, end: 16.8, text: "Red in every scene", x: 1043, y: 460, side: "right" },
    ],
  },
  {
    id: "06 note: shelves",
    title: "Change it with a sentence",
    dur: 7.16,
    rec: "06-note-shelves-ramp.mp4",
    time: T7,
    stills: [{ at: 0, src: "shots/live6-o4-shelves.png" }],
    // wide while the bookcase is picked; one gentle push onto the stage before the shelves swap
    cam: [WIDE(0), { at: 2.5, x: 650, y: 400, z: 1.2, dur: 1.6 }],
    cursor: [],
    callouts: [
      { at: 1.15, end: 2.4, text: "The bookcase", x: 1048, y: 330, side: "right" },
      { at: 4.6, end: 7.5, text: "Only the shelves", x: 1048, y: 330, side: "right" },
    ],
    fast: [{ at: r2(stepAt(T7, 1.9)), end: r2(stepAt(T7, 3.73)), label: "3× speed" }],
  },
  {
    id: "07 export",
    title: "Export the film",
    dur: 3.28,
    rec: "07-export.mp4",
    time: T8,
    stills: [{ at: 0, src: "shots/live6-o5-dusk.png" }, { at: 0.5, src: "shots/live6-07-export.png" }],
    // wide; the finished film grows out of the export thumbnail and stays full frame through the dissolve
    cam: [WIDE(0)],
    cursor: [],
    callouts: [],
    // the film's last scene: everyone cheering
    film: { at: 1.1, end: 5.0, from: { x: 244, y: 72, w: 480, h: 270 }, srcAt: 28.0 },
  },
  {
    id: "08 ledger",
    title: "Every call, receipted",
    dur: 7.74,
    rec: "08-ledger.mp4",
    time: T9,
    stills: [{ at: 0, src: "shots/live6-08-export2.png" }],
    // wide as the call sheet opens; the savings overlay then lands over it
    cam: [WIDE(0)],
    cursor: [{ at: 0.35, x: 120, y: 860 }, { at: 0.7, x: 110, y: 874, click: true }],
    callouts: [],
    savings: { at: 1.3 },
  },
];

export const STEP_STARTS = STEPS.reduce<number[]>((acc, s, i) => [...acc, i === 0 ? 0 : acc[i - 1] + STEPS[i - 1].dur], []);
