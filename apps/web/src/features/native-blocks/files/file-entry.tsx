import { Line } from "@/features/records/entry";
import type { LineProps } from "@/features/records/on-timeline";
import { useSource } from "@/features/records/source";
import { useOf } from "@/sync/records/use-records";
import { FileName } from "./file-name";

/** A file on the timeline of a record, which opens the look at it. */
export function FileEntry({ entry, look }: LineProps) {
  const { records } = useSource();
  const name = useOf(records, entry.id, () => records.called(entry.id)) ?? "";
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <Line entry={entry}>
        added{" "}
        <button
          type="button"
          title={name}
          onClick={({ currentTarget }) => look(currentTarget)}
          className="inline-flex max-w-full rounded-sm align-bottom text-foreground hover:underline hover:decoration-foreground/40 hover:underline-offset-[3px]"
        >
          <FileName name={name} />
        </button>
      </Line>
    </div>
  );
}
