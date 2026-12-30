import { useMemo, useState } from "react";

import type { Act } from "@/sync/records/act";
import { idsOf } from "@/sync/records/steps";
import type { RecordsOfPage } from "@/sync/records/records";
import { useActs } from "@/sync/records/use-records";

const none: ReadonlySet<string> = new Set();
const movedBy = (acts: Act[]) =>
  acts.flatMap(({ does, what, kept }) =>
    does === "move" ? idsOf(what).filter((id) => !kept?.some((one) => one.id === id)) : [],
  );

/**
 * The ticked cards that somebody sees. Nobody changes one that a filter hides, or one that a
 * colleague won or lost meanwhile. Those that they won or lost here stay ticked, as after any other
 * move.
 */
export function useInSight(
  records: RecordsOfPage,
  ticked: ReadonlySet<string>,
  lanes: { ids: string[]; ended?: unknown; isOpen: boolean }[] | undefined,
): ReadonlySet<string> {
  const acts = useActs(records);
  /** An act goes with its message, and what it did stays. */
  const [own, setOwn] = useState(none);
  const done = movedBy(acts.filter(({ state }) => state === "done")).filter((id) => !own.has(id));
  if (done.length) setOwn(new Set([...own, ...done]));
  return useMemo(() => {
    const moved = new Set(movedBy(acts));
    const isTheirs = (id: string) => own.has(id) || moved.has(id);
    const there = new Set(
      lanes?.flatMap(({ ended, isOpen, ids }) => (ended && !isOpen ? ids.filter(isTheirs) : ids)),
    );
    const seen = [...ticked].filter((id) => there.has(id));
    return seen.length === ticked.size ? ticked : new Set(seen);
  }, [acts, own, lanes, ticked]);
}
