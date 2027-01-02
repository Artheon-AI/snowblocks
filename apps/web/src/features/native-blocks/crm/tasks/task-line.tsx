import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type Ref } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { AddOne } from "@/features/records/about";
import { needsYou } from "@/features/records/notice";
import { useSource } from "@/features/records/source";
import { cn } from "@/lib/utils";
import { readTask } from "@/features/native-blocks/crm/entries";
import { useCell, useColumn, useSeen } from "@/sync/records/use-records";
import { EditTask } from "./edit-task";
import { AboutElsewhere, TaskAbout } from "./task-about";
import { TaskNotices } from "./task-notices";
import { TaskDay } from "./task-day";
import { AddedBy, OwnerButton, OwnerOf } from "./task-people";
import type { TaskData } from "./tasks-of";
import { Tick } from "./tick";

/** What a page gives its lines, if somebody can tick several of them there. */
export type Picking = {
  isPicked: boolean;
  /** A line without room beside it has its box only while somebody ticks. */
  isPicking: boolean;
  /** Missing for whoever only reads. */
  pick: ((id: string, isStretch: boolean) => void) | undefined;
};

/** What the page of a record gives its lines. */
export type OnRecord = {
  /** The record. The line does not say that one again. */
  without?: string | undefined;
  /** Hears that somebody finished it here, and what that is called. */
  finished?: ((act: string) => void) | undefined;
  /** Hears that somebody types in the line, and that they left it. */
  editing?: ((is: boolean) => void) | undefined;
};

/** With the border below it a line is as high as every other. */
const row = "flex min-h-[calc(var(--line-h)-1px)] items-center gap-(--space-2-5)";
/** A line of which nothing is known yet. */
export const Coming = () => (
  <div className={row}>
    <span className="skeleton size-4 shrink-0 rounded-full" />
    <span className="skeleton h-3 w-48 rounded-xs" />
  </div>
);
/** All that a task is about, as one cell. */
const aboutOf = (id: string) => ({ kind: "task", id, column: "about*" });

/**
 * A task as one line, the same wherever tasks are: the box that finishes it, what it is about, its
 * day and its person. It reads the task by its ID and does what the person does by itself. The
 * list around it says only where it stands.
 */
export function TaskLine({
  id,
  without,
  finished: hears,
  editing: tells,
  picking,
  className,
  line,
}: {
  id: string;
  /** On the page of all tasks. */
  picking?: Picking | undefined;
  className?: string | undefined;
  line?: Ref<HTMLLIElement> | undefined;
} & OnRecord) {
  const { records, canEdit } = useSource();
  const task = useSeen(records, id) as TaskData | undefined;
  const [isEditing, setEditing] = useState(false);
  useEffect(() => {
    if (!isEditing || !tells) return;
    tells(true);
    return () => tells(false);
  }, [isEditing, tells]);
  /** Whoever left the field with a key goes on from the title. */
  const [isBack, setBack] = useState(false);
  const named = useRef<HTMLButtonElement>(null);
  // What was refused stands here still, with the reason below it.
  const cell = useCell(records, { kind: "task", id, column: "line" });
  const is = useColumn(records, aboutOf(id))?.is;
  const own = {
    ref: line,
    "data-id": id,
    ...(task && { "data-read": "" }),
    ...{ "data-task": id, "data-spot": id, tabIndex: -1 },
  };
  const look = cn(
    "group/task relative border-b border-hair -outline-offset-2 hover:bg-(--wash-hover) focus-visible:bg-(--wash-hover)",
    picking?.isPicked && "bg-(--wash-on) hover:bg-(--wash-on)",
    className,
  );
  if (!task)
    return (
      <li {...own} aria-label="Loading…" className={look}>
        <Coming />
      </li>
    );
  const { owner, finished_at: finished, added_by: by, added_with: agent } = task;
  const said = needsYou(cell)
    ? readTask(cell.text)
    : { title: task.title, day: task.due ?? undefined };
  const { day: due } = said;
  const title = said.title || "No name";
  const about = task.about ?? [];
  const { isPicked = false, isPicking = false, pick } = picking ?? {};
  return (
    <li {...own} aria-label={title} className={look}>
      <div className={row}>
        {pick && (
          <span
            className={cn(
              "grid shrink-0 place-items-center @lg:absolute @lg:inset-y-0 @lg:-left-8 @lg:w-8 @lg:opacity-0 @lg:group-focus-within/task:opacity-100 @lg:group-hover/task:opacity-100 @lg:group-focus/task:opacity-100",
              isPicked && "@lg:opacity-100",
              !isPicking && "@max-lg:hidden",
            )}
            // With Shift the browser would mark the words of all lines between.
            onMouseDown={(event) => event.shiftKey && event.preventDefault()}
          >
            <Checkbox
              checked={isPicked}
              aria-label={`Select ${title}`}
              onClick={(event) => pick(id, event.shiftKey)}
            />
          </span>
        )}
        <Tick {...{ id, title }} isDone={!!finished} finished={hears} />
        {isEditing ? (
          <EditTask
            {...{ id }}
            done={(isByKey) => {
              setBack(isByKey);
              setEditing(false);
            }}
          />
        ) : (
          <>
            <span
              className={cn(
                "flex min-w-0 items-center gap-x-(--space-2-5)",
                // On the page of all tasks a narrow line still says what it is about.
                picking && "@max-lg:flex-col @max-lg:items-start @max-lg:py-(--space-2)",
              )}
            >
              {canEdit ? (
                <button
                  type="button"
                  ref={named}
                  title={title}
                  autoFocus={isBack}
                  onClick={() => setEditing(true)}
                  className={cn(
                    "max-w-full min-w-0 truncate rounded-sm text-left",
                    finished && "text-text-3 line-through",
                  )}
                >
                  {title}
                </button>
              ) : (
                <span
                  title={title}
                  className={cn(
                    "max-w-full min-w-0 truncate",
                    finished && "text-text-3 line-through",
                  )}
                >
                  {title}
                </span>
              )}
              {about.length > 0 &&
                (without === undefined ? (
                  <TaskAbout about={about} />
                ) : (
                  <AboutElsewhere {...{ about, without }} />
                ))}
            </span>
            <AddedBy {...{ by, agent }} />
            {canEdit &&
              !task.about?.length &&
              !finished &&
              without === undefined &&
              is?.type === "link" && (
                <AddOne
                  is={is}
                  add={(one) => {
                    records.set(aboutOf(id), one.id);
                    // The "+" goes, and whoever used it goes on in the same line.
                    setTimeout(() => named.current?.focus());
                  }}
                  // Without a pointer it is there once something in the line has the keyboard.
                  className="opacity-0 group-focus-within/task:opacity-100 group-hover/task:opacity-100 aria-expanded:opacity-100 @max-lg:hidden @max-lg:group-focus-within/task:flex"
                />
              )}
          </>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-2">
          {canEdit && (
            <button
              type="button"
              aria-label={`Delete ${title}`}
              title="Delete"
              onClick={() => records.delete({ kind: "task", id })}
              className="relative hidden size-(--ctl-xs) place-items-center rounded-md text-icon group-focus-within/task:grid group-hover/task:grid hover:text-foreground max-sm:after:absolute max-sm:after:-inset-2.5"
            >
              <Trash2 aria-hidden className="size-3.5" />
            </button>
          )}
          <TaskDay {...{ due, finished }} id={canEdit ? id : undefined} />
          {canEdit ? <OwnerButton {...{ id, owner }} /> : <OwnerOf owner={owner} />}
        </span>
      </div>
      {canEdit && <TaskNotices id={id} />}
    </li>
  );
}
