import { cellOf } from "@/sync/records/columns";
import type { At } from "@/sync/records/edits";
import { useCell } from "@/sync/records/use-records";
import { Place } from "./place";
import { Others } from "./several";
import { useShown, useSource } from "./source";

/** One field in the details of a record: its name, and all its values, each changed where it is. */
export function FieldLine({ at }: { at: At }) {
  const { records } = useSource();
  const { label, is, of } = records.column(at)!;
  const text = useShown(is, useCell(records, at).text);
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-x-1">
      <dt className="flex min-h-(--row-h) min-w-0 items-center py-1 text-text-2 max-sm:min-h-11">
        <span className="min-w-0 wrap-anywhere">{label}</span>
      </dt>
      <dd className="min-w-0">
        <Place at={at} label={label.toLowerCase()} />
        {of && is.type === "link" && text && (
          <div className="text-text-2">
            <Place
              at={{ ...at, column: cellOf.title(of) }}
              label="job title"
              empty="Add a job title"
            />
          </div>
        )}
        {of && <Others at={at} />}
      </dd>
    </div>
  );
}
