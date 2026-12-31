import { X } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import { useTicks } from "@/features/records/table/ticks";
import { useHold } from "@/features/records/table/use-rows-held";
import { useChangingList, useFields } from "@/sync/records/use-records";
import { useCrm } from "@/features/native-blocks/crm/around";
import { Failed, Loading } from "@/features/native-blocks/crm/list-states";
import { useKeys } from "@/features/native-blocks/crm/use-keys";
import { AddTask } from "./add-task";
import { LostTasks } from "./lost-tasks";
import { GroupHead, TaskLines, type Group } from "./task-group";
import { countOf, doneTasks, openTasks } from "./tasks-of";
import { useLineFocus } from "./use-line-focus";
import { createLineHeights } from "./use-lines";
import { useNear } from "./use-near";
import { useTaskKeys } from "./use-task-keys";

const none: string[] = [];

/** All tasks of one person or of everyone: what is late, due today, coming up, and what is done. */
export function TasksPage({
  isBeside,
}: {
  /** A record is open beside it. */
  isBeside: boolean;
}) {
  const { records, me, canEdit } = useSource();
  const { add, tasks: shown } = useCrm();
  const { whose, choose, hasDone, showDone, ticked } = shown;
  const line = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [heights] = useState(createLineHeights);
  // Whoever finishes a task sees it at once, and for that its fields have to be known.
  useFields(records, "task");
  const owner = whose === "mine" ? me : undefined;
  const open = useChangingList(records, openTasks(owner));
  const all = doneTasks(owner);
  const done = useChangingList(records, hasDone ? all : countOf(all));
  const isNear = useNear(box);
  useHold(open.list, isNear);
  useHold(done.list, isNear);

  const { days, ids: openIds, list: openList } = open;
  const groups = useMemo(() => {
    if (!days) return [];
    let from = 0;
    const group = (name: string, count: number): Group => {
      const start = from;
      from += count;
      const reach = (seen: number) => void openList.reach(start + seen);
      return { name, count, ids: openIds.slice(start, from), reach };
    };
    return [
      group("Overdue", days.before),
      group("Today", days.today),
      group("Upcoming", days.after),
      group("No date", days.without),
    ].filter(({ count }) => count > 0);
  }, [days, openIds, openList]);
  const doneIds = hasDone ? done.ids : none;
  const ids = useMemo(() => [...openIds, ...doneIds], [openIds, doneIds]);

  const ticks = useTicks(
    records,
    { ids, count: ids.length, isReading: open.isReading },
    whose,
    // eslint-disable-next-line react-hooks/refs -- it is read once, when the page opens
    ticked.current,
  );
  const picked = useMemo(() => {
    const there = new Set(ids);
    return new Set([...ticks.ids].filter((id) => there.has(id)));
  }, [ids, ticks.ids]);
  const isPicking = picked.size > 0;
  const focus = useLineFocus(box, ids);
  const { kept } = focus;
  const pick = canEdit
    ? (id: string, isStretch: boolean) => ticks.toggle(id, isStretch)
    : undefined;
  const onKeyDown = useTaskKeys({
    ...{ ids, pick, isBeside },
    go: (id) => focus.go(id),
    clear: isPicking ? ticks.clear : undefined,
  });
  // With a record beside it the keys are for that one, and the line below is not in front.
  const addOne = isBeside ? () => add?.("task") : () => line.current?.focus();
  useKeys({ n: canEdit ? addOne : undefined }, isBeside);
  const lines = { heights, kept, picked, isPicking, pick };
  const isEmpty = open.count === 0;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* The lines hear their keys through it. */}
      <div
        ref={box}
        role="presentation"
        data-keeps="tasks"
        data-last={kept}
        onKeyDown={onKeyDown}
        onFocus={(event) => focus.onFocus(event)}
        className="@container relative min-h-0 flex-1 scroll-py-16 overflow-y-auto"
      >
        <div className="mx-auto flex max-w-4xl flex-col px-(--space-4) pb-24 @lg:px-10">
          <div className="flex items-center gap-1 py-(--space-3)">
            <Segmented
              name="whose-tasks"
              label="Whose tasks"
              now={whose}
              set={choose}
              options={[
                ["mine", "Yours"],
                ["all", "Everyone’s"],
              ]}
            />
          </div>
          {canEdit && <AddTask input={line} className="mb-(--space-1-5) px-(--space-2)" />}
          {canEdit && <LostTasks shown={ids} />}
          {open.count === undefined &&
            (open.failed ? (
              <Failed many="Tasks" retry={() => open.list.retry()} />
            ) : (
              <Loading many="Tasks" />
            ))}
          {groups.map((group) => (
            <section key={group.name} aria-label={group.name}>
              <GroupHead count={group.count}>
                <span className={group.name === "Overdue" ? "text-destructive" : undefined}>
                  {group.name}
                </span>
              </GroupHead>
              <TaskLines group={group} {...lines} />
            </section>
          ))}
          {open.count !== undefined && !!done.count && (
            <section aria-label="Done">
              <GroupHead count={done.count}>
                <button
                  type="button"
                  aria-expanded={hasDone}
                  onClick={() => showDone(!hasDone)}
                  className="rounded-sm text-text-2 hover:text-foreground"
                >
                  {hasDone ? "Hide done" : "Show done"}
                </button>
              </GroupHead>
              {hasDone && done.list.query.count_only !== true && (
                <TaskLines
                  group={{
                    ...{ name: "Done", count: done.count, ids: doneIds },
                    reach: (seen) => void done.list.reach(seen),
                  }}
                  {...lines}
                />
              )}
            </section>
          )}
          {isEmpty && (
            <p className="px-(--space-2) py-(--space-6) text-text-2">
              {canEdit
                ? "Nothing to do. Type a task above, or add a next step to a deal."
                : "Nothing to do."}
            </p>
          )}
        </div>
      </div>
      {isPicking && <Picked count={picked.size} clear={ticks.clear} />}
    </div>
  );
}

/** Lies over the foot of the page while lines are ticked. */
function Picked({ count, clear }: { count: number; clear: () => void }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-center px-3 pb-3">
      <div
        role="toolbar"
        aria-label="Selected tasks"
        // In a narrow window the messages stand above it.
        data-ticked-bar=""
        className="surface-pop pointer-events-auto flex max-w-full pop-in items-center gap-0.5 rounded-xl p-1"
      >
        <span role="status" className="px-2 font-medium whitespace-nowrap tabular-nums">
          {count.toLocaleString("en")} selected
        </span>
        <span aria-hidden className="mx-1 h-4 w-px bg-hair-2" />
        <Button
          variant="tool"
          size="icon-sm"
          className="max-sm:size-11!"
          aria-label="Clear the selection"
          title="Clear the selection  Esc"
          onClick={clear}
        >
          <X aria-hidden />
        </Button>
      </div>
    </div>
  );
}
