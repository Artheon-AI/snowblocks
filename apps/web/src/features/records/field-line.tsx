import type { ReactNode } from "react";

import { cellOf } from "@/sync/records/columns";
import type { At } from "@/sync/records/edits";
import { useCell } from "@/sync/records/use-records";
import { LineMenu } from "./line-menu";
import { Place } from "./place";
import { Others } from "./several";
import { useShown, useSource } from "./source";

/** A line in the details of a record: what something is called, and what it is. */
export const Line = ({
  label,
  about,
  children,
}: {
  label: string;
  /** The cell whose history its menu has. */
  about: At;
  children: ReactNode;
}) => (
  <div className="group/line relative grid grid-cols-[5.5rem_minmax(0,1fr)] max-md:grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-x-1 pr-9">
    <dt className="flex min-h-(--row-h) min-w-0 items-center py-1 text-text-2 max-sm:min-h-11">
      <span className="min-w-0 wrap-anywhere">{label}</span>
    </dt>
    <dd className="min-w-0">{children}</dd>
    <LineMenu at={about} label={label} />
  </div>
);

/** One field in the details of a record: its name, and all its values, each changed where it is. */
export function FieldLine({ at }: { at: At }) {
  const { records, canEdit } = useSource();
  const { label, is, of } = records.column(at)!;
  const text = useShown(is, useCell(records, at).text);
  const title = useCell(records, { ...at, column: of ? cellOf.title(of) : at.column }).text;
  return (
    <Line label={label} about={at}>
      <Place at={at} label={label.toLowerCase()} />
      {of && is.type === "link" && text && (canEdit || title) && (
        <div className="text-text-2">
          <Place
            at={{ ...at, column: cellOf.title(of) }}
            label="job title"
            empty="Add a job title"
          />
        </div>
      )}
      {of && <Others at={at} />}
    </Line>
  );
}
