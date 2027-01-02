import { ArrowLeft, CalendarClock, Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { useCrm } from "@/features/native-blocks/crm/around";
import { readTask } from "@/features/native-blocks/crm/entries";
import { RecordPage } from "@/features/native-blocks/crm/record-page";
import { useKeys } from "@/features/records/use-keys";
import { About, type Link } from "@/features/records/about";
import type { RunShown } from "@/features/records/run-line";
import { needsYou } from "@/features/records/notice";
import { useSource } from "@/features/records/source";
import { addDays, readDay, todayIn, type Day } from "@/lib/days";
import { goOnHere, useHeldFocus } from "@/lib/focus";
import { useNarrow } from "@/lib/narrow";
import type { RecordKind } from "@/lib/place";
import type { Named } from "@/sync/records/types";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import { cellOf, linesOf } from "@/sync/records/columns";
import { useActs, useCell, useFields, useOf, useSeen, useShown } from "@/sync/records/use-records";
import { AddTask } from "./add-task";
import { DayPicker } from "./day-picker";
import { useDoer } from "./owner-for";
import { TaskDay } from "./task-day";
import { TaskNotices } from "./task-notices";
import { OwnerButton } from "./task-people";
import type { TaskData } from "./tasks-of";
import { useUndoWhileEmpty } from "./use-question";
import { besideOf, goTo, isPassed, jumpTo, standingOf, stepsOf, taskIn, type Walk } from "./walk";
import { Unsaved, WalkEnd } from "./walk-end";
import { Happened, PassedOver } from "./walk-happened";
import { WalkList } from "./walk-list";
import { WalkTitle } from "./walk-title";

/** So many of the next ones are read before somebody gets to them. */
const AHEAD = 5;
/** So long somebody waits for what a finish left, before they go on without that. */
const PATIENCE = 4_000;

export type WalkProps = {
  walk: Walk;
  /** Another record is open beside the page, and has the keys. */
  isBeside: boolean;
  /** Opens the window with what an agent changed. */
  showRun: (what: RunShown) => void;
  /** Leads to where all records of a kind are. */
  toAll: (kind: RecordKind) => void;
};

/** One task after another, each with its record beside it. */
export function WalkPage({ walk, isBeside, showRun, toAll }: WalkProps) {
  const { records, me, zone } = useSource();
  const { add, tasks } = useCrm();
  const { setWalk } = tasks;
  const { ids, at } = walk;
  const id = ids[at];
  const box = useRef<HTMLDivElement>(null);
  const onFocus = useHeldFocus(box);
  const today = useToday(zone);
  const isNarrow = useNarrow();
  const [part, setPart] = useState<string>();
  useFields(records, "task");
  useShown(records, ids.slice(Math.max(0, at - 1), at + AHEAD));
  useEffect(() => goOnHere(box.current), []);

  const close = () => setWalk(undefined);
  const change = (next: Partial<Walk>, to?: number) =>
    setWalk((now) => {
      const changed = { ...now, ...next };
      return to === undefined
        ? changed
        : goTo(changed, to, (one) => isPassed(changed, one, today, me));
    });
  const go = (to: number) => to >= 0 && to <= ids.length && change({}, to);
  const step = useWalkSteps({ walk, go, change });
  const { canFinish } = step;

  useKeys(
    isBeside
      ? {}
      : {
          j: () => go(at + 1),
          k: () => go(at - 1),
          d: canFinish ? step.finish : undefined,
          escape: close,
          n: add && (() => add("task")),
        },
  );
  const beside = useBeside(walk, id);
  const next = ids[at + 1];
  const after = useBeside(walk, next);
  useShown(records, after ? [after.id] : []);

  if (id === undefined)
    return (
      <div
        ref={box}
        tabIndex={-1}
        data-holds=""
        className="flex min-h-0 flex-1 outline-none"
        {...{ onFocus }}
      >
        <WalkEnd {...{ walk, close }} back={(to) => setWalk((now) => jumpTo(now, to))} />
      </div>
    );
  return (
    <div
      ref={box}
      tabIndex={-1}
      data-holds=""
      className="flex min-h-0 flex-1 outline-none max-sm:flex-col"
      {...{ onFocus }}
    >
      <div className="flex w-88 shrink-0 flex-col border-r border-hair max-sm:w-full max-sm:border-r-0 max-sm:border-b">
        <div className="flex h-[calc(var(--ctl-lg)+4px)] shrink-0 items-center gap-1 border-b border-hair px-(--space-2) max-sm:h-12">
          <Button
            variant="ghost"
            size="sm"
            className="text-foreground max-sm:h-11"
            title="All tasks  Esc"
            onClick={close}
          >
            <ArrowLeft aria-hidden /> All tasks
          </Button>
          <span className="ml-auto pr-1 text-text-2 tabular-nums">
            {at + 1} of {ids.length.toLocaleString("en")}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Previous task"
            title="Previous  K"
            disabled={at === 0}
            focusableWhenDisabled
            onClick={() => go(at - 1)}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Next task"
            title="Next  J"
            onClick={() => go(at + 1)}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
        <Card {...{ walk, id, step, isNarrow }} />
        {!isNarrow && <WalkList walk={walk} go={(to) => setWalk((now) => jumpTo(now, to))} />}
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {beside ? (
          <RecordPage
            key={beside.id}
            {...{ ...beside, part, setPart, showRun }}
            under="page"
            isCovered={isBeside}
            isPart
            // It stays the page of their tasks, also when the record is gone.
            leave={() => goOnHere(box.current)}
            toAll={() => toAll(beside.kind)}
          />
        ) : (
          <WithoutRecord walk={walk} id={id} />
        )}
      </div>
    </div>
  );
}

/** The record beside a task, also once another one takes its place. */
function useBeside(walk: Walk, id: string | undefined) {
  const { records } = walk;
  const { about } = (useSeen(records, id ?? "") ?? {}) as TaskData;
  const first = about?.[0]?.id ?? "";
  useOf(records, first, () => !!records.get(first)?.trashed_at || records.isMissing(first));
  return id === undefined ? undefined : besideOf(walk, id);
}

type Steps = ReturnType<typeof useWalkSteps>;
/** What somebody does with the task that they are at. Each thing leads to the next one. */
function useWalkSteps({
  walk,
  go,
  change,
}: {
  walk: Walk;
  go: (to: number) => void;
  change: (next: Partial<Walk>, to?: number) => void;
}) {
  const { records, zone } = useSource();
  const { questions } = useCrm();
  const { ids, at, finishing, asks } = walk;
  const id = ids[at];
  const task = (useSeen(records, id ?? "") ?? undefined) as TaskData | undefined;
  /** The task whose finish they wait for, because it was about a deal. */
  const [waits, setWaits] = useState<string>();
  const isWaiting = waits !== undefined && waits === id;
  const isDone = !!task?.finished_at && !isWaiting;
  const ask = id !== undefined && task?.finished_at ? asks[id] : undefined;

  const answered = useEffectEvent(() => {
    const acts = records.acts();
    const [left, more] = [{ ...finishing }, { ...asks }];
    let isOther = false;
    let goesOn = false;
    for (const [one, by] of Object.entries(finishing)) {
      const act = acts.find((act) => act.id === by);
      const isOver = !act || act.state === "done" || act.state === "refused";
      // Without an answer nobody knows what is left. It is asked for again, so they wait a little,
      // and once somebody comes back to the task it says what the answer was.
      if (!isOver) continue;
      delete left[one];
      isOther = true;
      const leaves = new Set(act?.leaves);
      const deal = stepsOf(taskIn(walk, one)).find((about) => leaves.has(about.id));
      if (deal) more[one] = deal;
      if (one !== waits) continue;
      setWaits(undefined);
      goesOn = one === id && !deal && act?.state !== "refused";
    }
    if (isOther || goesOn) change({ finishing: left, asks: more }, goesOn ? at + 1 : undefined);
  });
  useEffect(() => {
    const stop = records.watchActs(() => answered());
    // One can have been answered while somebody was elsewhere.
    const timer = setTimeout(() => answered());
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [records, finishing]);
  const goOn = useEffectEvent(() => {
    if (waits === id) go(at + 1);
    setWaits(undefined);
  });
  useEffect(() => {
    if (waits === undefined) return;
    const timer = setTimeout(goOn, PATIENCE);
    return () => clearTimeout(timer);
  }, [waits]);

  const standing = id === undefined ? undefined : standingOf(walk, id, todayIn(zone));
  return {
    ...{ isDone, ask, go: () => go(at + 1) },
    /** Nothing is left to finish where it is deleted, and it is asked for the next step first. */
    canFinish: !!task && standing !== "deleted" && !ask,
    finish: () => {
      if (id === undefined || !task || isWaiting) return;
      if (isDone) return go(at + 1);
      const by = records.complete({ kind: "task", id }, true);
      if (!stepsOf(task).length) return go(at + 1);
      setWaits(id);
      change({ finishing: { ...finishing, [id]: by } });
    },
    postpone: (day: Day) => {
      if (id === undefined || isWaiting) return;
      records.editAll([id], { kind: "task", column: "due" }, day, { isNamed: true });
      change({ moved: { ...walk.moved, [id]: day } }, at + 1);
    },
    /** They said the next step of the deal, or skipped it. */
    answered: () => {
      const { [id!]: deal, ...left } = asks;
      // The page of the deal has nothing more to ask.
      if (deal) questions.answered(deal.id);
      change({ asks: left }, at + 1);
    },
  };
}

/** What they do with it stays in its place for the next one, so that the keyboard stays there too. */
function Card({
  walk,
  id,
  step,
  isNarrow,
}: {
  walk: Walk;
  id: string;
  step: Steps;
  isNarrow: boolean;
}) {
  const { records, me, zone } = useSource();
  const { tasks } = useCrm();
  const task = useSeen(records, id) as TaskData | undefined;
  useActs(records);
  const isMissing = useOf(records, id, () => records.isMissing(id));
  const today = useToday(zone);
  const [day, owner] = [
    useCell(records, { kind: "task", id, column: "due" }).state,
    useCell(records, { kind: "task", id, column: "owner" }).state,
  ];
  const isOwn = !!(day ?? owner);
  const { setWalk } = tasks;
  useEffect(() => {
    if (isOwn) setWalk((now) => ({ ...now, own: { ...now.own, [id]: true } }));
  }, [isOwn, setWalk, id]);
  const standing = standingOf(walk, id, today);
  const isOther = isPassed(walk, id, today, me);
  if (!task && !isMissing)
    return (
      <div aria-label="Loading…" role="status" className="flex flex-col gap-3 p-(--space-4)">
        <span className="skeleton h-5 w-56 rounded-xs" />
        <span className="skeleton h-3 w-32 rounded-xs" />
      </div>
    );
  return (
    <div className="flex shrink-0 flex-col gap-(--space-3) p-(--space-4)">
      <PassedOver walk={walk} />
      {standing === "deleted" || !task ? (
        <>
          <p className="type-title text-lg text-text-3 line-through wrap-anywhere max-sm:line-clamp-4">
            {task?.title ?? "An erased task"}
          </p>
          <TypedMeanwhile id={id} />
        </>
      ) : (
        <>
          <WalkTitle key={id} id={id} />
          <div className="-ml-1 flex flex-wrap items-center gap-2">
            <TaskDay
              key={id}
              {...{ id }}
              due={task.due}
              finished={task.finished_at}
              align="start"
            />
            <OwnerButton key={`owner ${id}`} {...{ id }} owner={task.owner} align="start" />
            {!isNarrow && <AboutTask key={`about ${id}`} id={id} />}
          </div>
        </>
      )}
      {isOther && (
        <p role="status" className="text-pretty text-text-2">
          <Happened {...{ walk, id }} isHere />
        </p>
      )}
      {standing === "unsaved" && <Unsaved id={id} />}
      <Buttons {...{ walk, id, step, task }} isGone={standing === "deleted" || !task} />
    </div>
  );
}

/** The words that somebody typed into the title of a task while a colleague deleted it. */
function TypedMeanwhile({ id }: { id: string }) {
  const { records } = useSource();
  const cell = useCell(records, { kind: "task", id, column: "line" });
  return (
    <>
      {needsYou(cell) && <p className="wrap-anywhere">{readTask(cell.text).title}</p>}
      <TaskNotices id={id} />
    </>
  );
}

/** What they can do with it, or the question for the next step of its deal. */
function Buttons({
  step,
  task,
  isGone,
}: {
  step: Steps;
  task: TaskData | undefined;
  isGone: boolean;
}) {
  const { zone } = useSource();
  const outline = { variant: "outline", className: "max-sm:h-11" } as const;
  if (isGone)
    return (
      <Button className="self-start max-sm:h-11" onClick={step.go}>
        Next
      </Button>
    );
  if (step.ask) return <NextStep deal={step.ask} owner={task?.owner ?? null} on={step.answered} />;
  // Tomorrow is the day after the one on which they press.
  const now = () => todayIn(zone);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button className="max-sm:h-11" title="Done  D" onClick={step.finish}>
        <Check aria-hidden /> {step.isDone ? "Done and next" : "Done"}
      </Button>
      {!step.isDone && (
        <>
          <Button {...outline} onClick={() => step.postpone(addDays(now(), 1))}>
            Tomorrow
          </Button>
          <Button {...outline} onClick={() => step.postpone(readDay("next week", now())!)}>
            Next week
          </Button>
          <DayPicker
            value=""
            align="start"
            pick={step.postpone}
            aria-label="Another date"
            title="Another date"
            className={cn(
              buttonVariants({ variant: "outline" }),
              "w-(--ctl) px-0 max-sm:size-11 [&_svg]:size-4",
            )}
          >
            <CalendarClock aria-hidden />
          </DayPicker>
        </>
      )}
    </div>
  );
}

/** What finishing the task left open: its deal has nothing that somebody has to do next. */
function NextStep({
  deal,
  owner,
  on,
}: {
  deal: Named;
  owner: string | null;
  /** They said it, or go on without one. */
  on: () => void;
}) {
  const onKeyDown = useUndoWhileEmpty();
  const doer = useDoer();
  return (
    <div
      role="group"
      aria-label="Next step"
      {...{ onKeyDown }}
      className="flex flex-col rounded-lg border border-hair-2 bg-card px-(--space-3) pt-(--space-2-5) shadow-(--sh-card)"
    >
      <p className="font-medium">What is the next step?</p>
      <AddTask
        about={deal}
        label="Next step"
        autoFocus
        onAdded={on}
        className="border-b-0"
        owner={doer(owner)}
      />
      <Button
        variant="ghost"
        size="sm"
        className="mb-(--space-2) -ml-2 self-start font-normal text-text-2 max-sm:h-11"
        onClick={on}
      >
        Skip
      </Button>
    </div>
  );
}

/** Everything that the task is about, where that can be changed. */
function AboutTask({ id }: { id: string }) {
  const { fields } = useFields(useSource().records, "task");
  const about = fields?.find(({ field }) => field === "about");
  if (about?.type !== "link") return null;
  return <AboutKnown {...{ id }} is={about} most={about.most ?? 1} />;
}
function AboutKnown({ id, is, most }: { id: string; is: Link; most: number }) {
  const { records } = useSource();
  const at = { kind: "task", id, column: cellOf.all("about") };
  const ids = linesOf(useCell(records, at).text);
  const set = (next: string[]) => records.set(at, next.join("\n"));
  return (
    <About
      {...{ ids, is, most }}
      add={(one) => set([...ids, one.id])}
      remove={(gone) => set(ids.filter((one) => one !== gone))}
    />
  );
}
function WithoutRecord({ walk, id }: { walk: Walk; id: string }) {
  const { zone } = useSource();
  // Nobody links a task that is gone.
  if (standingOf(walk, id, todayIn(zone)) === "deleted") return null;
  return (
    <div className="m-auto flex flex-col items-center gap-(--space-3) p-(--space-6) text-center text-text-2">
      <p>Not linked to a record yet.</p>
      <AboutTask id={id} />
    </div>
  );
}
