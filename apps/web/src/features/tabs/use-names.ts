import { useEffect, useMemo, useSyncExternalStore } from "react";

import { recordIn, type Place } from "@/lib/place";
import type { RecordsOfPage } from "@/sync/records/records";

/** By their place. One that is not there has no name, and one that is not read yet is missing. */
export type Names = Map<Place, string | undefined>;

/**
 * What the records at these places are called now, whoever renamed them. A device keeps only their
 * places, so this is where every tab and recent place has its name from.
 */
export function useNames(records: RecordsOfPage | undefined, places: Place[]): Names {
  const key = JSON.stringify([...new Set(places)].filter((place) => recordIn(place)));
  const [ids, watch, get] = useMemo(() => {
    const all = (JSON.parse(key) as Place[]).map((place) => ({ place, ...recordIn(place)! }));
    return [
      all.map(({ id }) => id),
      (changed: () => void) => {
        const ends = all.map(({ id }) => records?.watch(id, changed));
        return () => ends.forEach((end) => end?.());
      },
      () =>
        JSON.stringify(
          all.flatMap(({ place, kind, id }) => {
            if (records?.isGone(kind, id)) return [[place]];
            const name = records?.called(id);
            return name === undefined ? [] : [[place, name]];
          }),
        ),
    ] as const;
  }, [records, key]);
  useEffect(() => records?.show(ids), [records, ids]);
  const text = useSyncExternalStore(watch, get);
  return useMemo(() => new Map(JSON.parse(text) as [Place, string | undefined][]), [text]);
}
