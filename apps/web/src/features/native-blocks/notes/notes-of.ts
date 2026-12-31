import { useEffect, useMemo, useSyncExternalStore } from "react";

import { useSource } from "@/features/records/source";
import type { Act } from "@/sync/records/act";
import { isThere } from "@/sync/records/acts";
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
  const { writing } = records;
  const where = [{ field: "around", is: "is" as const, value: id }];
  const sort = [{ field: "created_at", descending: true }];
  const found = useList(records, { kind: "note", where, sort }, true);
  const begun = useSyncExternalStore(writing.watchLeft, () => writing.newOn(id));
  const written = useSyncExternalStore(writing.watchLeft, () => writing.newOn(id, true));
  const acts = useActs(records);
  useEffect(() => writing.listed(found.ids), [writing, found.ids]);
  return useMemo(() => {
    const gone = deletedBy(acts);
    const listed = new Set(found.ids);
    const newIn = (all: string) =>
      all.split(" ").filter((one) => one && !listed.has(one) && !gone.has(one));
    const ids = found.ids.filter((one) => !gone.has(one));
    const count =
      found.count === undefined
        ? undefined
        : found.count - (found.ids.length - ids.length) + newIn(written).length;
    return { list: found.list, failed: found.failed, ids, count, own: newIn(begun) };
  }, [found.list, found.failed, found.ids, found.count, begun, written, acts]);
}
