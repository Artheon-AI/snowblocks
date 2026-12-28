import { TrashCount, TrashList } from "@/features/records/trash-list";
import type { RecordKind } from "@/lib/place";
import { recordKinds } from "./kinds";
import { Parts } from "./parts";

const all: RecordKind[] = ["contact", "company"];

/** Everything that somebody deleted, for as long as it can be brought back. */
export function TrashPage({
  start,
  opened,
}: {
  start: RecordKind;
  /** They look at the deleted ones of this kind now. */
  opened: (kind: RecordKind) => void;
}) {
  return (
    <div className="page-scroll min-h-0 flex-1 overflow-y-auto">
      <Parts
        label="Parts of the trash"
        parts={all.map((kind) => {
          const { many, below, stays } = recordKinds[kind];
          return {
            name: many,
            count: <TrashCount kind={kind} />,
            shows: <TrashList {...{ kind, many, below, stays }} />,
          };
        })}
        start={recordKinds[start].many}
        opened={(name) => opened(all.find((kind) => recordKinds[kind].many === name)!)}
        className="px-(--space-4) *:max-w-3xl sm:px-(--space-6)"
      />
    </div>
  );
}
