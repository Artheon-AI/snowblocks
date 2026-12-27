// PROTOTYPE ONLY. What is to do for a record, and what was done.
import { askNext, useAsking } from "../actions";
import { around } from "../derive";
import type { Data, Rec } from "../model";
import { AddTask, TaskLine } from "../task-line";

export function RecordTasks({ data, rec, limit }: { data: Data; rec: Rec; limit?: number }) {
  // Its last step was just finished here, so the next one is asked for.
  const asked = useAsking(rec.ref, "record");
  const { tasks } = around(data, rec.ref);
  const open = tasks.filter((task) => !task.done);
  const done = limit === undefined ? tasks.filter((task) => task.done) : [];
  return (
    <ul className="flex flex-col border-t border-hair">
      {open.slice(0, limit).map((task) => (
        <TaskLine key={task.id} task={task} about={task.about[0] !== rec.ref} />
      ))}
      <li>
        <AddTask
          key={asked ? "asked" : "add"}
          about={[rec.ref]}
          label={rec.kind === "deal" ? "Add the next step" : "Add a task"}
          autoFocus={asked}
          {...(asked ? { placeholder: "What comes next?", onAdded: () => askNext(null) } : {})}
        />
      </li>
      {done.map((task) => (
        <TaskLine key={task.id} task={task} about={task.about[0] !== rec.ref} />
      ))}
    </ul>
  );
}
