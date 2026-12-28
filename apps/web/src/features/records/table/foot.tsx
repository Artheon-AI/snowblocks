import type { Ref } from "react";

import { cn } from "@/lib/utils";

/** Stays below the rows of a table: how many there are, and whether some are missing. */
export function Foot({
  ref,
  count,
  known,
  failed,
  isTicked,
  retry,
}: {
  ref: Ref<HTMLDivElement>;
  count: number;
  /** How many of them the table has. */
  known: number;
  failed: boolean;
  /** The first column has the ticks. */
  isTicked: boolean;
  retry: () => void;
}) {
  return (
    <div
      ref={ref}
      className="sticky bottom-0 z-20 grid h-(--th-h) shrink-0 grid-cols-(--cols) border-t border-hair bg-panel text-xs text-text-2"
    >
      {isTicked && <span className="sticky left-0 z-10 bg-panel" />}
      <p
        role="status"
        className={cn(
          "sticky left-(--lead) z-10 flex min-w-0 items-center gap-1.5 border-r border-hair bg-panel px-2 tabular-nums",
          !isTicked && "pl-(--space-4)",
        )}
      >
        <span className="text-text-3">Count</span>
        <span className="truncate font-medium text-foreground">{count.toLocaleString("en")}</span>
      </p>
      {failed && (
        <p
          role="alert"
          style={{ gridColumn: `${isTicked ? "3" : "2"} / -1` }}
          className="flex items-center gap-2 px-2"
        >
          {known < count ? "Could not load more" : "Could not update this list"}
          <button
            type="button"
            onClick={retry}
            className="cursor-pointer rounded-md px-1.5 underline underline-offset-2 hover:text-foreground"
          >
            Retry
          </button>
        </p>
      )}
    </div>
  );
}
