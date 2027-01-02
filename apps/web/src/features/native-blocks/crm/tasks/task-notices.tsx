import { readTask } from "@/features/native-blocks/crm/entries";
import { needsYou, Notice } from "@/features/records/notice";
import { useSource } from "@/features/records/source";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import type { At } from "@/sync/records/edits";
import { useCell, useColumn, useOpen } from "@/sync/records/use-records";
import { writeLine } from "./line";

/** Below the line of a task: what this person changed there and what is not saved, with why. */
export function TaskNotices({
  id,
  isBare = false,
  done,
}: {
  id: string;
  /** Something else is around it than the line of the task. */
  isBare?: boolean;
  done?: () => void;
}) {
  const { records } = useSource();
  return useOpen(records, id).map((at) => <OfCell key={at.column} {...{ at, isBare, done }} />);
}
function OfCell({ at, isBare, done }: { at: At; isBare: boolean; done: (() => void) | undefined }) {
  const { records, zone } = useSource();
  const today = useToday(zone);
  const [cell, column] = [useCell(records, at), useColumn(records, at)];
  if (!column || cell.state === "typing" || !needsYou(cell)) return null;
  return (
    <div className={cn("pb-(--space-2)", !isBare && "pl-[calc(1rem+var(--space-2-5))]")}>
      <Notice
        {...{ at, cell, column }}
        says={at.column === "line" ? (text) => writeLine(readTask(text), today) : undefined}
        done={() => {
          if (done) return done();
          document
            .querySelector<HTMLElement>(`[data-task="${CSS.escape(at.id)}"]`)
            ?.focus({ preventScroll: true });
        }}
      />
    </div>
  );
}
