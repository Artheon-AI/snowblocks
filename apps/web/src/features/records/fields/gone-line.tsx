import type { At } from "@/sync/records/edits";
import { useCell } from "@/sync/records/use-records";
import { Notice } from "@/features/records/notice";
import { useSource, wordsOf } from "@/features/records/source";

/** In the details of a record: what somebody typed in a field that is deleted since. */
export function GoneLine({ at }: { at: At }) {
  const source = useSource();
  const { records } = source;
  const cell = useCell(records, at);
  const column = records.columnOnce(at);
  if (!column || cell.problem !== "field_gone") return null;
  const { label, is } = column;
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-x-1">
      <dt
        title={label}
        className="flex min-h-(--row-h) min-w-0 items-center text-text-2 max-sm:min-h-11"
      >
        <span className="truncate">{label}</span>
      </dt>
      <dd className="min-w-0">
        <p className="flex min-h-(--row-h) items-center px-2 wrap-anywhere whitespace-pre-wrap max-sm:min-h-11">
          {wordsOf(source, is, cell.text) || <span className="text-text-3">Empty</span>}
        </p>
        <div className="mt-1 mb-2 rounded-lg border border-hair-2 bg-(--wash) p-(--space-2-5)">
          {/* The line goes with its choice, and the details take the keyboard. */}
          <Notice {...{ at, cell, column }} done={() => {}} />
        </div>
      </dd>
    </div>
  );
}
