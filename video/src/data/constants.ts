/** Single source for numbers and lines the owner may change. */

/** Which narration lines the subtitles show for the [CLAUDE ON] / [OPEN ONLY] beats. */
export const NARRATION_VARIANT: "claude" | "open" = "open";

/**
 * Typical studio pricing for a 60-second explainer.
 * TODO(owner): cite the public source in the video description; change the numbers here only.
 */
export const STUDIO_QUOTE = {
  item: "60-second explainer",
  price: "$8,000",
  time: "3 weeks",
  label: "Typical studio pricing",
};

/** Illustrative cost per AI video generation for the "Regenerate" ticker. TODO(owner): confirm or cite. */
export const AI_GEN_COST = 0.5;

/** Rosa's script, as pasted in the walkthrough. */
export const ROSA_SCRIPT = [
  "Rosa has baked bread on this street for thirty years.",
  "One morning her old oven breaks, and Rosa looks worried.",
  "The whole street lines up outside to help.",
  "The neighbours carry in a new oven together.",
  "Now the bread is warm again, and everyone cheers.",
];

/**
 * Part 04's example card: the same kind of job (staging a scene) served by different models in this run.
 * Rows are picked from ledger.json in Part4Feature (first "Stage scene" job per model); only the title lives here.
 * (This run had no retry; if a later run's receipts show one, swap the card back to a retry story.)
 */
export const SAME_JOB_EXAMPLE = { label: "Stage a scene", department: "animation" };

/** "[X]" in the walkthrough narration is the Opus estimate; computed from ledger.json. */
