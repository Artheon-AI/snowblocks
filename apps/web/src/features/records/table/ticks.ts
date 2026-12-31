import { useEffect, useMemo, useState } from "react";

import { goneFrom } from "@/features/records/way";
import { MOST_AT_ONCE } from "@/sync/records/acts";
import type { RecordsOfPage } from "@/sync/records/records";
import { useShown } from "@/sync/records/use-records";

type State = {
  scope: string;
  ids: ReadonlySet<string>;
  wantsAll: boolean;
  last?: string;
  /** They ticked these before they went elsewhere, and the list can be another one since. */
  isBack?: boolean;
};
const none: ReadonlySet<string> = new Set();

/**
 * The rows that somebody ticked. Another filter or search clears them, so that nobody changes what
 * they do not see. Another order does not.
 */
export function useTicks(
  records: RecordsOfPage,
  {
    ids: listed,
    count = 0,
    isReading,
  }: { ids: string[]; count: number | undefined; isReading: boolean },
  /** What the list is asked for. */
  scope: string,
  /** What they had ticked when they left the list. */
  before: string[] = [],
) {
  /** One that is deleted cannot be ticked. */
  const isGone = (id: string) => !!goneFrom(records, id);
  const [known, setState] = useState<State>(() => {
    const ids = before.length ? new Set(before.filter((id) => !isGone(id))) : none;
    return { scope, ids, wantsAll: false, isBack: ids.size > 0 };
  });
  let state = known;
  if (state.scope !== scope) setState((state = { scope, ids: none, wantsAll: false }));
  // Until there is an answer, the rows are still those of the last search.
  const isKnown = !isReading && listed.length >= count;
  if (state.wantsAll && isKnown)
    setState(
      (state = { scope, ids: new Set(listed.filter((id) => !isGone(id))), wantsAll: false }),
    );
  if (state.isBack && isKnown) {
    const there = new Set(listed);
    const ids = new Set([...state.ids].filter((id) => there.has(id)));
    setState((state = { ...state, ids, isBack: false }));
  }
  const { ids, wantsAll } = state;
  // Whatever somebody deletes meanwhile is not ticked any more, also far away from what is in
  // sight. With more than these nobody can do anything.
  const watched = useMemo(() => (ids.size > MOST_AT_ONCE ? [] : [...ids]), [ids]);
  useShown(records, watched);
  useEffect(() => {
    const drop = () =>
      setState((now) => {
        const left = [...now.ids].filter((id) => !goneFrom(records, id));
        return left.length === now.ids.size ? now : { ...now, ids: new Set(left) };
      });
    const ends = watched.map((id) => records.watch(id, drop));
    return () => ends.forEach((end) => end());
  }, [records, watched]);
  return {
    ids,
    /** The IDs that are missing are on their way. */
    isWaiting: wantsAll,
    isAll: ids.size > 0 && isKnown && listed.every((id) => ids.has(id) || isGone(id)),
    /** A stretch goes from the last one that they ticked to this one. */
    toggle(id: string, isStretch = false) {
      if (isReading || isGone(id)) return;
      const next = new Set(ids);
      const [from, to] = [listed.indexOf(state.last ?? ""), listed.indexOf(id)];
      const all =
        isStretch && from >= 0
          ? listed.slice(Math.min(from, to), Math.max(from, to) + 1).filter((one) => !isGone(one))
          : [id];
      for (const one of all) {
        if (ids.has(id)) next.delete(one);
        else next.add(one);
      }
      setState({ scope, ids: next, wantsAll: false, last: id });
    },
    all: () => setState({ ...state, wantsAll: true }),
    /** These as well, such as a column of a board. */
    add: (more: string[]) =>
      setState((now) => ({
        ...now,
        ids: new Set([...now.ids, ...more.filter((id) => !isGone(id))]),
      })),
    /** Not these, such as those that a colleague gave away. */
    drop: (gone: string[]) =>
      setState((now) => ({
        ...now,
        ids: new Set([...now.ids].filter((id) => !gone.includes(id))),
      })),
    /** The one that they ticked last, from which a stretch begins. */
    last: state.last,
    clear: () => setState({ scope, ids: none, wantsAll: false }),
    /** The list has other rows now. Whoever is in it no more is not ticked either. */
    keep(rows: { ids: string[]; count?: number }) {
      if (rows.ids.length < (rows.count ?? Infinity)) return;
      const left = new Set(rows.ids);
      setState((now) => ({ ...now, ids: new Set([...now.ids].filter((id) => left.has(id))) }));
    },
  };
}
export type Ticks = ReturnType<typeof useTicks>;
