import { useEffect, useMemo, useSyncExternalStore } from "react";

import { deletedBy } from "@/features/records/deleted";
import { useSource } from "@/features/records/source";
import { useActs, useList } from "@/sync/records/use-records";

export const counted = (count: number) => count.toLocaleString("en");

/**
 * The notes of a record, the newest first. A company has those of its contacts and deals too. `own`
 * are the ones that this person just began and that no list has yet. Without a letter they do not
 * count, as nobody else has them.
 */
export function useNotesOf(id: string) {
  const { records } = useSource();
  const where = [{ field: "around", is: "is" as const, value: id }];
  return useOwn(useList(records, { kind: "note", where, sort: newest }, true), id);
}
export const newest = [{ field: "created_at", descending: true }];
/**
 * A list with what this person began on the page `id` and without what they delete. With `isOfAll` it
 * also has what waits for a connection, wherever they began it.
 */
export function useOwn(
  found: Pick<ReturnType<typeof useList>, "list" | "failed" | "ids" | "count">,
  id: string,
  isOfAll = false,
) {
  const { records } = useSource();
  const { writing } = records;
  const begun = useSyncExternalStore(writing.watchLeft, () => writing.newOn(id, false, isOfAll));
  const written = useSyncExternalStore(writing.watchLeft, () => writing.newOn(id, true, isOfAll));
  const acts = useActs(records);
  useEffect(() => writing.listed(found.ids), [writing, found.ids]);
  return useMemo(() => {
    const gone = deletedBy(acts, "note", found);
    const listed = new Set(found.ids);
    const newIn = (all: string) =>
      all.split(" ").filter((one) => one && !listed.has(one) && !gone.has(one));
    const ids = found.ids.filter((one) => !gone.has(one));
    /** By how many it is another number than that of the server. */
    const more = newIn(written).length - (found.ids.length - ids.length);
    const count = found.count === undefined ? undefined : found.count + more;
    return { list: found.list, failed: found.failed, ids, count, more, own: newIn(begun), gone };
  }, [found, begun, written, acts]);
}
