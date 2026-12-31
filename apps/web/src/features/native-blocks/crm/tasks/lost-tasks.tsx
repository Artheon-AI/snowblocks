import { readTask } from "@/features/native-blocks/crm/entries";
import { needsYou } from "@/features/records/notice";
import { useSource } from "@/features/records/source";
import { useCell, useNeeding } from "@/sync/records/use-records";
import { TaskNotices } from "./task-notices";

/**
 * What somebody changed in a task that is not in the list any more, such as one that a colleague
 * deleted meanwhile. Their words would be nowhere else.
 */
export function LostTasks({ shown }: { shown: string[] }) {
  const { records } = useSource();
  const needing = useNeeding(records).filter(({ kind }) => kind === "task");
  const ids = [...new Set(needing.map(({ id }) => id))].filter((id) => !shown.includes(id));
  if (!ids.length) return null;
  return (
    <ul aria-label="Not saved" className="border-b border-hair px-(--space-2)">
      {ids.map((id) => (
        <Lost key={id} id={id} />
      ))}
    </ul>
  );
}
function Lost({ id }: { id: string }) {
  const { records } = useSource();
  const at = { kind: "task", id, column: "line" };
  const cell = useCell(records, at);
  return (
    <li>
      <p className="flex min-h-(--line-h) items-center font-medium">
        {(needsYou(cell) && readTask(cell.text).title) || records.nameOf(at) || "No name"}
      </p>
      <TaskNotices id={id} />
    </li>
  );
}
