import { useMemo, useState } from "react";

import type { RecordsOfPage } from "@/sync/records/records";
import type { Query } from "@/sync/records/types";
import { useHits } from "@/sync/records/use-records";

/** A cell in which the search stands. Each time somebody goes to one it is another object. */
export type Goal = { id: string; column: string };
/** What the search found in the table, and the way from one cell to the next. */
export type Finds = {
  /** Missing until there is an answer. */
  count: number | undefined;
  /** Which one of them it is, from 0. */
  at: number;
  step: (by: 1 | -1) => void;
};

/**
 * The cells of a table that say what somebody looks for. The first one is there with the answer,
 * and from it they go on by themselves. What changes meanwhile takes nobody away from their cell.
 */
export function useFinds(
  records: RecordsOfPage,
  query: Query,
  /** Its columns, by the names of their cells. */
  columns: string[],
  /** Empty while nobody looks for anything. */
  search: string,
): { finds: Finds | undefined; found: Goal | undefined } {
  const { kind } = query;
  const names = columns.join("\n");
  const asked = useMemo<Query>(() => {
    const shown = names.split("\n").map((column) => records.column({ kind, column })!.by);
    return { ...query, search, shown };
  }, [records, query, kind, names, search]);
  const { hits, count, readAll } = useHits(records, search ? asked : undefined);
  const goalAt = (at: number): Goal | undefined => {
    const hit = hits[at];
    return hit && { id: hit.id, column: columns[hit.at]! };
  };
  const [known, setKnown] = useState<{ search: string; at: number; goal: Goal }>();
  /** They went behind the ones that are here, to this one. */
  const [wanted, want] = useState<{ search: string; by: 1 | -1; from: number }>();
  let now = known?.search === search ? known : undefined;
  const isAll = count !== undefined && hits.length >= count;
  if (search && !now && count) {
    const goal = goalAt(0);
    if (goal) setKnown((now = { search, at: 0, goal }));
  }
  if (wanted && (isAll || wanted.search !== search)) {
    want(undefined);
    const at = wanted.by > 0 ? (wanted.from + 1) % hits.length : hits.length - 1;
    const goal = wanted.search === search ? goalAt(at) : undefined;
    if (goal) setKnown((now = { search, at, goal }));
  }
  const isAt = (at: number) => {
    const goal = goalAt(at);
    return !!goal && goal.id === now?.goal.id && goal.column === now.goal.column;
  };
  const place = useMemo(() => {
    if (!now) return 0;
    if (isAt(now.at)) return now.at;
    // Another order, or another change. The cell says it no more once it is not among them.
    const moved = hits.findIndex((_, at) => isAt(at));
    return moved < 0 ? Math.min(now.at, Math.max(0, hits.length - 1)) : moved;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hits, now, names]);
  function step(by: 1 | -1) {
    if (!count) return;
    const next = place + by;
    if (!isAll && (next < 0 || next >= hits.length)) {
      want({ search, by, from: place });
      return void readAll();
    }
    const at = (next + hits.length) % hits.length;
    const goal = goalAt(at);
    if (goal) setKnown({ search, at, goal });
  }
  if (!search) return { finds: undefined, found: undefined };
  return { finds: { count, at: place, step }, found: now?.goal };
}
