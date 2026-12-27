// PROTOTYPE ONLY. A task as one line, and the line that adds one. The page Tasks, a record and
// its overview draw them from here.
import { Plus, X } from "lucide-react";
import { useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { addLine, setLine, lineOf, told } from "./actions";
import { dayLabel, fullDate } from "./dates";
import { Due, Tick } from "./fields";
import { MemberMark, RecordLink } from "./marks";
import { deleteTask, setTask, type Ref, type Task } from "./model";
import { readLine } from "./when";
import { memberChoices, Pick, PickDay } from "./pickers";

export function TaskLine({
  task,
  about = true,
  className,
}: {
  task: Task;
  /** Say what it is about, where that is not plain from the page. */
  about?: boolean;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [day, setDay] = useState(false);
  const [owner, setOwner] = useState(false);
  const done = task.done !== undefined;
  return (
    <li
      className={cn(
        "group/task relative flex min-h-(--line-h) items-center gap-(--space-2-5) border-b border-hair hover:bg-(--wash-hover)",
        className,
      )}
    >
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
            if (event.key === "Escape") setEditing(false);
          }}
          onBlur={(event) => {
            if (event.currentTarget.value !== lineOf(task.title, task.due))
              setLine(task.id, event.currentTarget.value);
            setEditing(false);
          }}
          className="h-(--ctl-sm) min-w-0 flex-1 rounded-md bg-popover px-1.5 outline-2 outline-ring outline-solid"
        />
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className={cn(
            "min-w-0 truncate rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
            done && "text-text-3 line-through",
          )}
        >
          {task.title}
        </button>
      )}
      {!editing && about && task.about[0] && (
        <span className="flex min-w-0 shrink-[2] text-text-2 @max-md:hidden">
          <RecordLink to={task.about[0]} />
        </span>
      )}
      <span className="ml-auto flex shrink-0 items-center gap-2">
        <button
          type="button"
          aria-label={`Delete ${task.title}`}
          onClick={() => told(`${task.title} is deleted`, deleteTask(task.id))}
          className="hidden size-6 place-items-center rounded-md text-icon outline-none group-focus-within/task:grid group-hover/task:grid hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3.5" />
        </button>
        <Popover open={day} onOpenChange={setDay}>
          <PopoverTrigger
            render={
              <button
                type="button"
                aria-label={task.due ? `Due ${fullDate(task.due)}` : "Add a day"}
                className="flex h-6 min-w-14 items-center justify-end rounded-md px-1 outline-none hover:bg-(--wash-on) focus-visible:ring-2 focus-visible:ring-ring"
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
          <PopoverContent align="end" className="w-60">
            <PickDay
              value={task.due}
              onPick={(next) => {
                setTask(task.id, { due: next ?? undefined });
                setDay(false);
              }}
            />
          </PopoverContent>
        </Popover>
        <Popover open={owner} onOpenChange={setOwner}>
          <PopoverTrigger
            render={
              <button
                type="button"
                aria-label="Give it to somebody"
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
                setOwner(false);
              }}
            />
          </PopoverContent>
        </Popover>
      </span>
    </li>
  );
}

/** "Send proposal, Friday" and Enter. The day it understood stands at the end of the line. */
export function AddTask({
  about = [],
  owner,
  placeholder = "Send proposal, Friday",
  label = "Add a task",
  autoFocus = false,
  className,
}: {
  about?: Ref[];
  owner?: string;
  placeholder?: string;
  label?: string;
  autoFocus?: boolean;
  className?: string;
}) {
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const read = readLine(text);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (addLine(text, about, owner)) setText("");
        input.current?.focus();
      }}
      className={cn(
        "flex min-h-(--line-h) items-center gap-(--space-2-5) border-b border-hair focus-within:border-hair-3",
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
        placeholder={placeholder}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            setText("");
            event.currentTarget.blur();
          }
        }}
        className="h-(--line-h) min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint"
      />
      {read.due && (
        <span className="shrink-0 rounded-(--r-sm) bg-(--wash-on) px-1.5 py-0.5 text-xs">
          {dayLabel(read.due)}
        </span>
      )}
    </form>
  );
}
