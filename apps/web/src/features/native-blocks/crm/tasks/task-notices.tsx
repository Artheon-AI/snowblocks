import { readTask } from "@/features/native-blocks/crm/entries";
import { needsYou, Notice } from "@/features/records/notice";
import { useSource } from "@/features/records/source";
import { useToday } from "@/lib/today";
import type { At } from "@/sync/records/edits";
import { useCell, useColumn, useOpen } from "@/sync/records/use-records";
import { writeLine } from "./line";

/** Below the line of a task: what this person changed there and what is not saved, with why. */
export function TaskNotices({ id }: { id: string }) {
  const { records } = useSource();
  return useOpen(records, id).map((at) => <OfCell key={at.column} at={at} />);
}
function OfCell({ at }: { at: At }) {
  const { records, zone } = useSource();
  const today = useToday(zone);
  const [cell, column] = [useCell(records, at), useColumn(records, at)];
  if (!column || cell.state === "typing" || !needsYou(cell)) return null;
  return (
    <div className="pb-(--space-2) pl-[calc(1rem+var(--space-2-5))]">
      <Notice
        {...{ at, cell, column }}
        says={at.column === "line" ? (text) => writeLine(readTask(text), today) : undefined}
        done={() =>
          document
            .querySelector<HTMLElement>(`[data-task="${CSS.escape(at.id)}"]`)
            ?.focus({ preventScroll: true })
        }
      />
    </div>
  );
}
