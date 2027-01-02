import { useMemo, useState } from "react";

import type { RecordsOfPage } from "@/sync/records/records";
import type { Query } from "@/sync/records/types";
import { useHits } from "@/sync/records/use-records";
import type { Shown } from "./layout";

/** A cell in which the search stands. Each time somebody goes to one it is another object. */
export type Goal = { id: string; column: string };
/** What the search found in the table, and the way from one cell to the next. */
export type Finds = {
  /** Missing until there is an answer. */
  count: number | undefined;
  /** Which one of them it is, from 0. Missing while the cell of before says it no more. */
  at: number | undefined;
  step: (by: 1 | -1) => void;
  /** Nobody answered, so what is here can be old. */
  failed: boolean;
  retry: () => void;
};

/** The columns in which the server looks for a text. It does not look into the company of a row. */
export const searched = (records: RecordsOfPage, kind: string, columns: Shown[]) =>
  columns.map(({ name }) => name).filter((column) => !records.column({ kind, column })!.via);

/**
 * The cells of a table that say what somebody looks for. The first one is there with the answer,
 * and from it they go on by themselves. What changes meanwhile takes nobody away from their cell.
 */
export function useFinds(
  records: RecordsOfPage,
  query: Query,
  /** Its columns that are searched, by the names of their cells. */
  columns: string[],
  /** Empty while nobody looks for anything. */
  search: string,
  /** The cell in which they were when they left the table with this search. */
  start?: Goal,
): { finds: Finds | undefined; found: Goal | undefined } {
  const { kind } = query;
  const names = columns.join("\n");
  const asked = useMemo<Query>(() => {
    const shown = names.split("\n").map((column) => records.column({ kind, column })!.by);
    return { ...query, search, shown };
  }, [records, query, kind, names, search]);
  const { hits, count, failed, readAll, retry } = useHits(records, search ? asked : undefined);
  const goalAt = (at: number): Goal | undefined => {
    const hit = hits[at];
    return hit && { id: hit.id, column: columns[hit.at]! };
  };
  const placeOf = (goal: Goal) =>
    hits.findIndex((hit) => hit.id === goal.id && columns[hit.at] === goal.column);
  /** Where they stand, and in the answer to which question. */
  const [known, setKnown] = useState<{ asked: Query; at: number; goal: Goal } | undefined>(
    () => start && { asked, at: 0, goal: start },
  );
  /** They went behind the ones that are here, from this one. */
  const [wanted, want] = useState<{ asked: Query; by: 1 | -1; from: number }>();
  let now = known;
  const isAll = count !== undefined && hits.length >= count;
  // To another question, such as after a filter, they stay in a cell that still says it.
  if (!search) {
    if (known) setKnown(undefined);
  } else if (count !== undefined && now?.asked !== asked) {
    const isSame = now?.asked.search === search;
    const at = now && isSame ? placeOf(now.goal) : -1;
    const goal = at < 0 ? goalAt(0) : now!.goal;
    now = goal && { asked, at: Math.max(0, at), goal };
    if (now || known) setKnown(now);
  }
  if (wanted && (isAll || failed || wanted.asked !== asked)) {
    want(undefined);
    const at = wanted.by > 0 ? (wanted.from + 1) % hits.length : hits.length - 1;
    const goal = isAll && wanted.asked === asked ? goalAt(at) : undefined;
    if (goal) setKnown((now = { asked, at, goal }));
  }
  const goal = now?.goal;
  const at = now?.at ?? 0;
  /** Where the cell is now, after another order or another change. Below 0 if it says it no more. */
  const place = useMemo(() => {
    if (!goal) return -1;
    const hit = hits[at];
    if (hit?.id === goal.id && names.split("\n")[hit.at] === goal.column) return at;
    return hits.findIndex((hit) => hit.id === goal.id && names.split("\n")[hit.at] === goal.column);
  }, [hits, goal, at, names]);
  function step(by: 1 | -1) {
    if (!count) return;
    // Behind a cell that says it no more stands now what came after it.
    const next = place >= 0 ? place + by : by > 0 ? at : at - 1;
    if (!isAll && (next < 0 || next >= hits.length)) {
      want({ asked, by, from: next - by });
      return void readAll();
    }
    const to = (next + hits.length) % hits.length;
    const goal = goalAt(to);
    if (goal) setKnown({ asked, at: to, goal });
  }
  if (!search) return { finds: undefined, found: undefined };
  const isAt = place >= 0 ? place : undefined;
  return { finds: { count, at: isAt, step, failed, retry }, found: goal };
}
