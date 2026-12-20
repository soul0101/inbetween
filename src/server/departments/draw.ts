import { buildRig, screenTest } from "@/engine";
import type { CharacterSpec, PlaceSpec, PropSpec, TimeOfDay } from "@/engine/spec";
import type { CastItem, CharacterItem, DrawRequest, PlaceItem, Receipt } from "@/studio/contract";
import { applyLook, castLooks, type Look } from "../casting";
import { policeExtras } from "../extras";
import { CHARACTER_SYSTEM, PROP_SYSTEM, drawUser, placeSystem, placeUser } from "../prompts/draw";
import { defaultPlace, dressPlace, inferTime, propWords } from "../places";
import { sizeProp } from "../propsize";
import { repairCharacterSpec, repairExtras, repairPropSpec } from "../validate";
import { drawKey } from "./keys";
import { makeReceipt, runWork, type Check, type Deps } from "./run";

type Other = DrawRequest["others"][number];

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});

/** The look the casting sheet gives this character, from the whole cast (order does not matter). */
export function lookFor(item: Pick<CastItem, "id" | "name" | "kind" | "features">, others: Other[]): Look {
  const looks = castLooks([item, ...others.filter((o) => o.id !== item.id)]);
  return looks.get(item.id)!;
}

/**
 * Repairs a drawn character, keeps only the extras the policy allows (dropping the rest rather than
 * failing), and corrects the spec to the casting look. Only an unusable spec is an error.
 */
export function checkDrawnCharacter(look: Look, others: Other[]): Check<CharacterSpec> {
  const props = others.filter((o) => o.kind === "prop" || o.kind === "import");
  return (json) => {
    const o = obj(json);
    const base = repairCharacterSpec({ ...o, extras: [] });
    const ignored: string[] = [];
    const extras = repairExtras(Array.isArray(o.extras) ? o.extras.slice(0, 6) : [], ignored);
    const policed = policeExtras(extras, props);
    const looked = applyLook({ ...base.value, extras: policed.kept }, look);
    if (process.env.STUDIO_DEBUG === "1" && (policed.dropped.length || looked.fixes.length))
      console.warn(`[studio] drawing: dropped ${policed.dropped.join(" | ") || "none"}; look fixes ${looked.fixes.join(", ") || "none"}`);
    return { value: looked.spec, errors: base.errors };
  };
}

export async function drawCharacter(item: CharacterItem, script: string, others: Other[], deps: Deps = {}): Promise<{ spec: CharacterSpec; receipt: Receipt }> {
  const look = lookFor(item, others);
  const { value, receipt } = await runWork(
    {
      department: "drawing",
      target: item.id,
      system: CHARACTER_SYSTEM,
      user: drawUser(item, script, others, look),
      check: checkDrawnCharacter(look, others),
      temperature: 0.6,
      replayKey: drawKey(item, script),
    },
    deps,
  );
  return { spec: value, receipt };
}

/** Repairs a drawn prop and sizes it from its real size and use (see propsize). */
export function checkDrawnProp(item?: Pick<CastItem, "id" | "name">, others: Other[] = []): Check<PropSpec> {
  // The same kind of thing: the same head noun ("old oven", "new oven"; not "coffee mug" and "coffee machine").
  const head = (name: string) => propWords([name]).pop()?.replace(/s$/, "");
  const mine = head(item?.name ?? "");
  const sibling = !!mine && others.some((o) => o.id !== item?.id && (o.kind === "prop" || o.kind === "import") && head(o.name) === mine);
  return (json) => {
    const o = obj(json);
    const r = repairPropSpec(o);
    const sized = sizeProp(r.value, o.realCm ?? o.sizeCm ?? o.heightCm ?? o.cm, o.use, { name: item?.name, sibling });
    return { value: sized.spec, errors: r.errors };
  };
}

export async function drawProp(item: Exclude<CastItem, CharacterItem | PlaceItem>, script: string, others: Other[], deps: Deps = {}): Promise<{ spec: PropSpec; receipt: Receipt }> {
  const { value, receipt } = await runWork(
    {
      department: "drawing",
      target: item.id,
      system: PROP_SYSTEM,
      user: drawUser(item, script, others),
      check: checkDrawnProp(item, others),
      temperature: 0.6,
      replayKey: drawKey(item, script),
    },
    deps,
  );
  return { spec: value, receipt };
}

/** The costume colours the cast will wear (the casting sheet decides them from the features). */
export function costumesOf(others: Other[]): { hex: string; family: string }[] {
  const looks = castLooks(others.filter((o) => o.kind === "character"));
  return [...looks.values()].map((l) => ({ hex: l.topHex, family: l.family }));
}

/**
 * Dresses a designed place by code (see ../places.ts). An unusable answer is retried once; if the
 * retry is no better, the default place for the item's name and features stands in, so a place
 * always exists.
 */
export function checkDrawnPlace(item: Pick<PlaceItem, "name" | "features">, tops: string[], time?: TimeOfDay, more: { needsSurface?: boolean; darkAllowed?: boolean; avoid?: string[] } = {}): Check<PlaceSpec> {
  return (json) => {
    const r = dressPlace(json, { tops, time, ...more });
    if (process.env.STUDIO_DEBUG === "1" && r.fixes.length) console.warn(`[studio] place ${item.name}: ${r.fixes.join(" | ")}`);
    if (r.errors.length) return { value: defaultPlace(item, tops, time), errors: [], soft: r.errors };
    return { value: r.spec, errors: [] };
  };
}

/** Whether the script's (or the place's) words call for dusk or night. */
export const darkCalledFor = (text: string): boolean => text.split(/\n|(?<=[.!?])\s/).some((l) => ["dusk", "night"].includes(inferTime(l) ?? ""));

export async function drawPlace(item: PlaceItem, script: string, others: Other[], deps: Deps = {}): Promise<{ spec: PlaceSpec; receipt: Receipt }> {
  const costumes = costumesOf(others);
  const tops = costumes.map((c) => c.hex);
  const { value, receipt } = await runWork(
    {
      department: "drawing",
      target: item.id,
      system: placeSystem(),
      user: placeUser(
        item,
        script,
        [],
        costumes.map((c) => `${c.family} (${c.hex})`),
        others.filter((o) => o.kind === "prop" || o.kind === "import").map((o) => o.name),
      ),
      check: checkDrawnPlace(item, tops, inferTime(`${item.name} ${item.features.join(" ")}`), {
        needsSurface: others.some((o) => o.kind === "prop" || o.kind === "import"),
        avoid: propWords(others.filter((o) => o.kind === "prop" || o.kind === "import").map((o) => o.name)),
        darkAllowed: darkCalledFor(`${script}\n${item.name} ${item.features.join(" ")}`),
      }),
      temperature: 0.6,
      replayKey: drawKey(item, script),
    },
    deps,
  );
  return { spec: value, receipt };
}

/** Fits the house skeleton to a spec and screen-tests it. Deterministic: a `code` receipt. */
export function fitSkeleton(item: CharacterItem, spec: CharacterSpec): { pass: boolean; failures: string[]; receipt: Receipt } {
  const started = performance.now();
  let pass = false;
  let failures: string[] = [];
  try {
    const report = screenTest(buildRig(item.id, item.name, spec));
    pass = report.pass;
    failures = report.failures;
  } catch (err) {
    failures = [err instanceof Error ? err.message : "The rig could not be built."];
  }
  const receipt = makeReceipt("skeleton", { provider: "code", model: "house-kit", ms: performance.now() - started, inputTokens: 0, outputTokens: 0 }, 1, item.id);
  return { pass, failures, receipt };
}
