/** Cast kinds: characters act, props and imports are handled or stand, places are where scenes are set. */
import type { CastItem, ImportItem, PlaceItem, PropItem } from "@/studio/contract";

export const isProp = (c: CastItem | undefined): c is PropItem | ImportItem => !!c && (c.kind === "prop" || c.kind === "import");
export const isPlace = (c: CastItem | undefined): c is PlaceItem => !!c && c.kind === "place";
/** Everything that can appear on stage as an actor (places never do). */
export const actingCast = (cast: CastItem[]): CastItem[] => cast.filter((c) => c.kind !== "place");
