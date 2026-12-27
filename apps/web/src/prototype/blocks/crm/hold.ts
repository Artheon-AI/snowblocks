// PROTOTYPE ONLY. A table keeps its rows where they are while somebody works in it. Without that a
// row jumps away under the pointer as soon as a value it is sorted or filtered by changes. The rows
// are put in order again when the view changes, or when somebody asks for it.
import { useMemo, useState } from "react";

import type { Row } from "./derive";
import type { Data, PageId } from "./model";
import { rowsOn } from "./query";

export function useHeld(
  data: Data,
  page: PageId,
  rows: Row[],
  /** What the order follows from. Once it changes, the rows are taken as they come. */
  sign: string,
): { rows: Row[]; moved: boolean; settle: () => void } {
  const [held, setHeld] = useState({ sign, keys: rows.map((row) => row.key) });
  const fresh = held.sign !== sign;
  const result = useMemo(() => {
    if (fresh) return rows;
    const alive = new Map(rowsOn(data, page).map((row) => [row.key, row]));
    const order = held.keys.filter((key) => alive.has(key));
    const known = new Set(order);
    if (rows.some((row) => !known.has(row.key))) {
      // What is new stands behind the row it would follow.
      const after = new Map<string | undefined, string[]>();
      let last: string | undefined;
      for (const { key } of rows)
        if (known.has(key)) last = key;
        else after.set(last, [...(after.get(last) ?? []), key]);
      order.splice(
        0,
        order.length,
        ...(after.get(undefined) ?? []),
        ...order.flatMap((key) => [key, ...(after.get(key) ?? [])]),
      );
    }
    return order.flatMap((key) => alive.get(key) ?? []);
  }, [data, page, rows, held.keys, fresh]);
  if (fresh || result.length !== held.keys.length)
    setHeld({ sign, keys: result.map((row) => row.key) });
  const moved = useMemo(
    () => result.length !== rows.length || result.some((row, at) => row.key !== rows[at]?.key),
    [result, rows],
  );
  return {
    rows: result,
    moved,
    settle: () => setHeld({ sign, keys: rows.map((row) => row.key) }),
  };
}
