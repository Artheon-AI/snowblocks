import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { goneFrom } from "@/features/records/way";
import type { List } from "@/sync/records/list";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Query } from "@/sync/records/types";
import { useChangingList } from "@/sync/records/use-records";

/** Keep the order of a list. Whoever takes over in the same moment finds it as it was. */
export function useHold(list: List, isHeld: boolean) {
  useEffect(() => {
    if (!isHeld) return;
    const letGo = list.hold();
    return () => queueMicrotask(letGo);
  }, [list, isHeld]);
}

/** Those of these that nobody deleted since. */
function useThere(records: RecordsOfPage, ids: string[]) {
  const there = useSyncExternalStore(
    useCallback(
      (changed: () => void) => {
        const ends = ids.map((id) => records.watch(id, changed));
        return () => ends.forEach((end) => end());
      },
      [records, ids],
    ),
    () => ids.filter((id) => !goneFrom(records, id)).join(" "),
  );
  return useMemo(() => (there ? there.split(" ") : []), [there]);
}

/** What this person did to the rows of a list, which keeps them as they are. */
type Own = { list: List; hasChanged: boolean; added: string[] };
const nothing = { hasChanged: false, added: [] };

/**
 * The rows of a table, and when they may move. Whoever changes a cell or adds a record finds the
 * rows as they left them, until they ask for the order of now or for another list. The table
 * holds them as well while somebody works in it.
 */
export function useRowsHeld(records: RecordsOfPage, query: Query) {
  const {
    list,
    ids: ordered,
    count: listed,
    isReading,
    isWaiting,
    failed,
  } = useChangingList(records, query);
  const [known, setOwn] = useState<Own>({ list, ...nothing });
  let own = known;
  // Another list has another order, and a restored database another past.
  if (own.list !== list || (listed === undefined && (own.hasChanged || own.added.length)))
    setOwn((own = { list, ...nothing }));
  const { hasChanged } = own;
  const added = useThere(records, own.added);
  useEffect(
    () =>
      records.watchMade(() =>
        setOwn((now) => (now.hasChanged ? now : { ...now, hasChanged: true })),
      ),
    [records],
  );
  // The old rows stay as they are too until the next ones are here.
  const isHeld = hasChanged || added.length > 0 || isReading;
  useHold(list, isHeld);

  const ids = useMemo(
    () => (added.length ? [...added, ...ordered.filter((id) => !added.includes(id))] : ordered),
    [ordered, added],
  );
  /** Those that they added are there, also where the list does not have them. */
  const extra = useMemo(() => added.filter((id) => !ordered.includes(id)).length, [ordered, added]);
  const add = useCallback(
    (id: string) => setOwn((now) => ({ ...now, added: [id, ...now.added] })),
    [],
  );
  async function update() {
    await list.renew();
    setOwn((now) => (now.list === list ? { list, ...nothing } : now));
  }
  return {
    ...{ list, ids, added, isReading, failed, add, update },
    count: listed === undefined ? undefined : listed + extra,
    /** The rows of now would be other ones, or stand elsewhere. */
    canUpdate: isWaiting || added.length > 0,
  };
}
export type RowsHeld = ReturnType<typeof useRowsHeld>;
