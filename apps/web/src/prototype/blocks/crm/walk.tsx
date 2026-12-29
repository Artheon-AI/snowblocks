// PROTOTYPE ONLY. Going through tasks one after another: the task and what to do with it on one
// side, its record on the other. J and K go on and back, D is done.
import { ArrowLeft, Check, ChevronLeft, ChevronRight, CalendarClock } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { useDevice } from "../../nav";
import { useHeldState } from "../../state";
import { Button } from "../../ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { About } from "./about-picker";
import { askNext, finish, told } from "./actions";
import { at, dayLabel, readDate } from "./dates";
import { nextStep } from "./derive";
import { Due } from "./fields";
import { RecordMark } from "./marks";
import { crm, isOpen, recordIn, setTask, useCrm, type Ref, type Task } from "./model";
import { PickDay } from "./pickers";
import CrmRecord from "./record";
import { AddTask, DayButton, OwnerButton } from "./task-line";

export function Walk({ ids, close }: { ids: string[]; close: () => void }) {
  const data = useCrm();
  const phone = useDevice() === "phone";
  const [index, setIndex] = useHeldState("walk/index", 0);
  const [moved, setMoved] = useHeldState<Record<string, string>>("walk/moved", {});
  /** A deal that was left without a next step by the task that was just done. */
  const [asking, setAsking] = useState<Ref | null>(null);
  const all = ids.flatMap((id) => data.tasks[id] ?? []);
  const task = all[index];
  const over = index >= all.length;
  const go = (to: number) => {
    setAsking(null);
    setIndex(Math.max(0, Math.min(all.length, to)));
  };
  const done = (one: Task) => {
    if (one.done) return go(index + 1);
    finish(one.id);
    // The question for the next step is asked here, so the page beside it does not ask again.
    askNext(null);
    const deal = one.about.find((ref) => {
      const rec = recordIn(crm(), ref);
      return rec?.kind === "deal" && isOpen(crm(), rec) && !nextStep(crm(), ref);
    });
    if (deal) setAsking(deal);
    else go(index + 1);
  };
  const postpone = (one: Task, day: string | null) => {
    told(
      day ? `${one.title} moved to ${dayLabel(day)}` : `${one.title} has no date now`,
      setTask(one.id, { due: day ?? undefined }),
    );
    setMoved({ ...moved, [one.id]: day ? dayLabel(day) : "No date" });
    go(index + 1);
  };

  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  useEffect(() => {
    keys.current = (event) => {
      const { target } = event;
      if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || target.closest("input, textarea, [role=dialog], [role=menu]"))
      )
        return;
      const key = event.key.toLowerCase();
      if (key === "j") go(index + 1);
      else if (key === "k") go(index - 1);
      else if (key === "d" && task) done(task);
      else if (key === "escape") close();
      else return;
      event.preventDefault();
    };
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);

  if (over) {
    const finished = all.filter((one) => one.done).length;
    const later = all.filter((one) => !one.done && moved[one.id]).length;
    const left = all.length - finished - later;
    return (
      <div className="m-auto flex max-w-sm flex-col items-center gap-(--space-4) p-(--space-6) text-center">
        <span className="grid size-10 place-items-center rounded-full bg-(--wash-on) text-mark-green">
          <Check className="size-5" aria-hidden />
        </span>
        <div className="flex flex-col gap-1">
          <h2 className="type-title text-lg">All done</h2>
          <p className="text-pretty text-text-2 tabular-nums">
            {[
              finished && `${String(finished)} done`,
              later && `${String(later)} moved to later`,
              left && `${String(left)} still open`,
            ]
              .filter(Boolean)
              .join(", ")}
          </p>
        </div>
        <div className="flex gap-2">
          {left > 0 && (
            <Button
              variant="outline"
              onClick={() => go(all.findIndex((one) => !one.done && !moved[one.id]))}
            >
              Back to open tasks
            </Button>
          )}
          <Button onClick={close}>All tasks</Button>
        </div>
      </div>
    );
  }
  if (!task) return null;
  const [about] = task.about;
  const bar = (
    <div className="flex h-[calc(var(--ctl-lg)+4px)] shrink-0 items-center gap-1 border-b border-hair px-(--space-2)">
      <Button variant="ghost" size="sm" onClick={close} title="All tasks  Esc">
        <ArrowLeft data-icon="inline-start" />
        All tasks
      </Button>
      <span className="ml-auto pr-1 text-text-2 tabular-nums">
        {index + 1} of {all.length}
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Previous task"
        title="Previous  K"
        disabled={index === 0}
        onClick={() => go(index - 1)}
      >
        <ChevronLeft />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Next task"
        title="Next  J"
        onClick={() => go(index + 1)}
      >
        <ChevronRight />
      </Button>
    </div>
  );
  const card = (
    <div className="flex shrink-0 flex-col gap-(--space-3) p-(--space-4)">
      <TaskTitle key={task.id} task={task} />
      <div className="-ml-1 flex flex-wrap items-center gap-2">
        <DayButton task={task} align="start" />
        <OwnerButton task={task} />
        {!phone && (
          <About value={task.about} onChange={(refs) => setTask(task.id, { about: refs })} />
        )}
      </div>
      {asking ? (
        <div className="flex flex-col rounded-lg border border-hair-2 bg-card px-(--space-3) pt-(--space-2-5) shadow-(--sh-card)">
          <p className="font-medium">What is the next step?</p>
          <AddTask
            about={[asking]}
            autoFocus
            label="Next step"
            owner={task.owner}
            onAdded={() => go(index + 1)}
            className="border-b-0"
          />
          <Button
            variant="ghost"
            size="sm"
            className="mb-(--space-2) -ml-2 self-start font-normal text-text-2"
            onClick={() => go(index + 1)}
          >
            Skip
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button data-changes onClick={() => done(task)} title="Done  D">
            <Check data-icon="inline-start" />
            {task.done ? "Done and next" : "Done"}
          </Button>
          {!task.done && (
            <>
              <Button data-changes variant="outline" onClick={() => postpone(task, at(1))}>
                Tomorrow
              </Button>
              <Button
                data-changes
                variant="outline"
                onClick={() => postpone(task, readDate("next week") ?? at(7))}
              >
                Next week
              </Button>
              <Postpone onPick={(day) => postpone(task, day)} />
            </>
          )}
        </div>
      )}
    </div>
  );
  return (
    <div
      className="flex min-h-0 flex-1 max-sm:flex-col"
      {...(about ? { "data-front": about } : {})}
    >
      <div className="flex w-88 shrink-0 flex-col border-r border-hair max-sm:w-full max-sm:border-r-0 max-sm:border-b">
        {bar}
        {card}
        {!phone && (
          <ol className="min-h-0 flex-1 overflow-y-auto border-t border-hair p-(--space-2)">
            {all.map((one, position) => {
              const rec = recordIn(data, one.about[0]);
              return (
                <li key={one.id}>
                  <button
                    type="button"
                    aria-current={position === index ? "true" : undefined}
                    onClick={() => go(position)}
                    className={cn(
                      "flex min-h-(--item-h) w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring",
                      position === index && "bg-(--wash-on) hover:bg-(--wash-on)",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "grid size-4 shrink-0 place-items-center rounded-full border",
                        one.done
                          ? "border-transparent bg-mark-green text-background"
                          : "border-hair-3 text-transparent",
                      )}
                    >
                      <Check className="size-2.5" strokeWidth={3} />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className={cn("truncate", one.done && "text-text-3 line-through")}>
                        {one.title}
                      </span>
                      {rec && (
                        <span className="flex min-w-0 items-center gap-1.5 text-text-3">
                          <RecordMark rec={rec} size="xs" />
                          <span className="truncate">{rec.name}</span>
                        </span>
                      )}
                    </span>
                    {one.done ? (
                      <span className="shrink-0 text-text-3">Done</span>
                    ) : (
                      <Due day={one.due} />
                    )}
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {about ? (
          <CrmRecord key={about} recordRef={about} mode="page" />
        ) : (
          <div className="m-auto flex flex-col items-center gap-(--space-3) p-(--space-6) text-center text-text-2">
            Not linked to a record yet.
            <About value={[]} onChange={(refs) => setTask(task.id, { about: refs })} />
          </div>
        )}
      </div>
    </div>
  );
}

function TaskTitle({ task }: { task: Task }) {
  return (
    <textarea
      rows={1}
      key={task.title}
      defaultValue={task.title}
      aria-label="Task"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
        if (event.key === "Escape") {
          event.currentTarget.value = task.title;
          event.currentTarget.blur();
        }
      }}
      onBlur={(event) => {
        const title = event.target.value.replace(/\s+/g, " ").trim();
        if (title && title !== task.title) setTask(task.id, { title });
        else event.target.value = task.title;
      }}
      className="-mx-1.5 field-sizing-content resize-none rounded-md bg-transparent px-1.5 type-title text-lg outline-none hover:bg-(--wash-hover) focus:bg-popover focus:outline-2 focus:outline-ring focus:outline-solid"
    />
  );
}

function Postpone({ onPick }: { onPick: (day: string | null) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            data-changes
            variant="outline"
            size="icon"
            aria-label="Another date"
            title="Another date"
          />
        }
      >
        <CalendarClock />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60">
        <PickDay
          value={undefined}
          onPick={(day) => {
            setOpen(false);
            onPick(day);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
