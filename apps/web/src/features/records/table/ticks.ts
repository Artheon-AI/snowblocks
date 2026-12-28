import { useState } from "react";

import type { RowsHeld } from "./use-rows-held";

type State = { scope: string; ids: ReadonlySet<string>; wantsAll: boolean };
const none: ReadonlySet<string> = new Set();

/**
 * The rows that somebody ticked. Another filter or search clears them, so that nobody changes what
 * they do not see. Another order does not.
 */
export function useTicks(
  { ids: listed, count = 0 }: Pick<RowsHeld, "ids" | "count">,
  /** What the list is asked for. */
  scope: string,
  /** One that is deleted cannot be ticked. */
  isGone: (id: string) => boolean,
) {
  const [known, setState] = useState<State>({ scope, ids: none, wantsAll: false });
  let state = known;
  if (state.scope !== scope) setState((state = { scope, ids: none, wantsAll: false }));
  const isKnown = listed.length >= count;
  if (state.wantsAll && isKnown)
    setState(
      (state = { scope, ids: new Set(listed.filter((id) => !isGone(id))), wantsAll: false }),
    );
  const { ids, wantsAll } = state;
  return {
    ids,
    /** The IDs that are missing are on their way. */
    isWaiting: wantsAll,
    isAll: ids.size > 0 && isKnown && listed.every((id) => ids.has(id) || isGone(id)),
    toggle(id: string) {
      if (isGone(id)) return;
      const next = new Set(ids);
      if (!next.delete(id)) next.add(id);
      setState({ scope, ids: next, wantsAll: false });
    },
    all: () => setState({ ...state, wantsAll: true }),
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
