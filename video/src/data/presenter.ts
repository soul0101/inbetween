/**
 * The presenter schedule: ABSOLUTE seconds. Each cue starts a move to `mode` at `at` that lasts `dur`
 * (default 1.0 s), eased inOut. Modes are defined in src/lib/layout.ts.
 *
 * Rules the times follow (check them again if src/timing.ts or src/data/subtitles.json move):
 *  - moves start in the gaps between caption cues, never mid-sentence;
 *  - a move never crosses a part boundary while the presenter is visible on both sides (the takes change
 *    there), so moves that meet a new part start exactly at the part's first frame;
 *  - in the walkthrough the presenter holds still (no move during a camera push).
 */
import type { Cue } from "../lib/layout";
import { PARTS, PartId } from "../timing";

const at = (part: PartId, t: number) => Math.round((PARTS[part].start + t) * 100) / 100;

export const PRESENTER: Cue[] = [
  // pain: "Animation is slow, expensive and skilled work." to camera
  { at: 0, mode: "host" },
  // the pain visuals beside the presenter, from the gap before "Rigging one character takes a day." (3.48)
  { at: at("pain", 3.28), mode: "split" },
  // after "So, I built Inbetween." the presenter steps out; the product film plays full frame (voice over)
  { at: at("pain", 27.4), mode: "off", dur: 0.9 },
  // build: presenter returns as the build story starts
  { at: at("build", 0), mode: "split" },
  // nexus: the two ledgers are dense, so content at 80% and the presenter in a card beside it
  { at: at("nexus", 0), mode: "inset" },
  // after "... picks the best model." (10.76) the presenter steps out ...
  { at: at("nexus", 10.8), mode: "off", dur: 0.9 },
  // ... and returns in the walkthrough's left margin
  { at: at("walkthrough", 0), mode: "pipWalk", dur: 0.9 },
  // feature: "My favorite feature about Fireworks Nexus is Auto." to camera
  { at: at("feature", 0), mode: "host", snapContent: true },
  // the chart and the card, from the gap before "I never have to pick a model," (3.44)
  { at: at("feature", 3.26), mode: "split" },
  // the end card is a full-frame poster (name left, cast right), so the presenter steps out as it assembles
  { at: at("feature", 26.15), mode: "off", dur: 1.0 },
];
