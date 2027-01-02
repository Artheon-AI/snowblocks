import { useEffect, useMemo, useState } from "react";

import { useSource } from "@/features/records/source";
import type { Query } from "@/sync/records/types";
import { useChangingList } from "@/sync/records/use-records";
import { isAsking, type Asked } from "./kept";
import { counted, newest, useOwn } from "./notes-of";

/** The page on which somebody begins a note that is about nothing yet. No record has this ID. */
export const NOTES = "notes";
/** So long nobody types before notes are looked for. */
const PAUSE = 150;
const queryOf = ({ search, by, about }: Asked): Query => ({
  ...{ kind: "note", sort: newest, overall: true, lines: true },
  ...(about && { where: [{ field: "around", is: "is", value: about.id }] }),
  ...(search.trim() && { search }),
  ...(by && { by }),
});

/** What they look for once they rest. To empty the search takes no time. */
function useRested(asked: Asked) {
  const [search, setSearch] = useState(asked.search);
  useEffect(() => {
    if (search === asked.search) return;
    const timer = setTimeout(() => setSearch(asked.search), PAUSE);
    return () => clearTimeout(timer);
  }, [search, asked.search]);
  if (!asked.search && search) setSearch("");
  return useMemo(() => ({ ...asked, search: asked.search && search }), [asked, search]);
}

/**
 * All notes that somebody looks for, the newest first, together with what they began here. The open
 * one keeps its row while the list is the same, also once its words fit no more.
 */
export function useAllNotes(asked: Asked, open: string | undefined) {
  const { records } = useSource();
  const rested = useRested(asked);
  const query = useMemo(() => queryOf(rested), [rested]);
  const found = useChangingList(records, query);
  const { list, ids, own, count, more, gone } = useOwn(found, NOTES, true);
  const isAll = !isAsking(rested);
  const all = useMemo(
    // Whatever they look for, the one that they write in is there.
    () => [...(isAll ? own : own.filter((id) => id === open)), ...ids],
    [isAll, own, ids, open],
  );
  const [last, setLast] = useState({ list, id: open, at: -1 });
  const at = open === undefined ? -1 : all.indexOf(open);
  if (at >= 0 && (last.list !== list || last.id !== open || last.at !== at))
    setLast({ list, id: open, at });
  const stays = at < 0 && open !== undefined && last.list === list && last.id === open;
  const isOut = stays && (gone.has(open) || records.isMissing(open) || !!trashedAt(records, open));
  const row = stays && !isOut && last.at >= 0 ? last.at : -1;
  const rows = useMemo(() => (row < 0 ? all : all.toSpliced(row, 0, open!)), [all, row, open]);
  const isSettled = rested.search === asked.search && !found.isReading && count !== undefined;
  const { overall } = found;
  /** Of everybody and about anything. */
  const total = overall && overall.count + more;
  const says =
    total === undefined || count === undefined
      ? undefined
      : isAll
        ? counted(total)
        : `${counted(count)} of ${counted(total)}`;
  // While others are looked for, the number is still of those that were there.
  const [said, setSaid] = useState(says);
  if (isSettled && said !== says) setSaid(says);
  return {
    ...{ list, rows, count, own, gone, isSettled, isAll, query: list.query },
    failed: found.failed,
    lines: found.lines,
    writers: overall?.writers,
    ...{ total, said },
    /** There are more than the ones whose IDs are here. */
    isLonger: found.ids.length < (found.count ?? 0),
  };
}
export type AllNotes = ReturnType<typeof useAllNotes>;

const trashedAt = (records: ReturnType<typeof useSource>["records"], id: string) =>
  records.get(id)?.trashed_at;
