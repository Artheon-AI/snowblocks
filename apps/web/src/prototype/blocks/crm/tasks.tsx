// PROTOTYPE ONLY. The page Tasks: what is late, today, coming up and without a date, for you or
// for everyone. Several can be ticked and changed at once, and those of today gone through one
// after another with their record beside them.
import { CalendarClock, Check, ListChecks, Play, Trash2, UserRound, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { openRecord } from "../../nav";
import { Button } from "../../ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { told } from "./actions";
import { dayLabel, daysTo } from "./dates";
import { sortTasks } from "./derive";
import { firstName } from "./marks";
import { deleteTasks, MY_ID, setTasks, stamp, useCrm, type Task } from "./model";
import { memberChoices, Pick, PickDay } from "./pickers";
import { MeetingLine, meetingsToday } from "./record/brief";
import { takeNotes } from "./record/notes";
import { AddTask, TaskLine } from "./task-line";
import { Walk } from "./walk";

const GROUPS: [name: string, test: (task: Task) => boolean][] = [
  ["Overdue", (task) => !task.done && task.due !== undefined && daysTo(task.due) < 0],
  ["Today", (task) => !task.done && task.due !== undefined && daysTo(task.due) === 0],
  ["Upcoming", (task) => !task.done && task.due !== undefined && daysTo(task.due) > 0],
  ["No date", (task) => !task.done && task.due === undefined],
  ["Done", (task) => task.done !== undefined],
];

export function Tasks() {
  const data = useCrm();
  const [whose, setWhose] = useState<"mine" | "all">("mine");
  const [done, setDone] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  // On a phone the boxes come with a press, beside a wide line they are always near.
  const [picking, setPicking] = useState(false);
  const [walking, setWalking] = useState<string[] | null>(null);
  const from = useRef<string | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const tasks = useMemo(
    () =>
      sortTasks(Object.values(data.tasks)).filter(
        (task) => whose === "all" || task.owner === MY_ID,
      ),
    [data.tasks, whose],
  );
  const groups = GROUPS.map(([name, test]) => ({ name, tasks: tasks.filter(test) }));
  const shown = groups.flatMap((group) => (group.name === "Done" && !done ? [] : group.tasks));
  const now = [...(groups[0]?.tasks ?? []), ...(groups[1]?.tasks ?? [])];
  const ticked = picked.filter((id) => shown.some((task) => task.id === id));
  const meetings = meetingsToday(Object.values(data.meetings)).filter(
    (meeting) => whose === "all" || meeting.with.includes(MY_ID),
  );

  useEffect(() => {
    const listen = () => page.current?.querySelector<HTMLElement>("[data-crm-task]")?.focus();
    window.addEventListener("crm-new", listen);
    return () => window.removeEventListener("crm-new", listen);
  }, []);

  const pick = (id: string, through: boolean) => {
    const ids = shown.map((task) => task.id);
    const [a, b] = [ids.indexOf(from.current ?? id), ids.indexOf(id)];
    if (through && a !== -1)
      setPicked([...new Set([...picked, ...ids.slice(Math.min(a, b), Math.max(a, b) + 1)])]);
    else setPicked(picked.includes(id) ? picked.filter((one) => one !== id) : [...picked, id]);
    from.current = id;
  };
  const onKey = (event: KeyboardEvent) => {
    const row = (event.target as HTMLElement).closest<HTMLElement>("[data-task-row]");
    if (event.key === "Escape" && ticked.length > 0) {
      event.stopPropagation();
      setPicked([]);
      return;
    }
    // Only the row itself has these keys. A button or a field in it keeps its own.
    if (!row || event.target !== row || event.metaKey || event.ctrlKey || event.altKey) return;
    const rows = [...(page.current?.querySelectorAll<HTMLElement>("[data-task-row]") ?? [])];
    const key = event.key.toLowerCase();
    const by = key === "j" || key === "arrowdown" ? 1 : key === "k" || key === "arrowup" ? -1 : 0;
    const task = data.tasks[row.dataset.taskRow ?? ""];
    if (!task) return;
    if (by) rows[rows.indexOf(row) + by]?.focus();
    else if (key === "x") pick(task.id, event.shiftKey);
    else if ((key === "enter" || key === " ") && task.about[0]) openRecord(task.about[0]);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  if (walking) return <Walk ids={walking} close={() => setWalking(null)} />;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={page}
        onKeyDown={onKey}
        className="@container relative min-h-0 flex-1 overflow-y-auto"
      >
        <div className="mx-auto flex max-w-4xl flex-col px-(--space-4) pb-24 @lg:px-10">
          <div className="flex items-center gap-1 py-(--space-3)">
            <span role="group" aria-label="Whose tasks" className="flex gap-1">
              {(
                [
                  ["mine", "Yours"],
                  ["all", "Everyone’s"],
                ] as const
              ).map(([id, name]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={whose === id}
                  onClick={() => {
                    setWhose(id);
                    setPicked([]);
                  }}
                  className={cn(
                    "h-(--ctl-sm) rounded-lg px-2.5 text-text-2 outline-none hover:bg-(--wash-hover) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                    whose === id && "bg-(--wash-on) font-medium text-foreground",
                  )}
                >
                  {name}
                </button>
              ))}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Select several"
              aria-pressed={picking}
              title="Select several"
              className={cn(
                "ml-auto @lg:hidden",
                shown.length < 2 && "hidden",
                picking && "bg-(--wash-on)",
              )}
              onClick={() => {
                setPicking(!picking);
                setPicked([]);
              }}
            >
              <ListChecks />
            </Button>
            {now.length > 0 && (
              <Button
                data-changes
                variant="outline"
                size="sm"
                className={cn("@lg:ml-auto", shown.length < 2 && "ml-auto")}
                title="One after another, with the record beside each"
                onClick={() => setWalking(now.map((task) => task.id))}
              >
                <Play data-icon="inline-start" />
                Go through {now.length === 1 ? "it" : String(now.length)}
              </Button>
            )}
          </div>
          {meetings.length > 0 && (
            <div className="flex flex-col gap-(--space-2) pb-(--space-3)">
              {meetings.map((meeting) => (
                <MeetingLine
                  key={meeting.id}
                  data={data}
                  meeting={meeting}
                  onNotes={() => takeNotes(data, meeting)}
                />
              ))}
            </div>
          )}
          <AddTask className="px-(--space-2)" />
          {groups.map(({ name, tasks: own }) => {
            if (own.length === 0) return null;
            const folded = name === "Done" && !done;
            return (
              <section key={name} aria-label={name}>
                <h2 className="flex items-baseline gap-2 px-(--space-2) pt-(--space-5) pb-(--space-1-5) font-semibold">
                  {name === "Done" ? (
                    <button
                      type="button"
                      aria-expanded={done}
                      onClick={() => setDone(!done)}
                      className="rounded-sm text-text-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {done ? "Hide done" : "Show done"}
                    </button>
                  ) : (
                    <span className={cn(name === "Overdue" && "text-destructive")}>{name}</span>
                  )}
                  <span className="text-xs font-normal text-text-3 tabular-nums">{own.length}</span>
                </h2>
                {!folded && (
                  <ul className="border-t border-hair">
                    {own.map((task) => (
                      <TaskLine
                        key={task.id}
                        task={task}
                        picking={picking || ticked.length > 0}
                        picked={ticked.includes(task.id)}
                        onPick={(event) => pick(task.id, event.shiftKey)}
                        className="px-(--space-2)"
                      />
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
          {tasks.every((task) => task.done) && (
            <p className="px-(--space-2) py-(--space-6) text-text-2">
              Nothing to do. Type a task above, or add a next step to a deal.
            </p>
          )}
        </div>
      </div>
      {ticked.length > 0 && <Bar ids={ticked} clear={() => setPicked([])} />}
    </div>
  );
}

function Tool({
  icon,
  label,
  className,
  children,
}: {
  icon: ReactNode;
  label: string;
  className?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="ghost" size="sm" aria-label={label} className="font-normal" />}
      >
        {icon}
        <span className="@max-lg:hidden">{label}</span>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className={cn("w-60", className)}>
        {children(() => setOpen(false))}
      </PopoverContent>
    </Popover>
  );
}

/** Over the foot of the page once tasks are ticked, as under a table. */
function Bar({ ids, clear }: { ids: string[]; clear: () => void }) {
  const many = ids.length === 1 ? "One task" : `${String(ids.length)} tasks`;
  return (
    <div className="@container pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-center px-3 pb-3">
      <div
        role="toolbar"
        aria-label="Selected tasks"
        className="surface-pop pop-in pointer-events-auto flex max-w-full items-center gap-0.5 rounded-xl p-1"
      >
        <span className="px-2 font-medium whitespace-nowrap tabular-nums">
          {ids.length} selected
        </span>
        <span aria-hidden className="mx-1 h-4 w-px bg-hair-2" />
        <Button
          variant="ghost"
          size="sm"
          className="font-normal"
          aria-label="Done"
          onClick={() => {
            clear();
            told(`${many} done`, setTasks(ids, { done: stamp() }));
          }}
        >
          <Check />
          <span className="@max-lg:hidden">Done</span>
        </Button>
        <Tool icon={<CalendarClock />} label="Postpone">
          {(close) => (
            <PickDay
              value={undefined}
              onPick={(day) => {
                close();
                clear();
                told(
                  day ? `${many} moved to ${dayLabel(day)}` : `${many} without a date`,
                  setTasks(ids, { due: day ?? undefined }),
                );
              }}
            />
          )}
        </Tool>
        <Tool icon={<UserRound />} label="Assign" className="p-1">
          {(close) => (
            <Pick
              choices={memberChoices()}
              value={[]}
              onPick={([id]) => {
                close();
                clear();
                if (id) told(`${many} assigned to ${firstName(id)}`, setTasks(ids, { owner: id }));
              }}
            />
          )}
        </Tool>
        <Button
          variant="ghost"
          size="sm"
          className="font-normal"
          aria-label="Delete"
          onClick={() => {
            clear();
            told(`${many} deleted`, deleteTasks(ids));
          }}
        >
          <Trash2 />
          <span className="@max-lg:hidden">Delete</span>
        </Button>
        <span aria-hidden className="mx-1 h-4 w-px bg-hair-2" />
        <Button variant="ghost" size="icon-sm" aria-label="Clear the selection" onClick={clear}>
          <X />
        </Button>
      </div>
    </div>
  );
}
