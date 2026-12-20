"use client";

import { useEffect, useMemo, useState } from "react";
import { useClock } from "@/components/art/Art";
import { FilmStage } from "@/components/layers/FilmStage";
import { layerRows, type LayerRow } from "@/components/layers/layers";
import { IconButton, cx } from "@/components/ui";
import { IconLayers } from "@/components/ui/icons";
import type { CastItem, PlaceItem, SceneDoc } from "@/studio/contract";
import { composeScene } from "@/studio/compose";
import { useStudio } from "@/studio/store";
import { actorNames } from "@/studio/timeline";
import { stillTime } from "@/studio/url";
import s from "./character.module.css";

const LOOP = 8;
const BLANK_SET: SceneDoc["set"] = { wall: "#EFE9DC", floor: "#E3DAC8", shape: "none", shapeColor: "#DDD1BA", shapeX: 960 };

/** The place on its own: the film's characters who appear there stand in it, at its own light. */
function placeDoc(place: PlaceItem, cast: CastItem[], scenes: SceneDoc[]): SceneDoc {
  const here = new Set<string>();
  for (const sc of scenes) if (sc.place === place.id) for (const a of sc.actors) here.add(a.rig);
  const who = cast.filter((c) => c.kind === "character" && c.spec && here.has(c.id));
  return {
    id: `place:${place.id}`,
    line: "",
    mentions: [],
    status: "ready",
    set: scenes[0]?.set ?? BLANK_SET,
    place: place.id,
    duration: LOOP,
    actors: who.map((c, i) => ({ id: c.id, rig: c.id, facing: i < who.length / 2 ? 1 : -1 })),
    clips: [],
    camera: [],
  };
}

/** The place composed as a scene, and its planes as the layers list shows them. */
export function usePlaceScene(item: PlaceItem) {
  const cast = useStudio((x) => x.project.cast);
  const scenes = useStudio((x) => x.project.scenes);
  const doc = useMemo(() => placeDoc(item, cast, scenes), [item, cast, scenes]);
  const composed = useMemo(() => {
    try {
      return composeScene(doc, cast);
    } catch {
      return null;
    }
  }, [doc, cast]);
  const rows = useMemo(
    () => (composed ? layerRows(composed.scene, actorNames(doc, cast)).filter((r) => r.id !== "captions") : []),
    [composed, doc, cast],
  );
  return { composed, rows };
}

/** The place on its stage, in depth by default (D toggles); the picked plane or piece is outlined. */
export default function PlaceView({
  item,
  composed,
  rows,
  hover,
  picked,
}: {
  item: PlaceItem;
  composed: ReturnType<typeof usePlaceScene>["composed"];
  rows: LayerRow[];
  hover: string | null;
  picked?: { plane: string; piece?: string };
}) {
  const cast = useStudio((x) => x.project.cast);
  const [still] = useState(stillTime);
  const clock = useClock(still === null);
  const t = still ?? clock % LOOP;
  const [depth, setDepth] = useState(true);

  // D toggles the depth view.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const tg = e.target;
      if (tg instanceof HTMLElement && (tg.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName))) return;
      if (e.key.toLowerCase() === "d") setDepth((d) => !d);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  if (!composed || !item.spec) return null;
  return (
    <div className={s.placeFit}>
      <div className={cx(s.placeStage, depth && s.deepStage)}>
        <FilmStage scene={composed.scene} rigs={composed.rigs} cast={cast} t={t} rows={rows} depth={depth} hover={hover} highlight={picked} noCaption />
        <IconButton label="Depth view (D)" variant="square" className={cx(s.depthBtn, depth && s.on)} aria-pressed={depth} onClick={() => setDepth((d) => !d)}>
          <IconLayers />
        </IconButton>
      </div>
    </div>
  );
}
