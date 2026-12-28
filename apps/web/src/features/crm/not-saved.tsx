import { Button } from "@/components/ui/button";
import { needsYou, reasonFor } from "@/features/records/notice";
import { useSource, wordsOf } from "@/features/records/source";
import { goneFrom } from "@/features/records/way";
import type { At } from "@/sync/records/edits";
import { useCell, useOf } from "@/sync/records/use-records";

/** The cells of a table that wait for their person. */
export function NotSaved({
  needing,
  openerOf,
}: {
  needing: At[];
  /** Goes to a cell, or to the page of its record. */
  openerOf: (at: At) => () => void;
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

/** One cell that waits for its person, also when its record is gone. */
function Needing({ at, open }: { at: At; open: () => void }) {
  const source = useSource();
  const { records } = source;
  const isGone = useOf(records, at.id, () => !!goneFrom(records, at.id));
  const cell = useCell(records, at);
  const column = records.column(at)!;
  const words = (text: string) => wordsOf(source, column.is, text);
  if (!needsYou(cell)) return null;
  const name = records.nameOf(at) || "No name";
  if (!isGone)
    return (
      <Button variant="outline" size="sm" className="max-w-60" onClick={open}>
        <span className="truncate">
          {name}, {column.label.toLowerCase()}
        </span>
      </Button>
    );
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="min-w-0 wrap-anywhere">
        {name}: {words(cell.text)}. {reasonFor(cell, column, words)}
      </span>
      <Button variant="outline" size="sm" onClick={() => records.useSaved(at)}>
        Discard
      </Button>
    </span>
  );
}
