import { Suspense } from "react";
import type { TimeOfDay } from "@/engine/spec";
import PlacesClient from "./PlacesClient";

/**
 * Developer review page for the set library (not product UI). Deterministic stills by URL:
 *   /lab/places                          every sample place, 16:9, two columns
 *   /lab/places?place=<id>               one place at full width
 *   /lab/places?time=<time>              override time of day for every place drawn
 *   /lab/places?place=<id>&times=1       one place at all five times, in a grid
 *   /lab/places?place=<id>&zoom=0.6      camera zoom about the stage centre (below 1 shows the bleed)
 * time is one of morning | day | golden | dusk | night; invalid values are ignored.
 */
export const metadata = { title: "Places review" };

const TIMES: TimeOfDay[] = ["morning", "day", "golden", "dusk", "night"];

async function Places({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const t = one("time");
  const time = TIMES.find((x) => x === t);
  const z = Number(one("zoom"));
  return <PlacesClient place={one("place") || undefined} time={time} times={one("times") === "1"} zoom={Number.isFinite(z) && z >= 0.3 && z <= 3 ? z : undefined} />;
}

export default function Page(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={null}>
      <Places searchParams={props.searchParams} />
    </Suspense>
  );
}
