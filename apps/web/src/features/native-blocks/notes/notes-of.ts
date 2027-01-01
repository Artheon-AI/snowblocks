import { useEffect, useMemo, useSyncExternalStore } from "react";

import { useSource } from "@/features/records/source";
import type { Act } from "@/sync/records/act";
import { isThere } from "@/sync/records/act";
import { idsOf } from "@/sync/records/steps";
import { useActs, useList } from "@/sync/records/use-records";

export const counted = (count: number) => count.toLocaleString("en");

/** Those that this person deletes, from the moment they press it. */
function deletedBy(acts: Act[]) {
  const gone = new Set<string>();
  for (const act of acts) {
    if (!("kind" in act.what) || act.what.kind !== "note" || act.state === "refused") continue;
    if (act.does === "delete") idsOf(act.what).forEach((id) => gone.add(id));
    else if (isThere(act)) idsOf(act.what).forEach((id) => gone.delete(id));
  }
  return gone;
}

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
    const gone = deletedBy(acts);
    const listed = new Set(found.ids);
    const newIn = (all: string) =>
      all.split(" ").filter((one) => one && !listed.has(one) && !gone.has(one));
    const ids = found.ids.filter((one) => !gone.has(one));
    /** By how many it is another number than that of the server. */
    const more = newIn(written).length - (found.ids.length - ids.length);
    const count = found.count === undefined ? undefined : found.count + more;
    return { list: found.list, failed: found.failed, ids, count, more, own: newIn(begun), gone };
  }, [found.list, found.failed, found.ids, found.count, begun, written, acts]);
}
