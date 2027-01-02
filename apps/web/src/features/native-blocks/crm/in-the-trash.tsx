import { Trash2 } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { EraseQuestion, RestoreButton, useErasing } from "@/features/records/erase";
import { useSource } from "@/features/records/source";
import { daysLeft } from "@/lib/dates";
import type { RecordKind } from "@/lib/place";
import { useClock } from "@/lib/today";
import { recordKinds } from "./kinds";

/** Above the page of a deleted record: how long it stays, the way back, and out. */
export function InTheTrash({
  kind,
  id,
  trashedAt,
  leave,
}: {
  kind: RecordKind;
  id: string;
  trashedAt: string;
  /** Leads away, as this page will be gone. */
  leave: () => void;
}) {
  const { canEdit, canErase } = useSource();
  const { one, goes, stays, isPerson } = recordKinds[kind];
  const [isAsking, ask] = useState(false);
  const isErasing = !!useErasing(id);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <div className="flex min-h-(--head-h) shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-hair bg-(--wash) px-(--space-4) py-(--space-1-5) sm:px-(--space-6)">
      <Trash2 aria-hidden className="size-4 shrink-0 text-icon" />
      <p role="status" className="min-w-0 flex-1 text-pretty">
        This {one.toLowerCase()} is in the trash.{" "}
        <span className="text-text-2">
          {useClock(() => daysLeft(trashedAt))}, also for what was written only about{" "}
          {isPerson ? "them" : "it"}
        </span>
      </p>
      {canEdit && <RestoreButton {...{ kind, id }} />}
      {canErase && (
        <>
          <Button
            ref={button}
            variant="outline"
            size="sm"
            className="max-sm:h-11"
            aria-disabled={isErasing}
            onClick={() => !isErasing && ask(true)}
          >
            {isErasing ? "Erasing…" : "Erase now"}
          </Button>
          <EraseQuestion
            {...{ kind, id, goes, stays }}
            erased={leave}
            isOpen={isAsking}
            close={() => ask(false)}
            opener={button}
          />
        </>
      )}
    </div>
  );
}
