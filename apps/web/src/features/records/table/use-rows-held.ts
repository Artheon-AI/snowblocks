import { useEffect, useState } from "react";

import type { Hold, List } from "@/sync/records/list";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Query } from "@/sync/records/types";
import { useChangingList } from "@/sync/records/use-records";

/** Keep the order of a list. Whoever takes over in the same moment finds it as it was. */
export function useHold(list: List, isHeld: boolean, { isFirm = false, id }: Hold = {}) {
  useEffect(() => {
    if (!isHeld) return;
    const letGo = list.hold({ isFirm, id });
    return () => queueMicrotask(letGo);
  }, [list, isHeld, isFirm, id]);
}

/**
 * The rows of a table, and when they may move. Whoever changes a cell finds the rows as they left
 * them, until they ask for the order of now or for another list. A record that they add comes in
 * where it belongs. The table holds the rows as well while somebody works in it.
 */
export function useRowsHeld(records: RecordsOfPage, query: Query) {
  const { list, isWaiting, ...rows } = useChangingList(records, query);
  const [known, setOwn] = useState({ list, hasChanged: false });
  let own = known;
  // Another list has another order, and a restored database another past.
  if (own.list !== list || (rows.count === undefined && own.hasChanged))
    setOwn((own = { list, hasChanged: false }));
  useEffect(
    () =>
      records.watchMade(() =>
        setOwn((now) => (now.hasChanged ? now : { ...now, hasChanged: true })),
      ),
    [records],
  );
  // The old rows stay as they are too until the next ones are here.
  useHold(list, own.hasChanged || rows.isReading);
  async function update() {
    await list.renew();
    setOwn((now) => (now.list === list ? { list, hasChanged: false } : now));
  }
  return {
    ...{ ...rows, list, update },
    /** The rows of now would be other ones, or stand elsewhere. */
    canUpdate: isWaiting,
  };
}
export type RowsHeld = ReturnType<typeof useRowsHeld>;
