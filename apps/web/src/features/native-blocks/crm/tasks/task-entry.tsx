import { Line } from "@/features/records/entry";
import type { LineProps } from "@/features/records/on-timeline";
import { NameOf } from "@/features/records/record-link";

/** A task on the timeline of a record, once somebody finished it. */
export const TaskEntry = ({ entry }: LineProps) => (
  <div className="flex min-w-0 flex-1 flex-col">
    <Line entry={entry}>
      finished <NameOf id={entry.id} className="text-foreground" />
    </Line>
  </div>
);
