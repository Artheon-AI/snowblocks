// PROTOTYPE ONLY. What is to do for a record, and what was done.
import { around } from "../derive";
import type { Data, Rec } from "../model";
import { AddTask, TaskLine } from "../task-line";

export function RecordTasks({ data, rec, limit }: { data: Data; rec: Rec; limit?: number }) {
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
          about={[rec.ref]}
          label={rec.kind === "deal" ? "Add the next step" : "Add a task"}
        />
      </li>
      {done.map((task) => (
        <TaskLine key={task.id} task={task} about={task.about[0] !== rec.ref} />
      ))}
    </ul>
  );
}
