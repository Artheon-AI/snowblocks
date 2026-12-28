import { Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import { daysLeft } from "@/lib/dates";
import type { RecordKind } from "@/lib/place";
import { isOver } from "@/sync/records/acts";
import { useActs } from "@/sync/records/use-records";
import { recordKinds } from "./kinds";

/** Above the page of a deleted record: how long it stays, and the way back. */
export function InTheTrash({
  kind,
  id,
  trashedAt,
}: {
  kind: RecordKind;
  id: string;
  trashedAt: string;
}) {
  const { records, canEdit } = useSource();
  const isUnderWay = useActs(records).some(
    (act) => act.does === "restore" && "id" in act.what && act.what.id === id && !isOver(act),
  );
  return (
    <div className="flex min-h-(--head-h) shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-hair bg-(--wash) px-(--space-4) py-(--space-1-5) sm:px-(--space-6)">
      <Trash2 aria-hidden className="size-4 shrink-0 text-icon" />
      <p role="status" className="min-w-0 flex-1 text-pretty">
        This {recordKinds[kind].one.toLowerCase()} is in the trash.{" "}
        <span className="text-text-2">{daysLeft(trashedAt)}</span>
      </p>
      {canEdit && (
        <Button
          variant="outline"
          size="sm"
          className="max-sm:h-11"
          aria-disabled={isUnderWay}
          onClick={() => {
            if (!isUnderWay) records.restore({ kind, id });
          }}
        >
          {isUnderWay ? "Restoring…" : "Restore"}
        </Button>
      )}
    </div>
  );
}
