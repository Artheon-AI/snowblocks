import { useSyncExternalStore } from "react";

import { useSource } from "@/features/records/source";
import { useShown } from "@/sync/records/use-records";

/**
 * A list with the records that somebody just added at its top, wherever they belong. Whoever shows
 * the list keeps `added`, the last one first, for as long as they stay there.
 */
export function useNewFirst(
  ids: string[],
  added: string[],
  /** Whether a record is in the list at all. */
  isIn: (id: string) => boolean,
) {
  const { records } = useSource();
  useShown(records, added);
  const now = useSyncExternalStore(
    (changed) => {
      const all = added.map((id) => records.watch(id, changed));
      return () => all.forEach((stop) => stop());
    },
    () => added.filter(isIn).join(" "),
  );
  const first = now ? now.split(" ") : [];
  return {
    first,
    all: first.length ? [...first, ...ids.filter((id) => !first.includes(id))] : ids,
  };
}
/** Beside the name of a record that stands first because it is new. */
export const NewMark = () => (
  <span className="shrink-0 rounded-sm bg-(--wash-on) px-1.5 text-xs font-medium text-text-2">
    New
  </span>
);
