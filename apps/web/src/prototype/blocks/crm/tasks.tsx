// PROTOTYPE ONLY. The page Tasks: what is late, today, coming up and without a day, for you or
// for everyone.
import { useMemo, useState } from "react";

import { cn } from "@/lib/utils";

import { daysTo } from "./dates";
import { sortTasks } from "./derive";
import { MY_ID, useCrm, type Task } from "./model";
import { AddTask, TaskLine } from "./task-line";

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
  const tasks = useMemo(
    () =>
      sortTasks(Object.values(data.tasks)).filter(
        (task) => whose === "all" || task.owner === MY_ID,
      ),
    [data.tasks, whose],
  );
  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-4xl flex-col px-(--space-4) pb-(--space-10)">
        <div
          className="flex items-center gap-1 py-(--space-3)"
          role="group"
          aria-label="Whose tasks"
        >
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
              onClick={() => setWhose(id)}
              className={cn(
                "h-(--ctl-sm) rounded-lg px-2.5 text-text-2 outline-none hover:bg-(--wash-hover) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                whose === id && "bg-(--wash-on) font-medium text-foreground",
              )}
            >
              {name}
            </button>
          ))}
        </div>
        <AddTask className="px-(--space-2)" />
        {GROUPS.map(([name, test]) => {
          const own = tasks.filter(test);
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
                    {done ? "Hide what is done" : "Show what is done"}
                  </button>
                ) : (
                  <span className={cn(name === "Overdue" && "text-destructive")}>{name}</span>
                )}
                <span className="text-xs font-normal text-text-3 tabular-nums">{own.length}</span>
              </h2>
              {!folded && (
                <ul className="border-t border-hair">
                  {own.map((task) => (
                    <TaskLine key={task.id} task={task} className="px-(--space-2)" />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
        {tasks.filter((task) => !task.done).length === 0 && (
          <p className="px-(--space-2) py-(--space-6) text-text-2">
            Nothing to do. Type a task above, or add a next step to a deal.
          </p>
        )}
      </div>
    </div>
  );
}
