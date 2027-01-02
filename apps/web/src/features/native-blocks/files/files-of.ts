import { useMemo } from "react";

import { deletedBy } from "@/features/records/deleted";
import { useSource } from "@/features/records/source";
import { useActs, useList } from "@/sync/records/use-records";

/**
 * The files of a record, the newest first, without those that this person removes. A company has
 * those of its contacts and deals too.
 */
export function useFilesOf(id: string) {
  const { records } = useSource();
  const where = [{ field: "around", is: "is" as const, value: id }];
  const sort = [{ field: "created_at", descending: true }];
  const found = useList(records, { kind: "file", where, sort }, true);
  const acts = useActs(records);
  const { list, failed, ids: all, count: those } = found;
  return useMemo(() => {
    const gone = deletedBy(acts, "file", { list, ids: all });
    const ids = all.filter((one) => !gone.has(one));
    const count = those === undefined ? undefined : those - (all.length - ids.length);
    return { list, failed, ids, count, gone };
  }, [acts, list, failed, all, those]);
}
