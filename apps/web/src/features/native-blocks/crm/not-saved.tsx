import { Button } from "@/components/ui/button";
import { small } from "@/features/records/changes";
import { needsYou, Notice } from "@/features/records/notice";
import { useSource, wordsOf } from "@/features/records/source";
import { useToday } from "@/lib/today";
import type { At } from "@/sync/records/edits";
import { useCell } from "@/sync/records/use-records";
import { readTask } from "./entries";
import { writeLine } from "./tasks/line";

/** The cells of a table that wait for their person. */
export function NotSaved({
  needing,
  openerOf,
}: {
  needing: At[];
  /** Goes to a cell. Missing when the table has no row or no column for it. */
  openerOf: (at: At) => (() => void) | undefined;
}) {
  if (!needing.length) return null;
  return (
    <section
      aria-label="Not saved"
      className="flex max-h-[30dvh] shrink-0 flex-wrap items-center gap-2 overflow-y-auto border-b border-hair bg-(--wash) px-(--space-4) py-(--space-1-5)"
    >
      <span className="flex items-center gap-2.5">
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-mark-amber" />
        Not saved
      </span>
      {needing.map((at) => (
        <Needing key={`${at.id} ${at.column}`} at={at} open={openerOf(at)} />
      ))}
    </section>
  );
}

/** One cell that waits for its person, also when it is not in the table. */
function Needing({ at, open }: { at: At; open: (() => void) | undefined }) {
  const source = useSource();
  const { records } = source;
  const cell = useCell(records, at);
  const column = records.columnOnce(at)!;
  const today = useToday(source.zone);
  const isLine = at.kind === "task" && at.column === "line";
  const words = (text: string) =>
    isLine ? writeLine(readTask(text), today) : wordsOf(source, column.is, text);
  if (!needsYou(cell)) return null;
  const name = records.nameOf(at) || "No name";
  if (open)
    return (
      <Button variant="outline" size="sm" className="max-w-60" onClick={open}>
        <span className="truncate">
          {name}, {small(column.label)}
        </span>
      </Button>
    );
  return (
    <div className="flex max-w-80 min-w-0 flex-col gap-1 rounded-lg border border-hair-2 bg-panel p-(--space-2-5)">
      <span className="wrap-anywhere">
        {name}, {small(column.label)}: {words(cell.text)}
      </span>
      <Notice {...{ at, cell, column }} says={isLine ? words : undefined} done={() => {}} />
    </div>
  );
}
