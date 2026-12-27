// PROTOTYPE ONLY. A task as one line, and the line that adds one. The page Tasks, a record and
// its overview draw them from here.
import { CalendarDays, Plus, Trash2, X } from "lucide-react";
import { useRef, useState, type MouseEvent } from "react";

import { cn } from "@/lib/utils";

import { Checkbox } from "../../ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { AddAbout } from "./about-picker";
import { lineOf, setLine, told } from "./actions";
import { dayLabel, fullDate } from "./dates";
import { Due, Tick } from "./fields";
import { Actor, MemberMark, RecordLink, RecordMark } from "./marks";
import { addTask, deleteTask, recordIn, setTask, useCrm, type Ref, type Task } from "./model";
import { memberChoices, Pick, PickDay } from "./pickers";
import { namedIn, readLine } from "./when";

/** The day of a task, which a press changes. */
export function DayButton({ task, align = "end" }: { task: Task; align?: "start" | "end" }) {
  const [open, setOpen] = useState(false);
  const done = task.done !== undefined;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            data-fixed
            type="button"
            aria-label={task.due ? `Due ${fullDate(task.due)}` : "Add a date"}
            className="flex h-(--ctl-xs) min-w-14 items-center justify-end rounded-md px-1 outline-none hover:bg-(--wash-on) focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-(--wash-on)"
          />
        }
      >
        {done ? (
          <span className="text-text-3">{dayLabel(task.done ?? "")}</span>
        ) : task.due ? (
          <Due day={task.due} />
        ) : (
          <span className="text-text-3">No date</span>
        )}
      </PopoverTrigger>
      <PopoverContent align={align} className="w-60">
        <PickDay
          value={task.due}
          onPick={(next) => {
            setTask(task.id, { due: next ?? undefined });
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

export function OwnerButton({ task }: { task: Task }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            data-fixed
            type="button"
            aria-label="Assign"
            title="Assign"
            className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        }
      >
        <MemberMark id={task.owner} />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-52 p-1">
        <Pick
          choices={memberChoices()}
          value={[task.owner]}
          onPick={([id]) => {
            if (id) setTask(task.id, { owner: id });
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

export function TaskLine({
  task,
  about = true,
  picked,
  onPick,
  picking = false,
  className,
}: {
  task: Task;
  /** Say what it is about, where that is not plain from the page. */
  about?: boolean;
  /** Where several can be ticked at once. */
  picked?: boolean;
  onPick?: (event: MouseEvent) => void;
  /** Where there is no room beside the line, the boxes stand there only while somebody ticks. */
  picking?: boolean;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const done = task.done !== undefined;
  const [first, ...more] = task.about;
  return (
    <li
      {...(onPick ? { "data-task-row": task.id, tabIndex: -1, "aria-label": task.title } : {})}
      className={cn(
        "group/task relative flex min-h-(--line-h) items-center gap-(--space-2-5) border-b border-hair outline-none hover:bg-(--wash-hover) focus-visible:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        picked && "bg-(--wash-on) hover:bg-(--wash-on)",
        className,
      )}
    >
      {onPick && (
        <span
          className={cn(
            "grid shrink-0 place-items-center @lg:absolute @lg:inset-y-0 @lg:-left-8 @lg:w-8 @lg:opacity-0 @lg:group-focus-within/task:opacity-100 @lg:group-hover/task:opacity-100 @lg:group-focus/task:opacity-100",
            picked && "@lg:opacity-100",
            !picking && "@max-lg:hidden",
          )}
        >
          <Checkbox
            checked={picked ?? false}
            aria-label={`Select ${task.title}`}
            onClick={onPick}
          />
        </span>
      )}
      <Tick task={task} />
      {editing ? (
        <input
          autoFocus
          aria-label="Task"
          defaultValue={lineOf(task.title, task.due)}
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") {
              event.preventDefault();
              event.currentTarget.value = lineOf(task.title, task.due);
              event.currentTarget.blur();
            }
          }}
          onBlur={(event) => {
            const { value } = event.currentTarget;
            // Without a change the day keeps its year, which the line does not say.
            if (value.trim() && value !== lineOf(task.title, task.due)) setLine(task.id, value);
            setEditing(false);
          }}
          className="h-(--ctl-sm) min-w-0 flex-1 rounded-md bg-popover px-1.5 outline-2 outline-ring outline-solid"
        />
      ) : (
        <span
          className={cn(
            "flex min-w-0 items-center gap-x-(--space-2-5)",
            // On the page of all tasks a narrow line still says what it is about.
            onPick && "@max-lg:flex-col @max-lg:items-start @max-lg:py-(--space-2)",
          )}
        >
          <button
            data-fixed
            type="button"
            onClick={() => setEditing(true)}
            title={task.title}
            className={cn(
              "max-w-full min-w-0 truncate rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
              done && "text-text-3 line-through",
            )}
          >
            {task.title}
          </button>
          {about && first && (
            <span
              className={cn(
                "flex max-w-full min-w-16 shrink-[2] items-center gap-1 text-text-2",
                !onPick && "@max-lg:hidden",
              )}
            >
              <RecordLink to={first} />
              {more.length > 0 && <span className="shrink-0 text-text-3">+{more.length}</span>}
            </span>
          )}
        </span>
      )}
      {!editing && task.by.type !== "person" && (
        <span className="shrink-0" title={`Added by ${task.by.name}`}>
          <Actor who={task.by} />
        </span>
      )}
      {!editing && about && !first && !done && (
        <AddAbout
          value={[]}
          onPick={(ref) => setTask(task.id, { about: [ref] })}
          className="opacity-0 group-hover/task:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100 @max-lg:hidden"
        />
      )}
      <span className="ml-auto flex shrink-0 items-center gap-2">
        <button
          data-changes
          type="button"
          aria-label={`Delete ${task.title}`}
          title="Delete"
          onClick={() => told(`${task.title} is deleted`, deleteTask(task.id))}
          className="hidden size-(--ctl-xs) place-items-center rounded-md text-icon outline-none group-focus-within/task:grid group-hover/task:grid hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Trash2 className="size-3.5" />
        </button>
        <DayButton task={task} />
        <OwnerButton task={task} />
      </span>
    </li>
  );
}

/**
 * "Send proposal to Halden, Friday" and Enter. The record and the day it understood stand at the
 * end of the line, where both can be changed or taken off.
 */
export function AddTask({
  about,
  owner,
  placeholder,
  label = "Add a task",
  autoFocus = false,
  onAdded,
  className,
}: {
  /** The record it is for. Without one the line is read for a name. */
  about?: Ref[];
  owner?: string;
  placeholder?: string;
  label?: string;
  autoFocus?: boolean;
  onAdded?: () => void;
  className?: string;
}) {
  const data = useCrm();
  const [text, setText] = useState("");
  // What somebody chose by hand, instead of what the line says. `null` is nothing at all.
  const [record, setRecord] = useState<Ref | null | undefined>();
  const [day, setDay] = useState<string | null | undefined>();
  const [picking, setPicking] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const read = readLine(text);
  const due = day === null ? undefined : (day ?? read.due);
  const guess = about || !text.trim() ? undefined : namedIn(data, text)[0];
  const ref = record === null ? undefined : (record ?? guess);
  const rec = recordIn(data, ref);
  const clear = () => {
    setText("");
    setRecord(undefined);
    setDay(undefined);
  };
  const chip =
    "flex h-(--ctl-xs) min-w-0 shrink-0 items-center gap-1.5 rounded-md bg-(--wash-on) pl-1.5 text-xs";
  const off = (name: string, run: () => void) => (
    <button
      type="button"
      aria-label={name}
      title={name}
      onClick={() => {
        run();
        input.current?.focus();
      }}
      className="grid h-full w-5 place-items-center rounded-md text-icon outline-none hover:text-foreground max-sm:w-9 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <X className="size-3" />
    </button>
  );
  return (
    <form
      data-changes
      onSubmit={(event) => {
        event.preventDefault();
        // A day that is not wanted stays in the words.
        const title = day === null ? text.trim() : read.title;
        if (title) {
          addTask({
            title,
            due,
            about: about ?? (ref ? [ref] : []),
            ...(owner ? { owner } : {}),
          });
          clear();
          onAdded?.();
        }
        input.current?.focus();
      }}
      className={cn(
        "flex min-h-(--line-h) flex-wrap items-center gap-x-(--space-2-5) border-b border-hair focus-within:border-hair-3",
        className,
      )}
    >
      <Plus className="size-4 shrink-0 text-icon" aria-hidden />
      <input
        ref={input}
        data-crm-task=""
        autoFocus={autoFocus}
        value={text}
        aria-label={label}
        placeholder={
          placeholder ??
          // Where Halden is not known, its name would only puzzle.
          (about || !data.records["company:halden"]
            ? "Send proposal, Friday"
            : "Send proposal to Halden, Friday")
        }
        onChange={(event) => {
          setText(event.target.value);
          if (!event.target.value) clear();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            clear();
            event.currentTarget.blur();
          }
        }}
        className="h-(--line-h) min-w-40 flex-1 bg-transparent outline-none placeholder:text-faint"
      />
      {text.trim() && (
        <span className="flex min-w-0 items-center gap-1">
          {rec ? (
            <span className={chip}>
              <RecordMark rec={rec} size="xs" />
              <span className="max-w-40 truncate">{rec.name}</span>
              {off(`Not about ${rec.name}`, () => setRecord(null))}
            </span>
          ) : (
            !about && <AddAbout value={[]} onPick={setRecord} />
          )}
          {due ? (
            <span className={chip} title={fullDate(due)}>
              <CalendarDays className="size-3.5 shrink-0 text-icon" aria-hidden />
              {dayLabel(due)}
              {off("No date", () => setDay(null))}
            </span>
          ) : (
            <Popover open={picking} onOpenChange={setPicking}>
              <PopoverTrigger
                render={
                  <button
                    type="button"
                    aria-label="Add a date"
                    title="Add a date"
                    className="grid size-(--ctl-xs) place-items-center rounded-md text-icon outline-none hover:bg-(--wash-on) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  />
                }
              >
                <CalendarDays className="size-3.5" />
              </PopoverTrigger>
              <PopoverContent align="end" className="w-60">
                <PickDay
                  value={undefined}
                  onPick={(next) => {
                    setDay(next);
                    setPicking(false);
                  }}
                />
              </PopoverContent>
            </Popover>
          )}
        </span>
      )}
    </form>
  );
}
