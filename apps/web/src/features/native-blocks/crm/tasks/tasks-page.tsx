import { ListChecks, Play } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";

import { later } from "@/components/later";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import { useHold } from "@/features/records/table/use-rows-held";
import { goOnHere } from "@/lib/focus";
import { cn } from "@/lib/utils";
import { useChangingList, useFields } from "@/sync/records/use-records";
import { useCrm } from "@/features/native-blocks/crm/around";
import { Failed, Loading } from "@/features/native-blocks/crm/list-states";
import { useKeys } from "@/features/records/use-keys";
import { AddTask } from "./add-task";
import { LostTasks } from "./lost-tasks";
import { GroupHead, TaskLines, type Group } from "./task-group";
import { countOf, doneTasks, openTasks, type TaskData } from "./tasks-of";
import { TickedBar } from "./ticked-bar";
import { useLineFocus } from "./use-line-focus";
import { createLineHeights } from "@/features/records/use-lines";
import { useNear } from "@/features/records/use-near";
import { useTaskKeys } from "./use-task-keys";
import { useTicked } from "./use-ticked";
import { walkOf } from "./walk";
import type { WalkProps } from "./walk-page";

const none: string[] = [];

/** Going through tasks. The page with all of them is there before its code is, which follows soon. */
const WalkThrough = later<WalkProps>("tasks", () =>
  import("./walk-page").then(({ WalkPage }) => WalkPage),
);
const SOON = 1_000;
/** So long the server has to answer for what somebody changed themselves. */
const ANSWERS = 5_000;

/** All tasks, or one after another for whoever goes through those of today. */
export function TasksPage({ isBeside, ...props }: Omit<WalkProps, "walk">) {
  const { records, canEdit } = useSource();
  const { walk } = useCrm().tasks;
  const isWalking = canEdit && walk?.records === records;
  const list = useRef<HTMLDivElement>(null);
  const wasWalking = useRef(false);
  // They go on where they started it, if something is left to go through.
  useEffect(() => {
    if (wasWalking.current && !isWalking)
      goOnHere(
        list.current?.querySelector<HTMLElement>("[data-start]") ??
          list.current?.closest<HTMLElement>("[data-holds]") ??
          null,
      );
    wasWalking.current = isWalking;
  }, [isWalking]);
  if (isWalking) return <WalkThrough {...{ walk, isBeside }} {...props} />;
  return <AllTasks {...{ list, isBeside }} />;
}

/**
 * A task goes to its group at once when somebody changes it themselves, also with the pointer on it.
 * Only what others change waits for that.
 */
function useOwnMove({ list, isWaiting }: ReturnType<typeof useChangingList>) {
  const { records } = useSource();
  const made = useRef(0);
  useEffect(() => records.watchMade(() => void (made.current = Date.now())), [records]);
  useEffect(() => {
    if (!isWaiting || Date.now() - made.current > ANSWERS) return;
    made.current = 0;
    void list.renew();
  }, [isWaiting, list]);
}

/** Those of one person or of everyone: what is late, due today, coming up, and what is done. */
function AllTasks({
  list,
  isBeside,
}: {
  list: RefObject<HTMLDivElement | null>;
  /** A record is open beside it. */
  isBeside: boolean;
}) {
  const { records, me, canEdit } = useSource();
  const { add, tasks: shown } = useCrm();
  const { whose, choose, hasDone, showDone, setWalk } = shown;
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
  useOwnMove(open);
  useOwnMove(done);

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

  const { picked, ...ticks } = useTicked({ open, ids, shown });
  /** On a narrow page the boxes come only when somebody asks for them. */
  const [isSelecting, setSelecting] = useState(false);
  const isPicking = picked.size > 0;
  const focus = useLineFocus(box, ids);
  const { kept } = focus;
  const pick = canEdit
    ? (id: string, isStretch: boolean) => void ticks.toggle(id, isStretch)
    : undefined;
  const finish = (id: string) => {
    const task = records.seen(id) as TaskData | undefined;
    if (task && !task.finished_at) records.complete({ kind: "task", id }, true);
  };
  const onKeyDown = useTaskKeys({
    ...{ ids, pick, isBeside },
    finish: canEdit ? finish : undefined,
    go: (id) => focus.go(id),
    clear: isPicking ? ticks.clear : undefined,
  });
  // With a record beside it the keys are for that one, and the line below is not in front.
  const addOne = isBeside ? () => add?.("task") : () => line.current?.focus();
  useKeys({ n: canEdit ? addOne : undefined }, isBeside);
  const lines = {
    ...{ heights, kept },
    picking: { picked, isPicking: isPicking || isSelecting, pick },
  };
  /** What is late or due today, which somebody can go through. */
  const due = canEdit && days ? days.before + days.today : 0;
  useEffect(() => {
    if (!due) return;
    // One that does not load now is asked for again once somebody opens it.
    const timer = setTimeout(() => void WalkThrough.ready().catch(() => {}), SOON);
    return () => clearTimeout(timer);
  }, [due]);
  async function goThrough() {
    await openList.reach(due);
    // Somebody finished one in that moment.
    const { ids, days: now = days! } = openList.get();
    const those = ids.slice(0, now.before + now.today);
    if (those.length) setWalk(walkOf(records, those, owner));
  }
  const isEmpty = open.count === 0;
  return (
    <div ref={list} className="relative flex min-h-0 flex-1 flex-col">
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
            {canEdit && ids.length > 1 && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Select several"
                aria-pressed={isSelecting}
                title="Select several"
                className={cn("ml-auto @lg:hidden", isSelecting && "bg-(--wash-on)")}
                onClick={() => {
                  setSelecting(!isSelecting);
                  ticks.clear();
                }}
              >
                <ListChecks aria-hidden />
              </Button>
            )}
            {due > 0 && (
              <Button
                variant="outline"
                size="sm"
                data-start=""
                className={cn("max-sm:h-11 @lg:ml-auto", ids.length < 2 && "ml-auto")}
                title="One after another, with the record beside each"
                onClick={() => void goThrough()}
              >
                <Play aria-hidden /> Go through {due === 1 ? "it" : due.toLocaleString("en")}
              </Button>
            )}
          </div>
          {canEdit && <AddTask input={line} className="px-(--space-2)" />}
          {canEdit && <LostTasks shown={ids} className="px-(--space-2)" />}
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
      {canEdit && isPicking && (
        <TickedBar count={picked.size} send={ticks.send} clear={ticks.clear} />
      )}
    </div>
  );
}
