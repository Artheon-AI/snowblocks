import { useEffect, useEffectEvent, useMemo, useRef } from "react";

import { useSource } from "@/features/records/source";
import { useTicks } from "@/features/records/table/ticks";
import { MOST_AT_ONCE } from "@/sync/records/acts";
import type { List } from "@/sync/records/list";
import { useActs } from "@/sync/records/use-records";
import type { TasksShown } from "./tasks-shown";
import type { TaskData } from "./tasks-of";

type Was = { isDone: boolean; owner: string | null };
const stateOf = ({ finished_at: at, owner = null }: TaskData): Was => ({ isDone: !!at, owner });

/**
 * The tasks that somebody ticked. One that a colleague finishes, opens again or gives to somebody
 * else is not ticked any more, so the bar never changes what they have not seen. What the server
 * refused is ticked again.
 */
export function useTicked({
  open: { ids: openIds, count = 0, list, isReading },
  ids,
  shown: { whose, ticked: tickedRef, sent: sentRef },
}: {
  open: { ids: string[]; count?: number; list: List; isReading: boolean };
  /** The lines of the page in their order, the open ones first. */
  ids: string[];
  shown: Pick<TasksShown, "whose" | "ticked" | "sent">;
}) {
  const { records, me } = useSource();
  // eslint-disable-next-line react-hooks/refs -- it is read once, when the page opens
  const ticks = useTicks(records, { ids, count: ids.length, isReading }, whose, tickedRef.current);
  const picked = useMemo(() => {
    const there = new Set(ids);
    return new Set([...ticks.ids].filter((id) => there.has(id)));
  }, [ids, ticks.ids]);

  const { ids: all } = ticks;
  const latest = useRef(ticks);
  useEffect(() => {
    latest.current = ticks;
    tickedRef.current = [...ticks.ids];
  });
  /** How each one was when they ticked it. */
  const were = useRef(new Map<string, Was>());
  const look = useEffectEvent((id: string) => {
    const task = records.seen(id) as TaskData | undefined;
    if (!task) return;
    const [was, now] = [were.current.get(id), stateOf(task)];
    were.current.set(id, now);
    if (!was) return;
    // Nobody is named as long as their own press is on its way.
    const isOther = now.isDone && !was.isDone && task.finished_by && task.finished_by !== me;
    if (now.isDone && !task.finished_by) return void were.current.set(id, was);
    const isOwn = !!records.cell({ kind: "task", id, column: "owner" }).state;
    if (isOther || (was.isDone && !now.isDone) || (was.owner !== now.owner && !isOwn))
      latest.current.drop([id]);
  });
  useEffect(() => {
    for (const id of were.current.keys()) if (!all.has(id)) were.current.delete(id);
    // With more than these nobody can do anything.
    if (all.size > MOST_AT_ONCE) return;
    const ends = [...all].map((id) => {
      look(id);
      return records.watch(id, () => look(id));
    });
    return () => ends.forEach((end) => end());
  }, [records, all]);

  const acts = useActs(records);
  useEffect(() => {
    const act = acts.find(({ id }) => id === sentRef.current?.act);
    if (act?.state === "done") sentRef.current = undefined;
    if (act?.state !== "refused") return;
    latest.current.add(sentRef.current!.ids);
    sentRef.current = undefined;
  }, [acts, sentRef]);

  return {
    picked,
    clear: ticks.clear,
    async toggle(id: string, isStretch: boolean) {
      const { last } = ticks;
      const isAcross = last !== undefined && openIds.includes(last) !== openIds.includes(id);
      if (isStretch && isAcross && openIds.length < count) {
        // From an open one to one that is done there are lines that nobody has read yet.
        await list.reach(count);
        await new Promise((go) => setTimeout(go));
      }
      latest.current.toggle(id, isStretch);
    },
    /** Does this with all of them as one change. They are not ticked while that is on its way. */
    send: (does: (ids: string[]) => string | undefined) => {
      const those = [...picked];
      const act = does(those);
      sentRef.current = act === undefined ? undefined : { act, ids: those };
      ticks.clear();
    },
  };
}
