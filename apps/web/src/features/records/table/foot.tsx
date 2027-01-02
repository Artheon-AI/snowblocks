import type { Ref } from "react";

import { sayAmount, sayWhole } from "@/lib/amounts";
import { cn } from "@/lib/utils";
import { Changing } from "@/features/records/large/changing";
import type { Sums } from "@/sync/records/list";

/** Stays below the rows of a table: how many there are, what they are worth, and whether some are missing. */
export function Foot({
  ref,
  kind,
  count,
  sums,
  sumAt,
  known,
  failed,
  isTicked,
  retry,
}: {
  ref: Ref<HTMLDivElement>;
  kind: string;
  count: number;
  /** What all of them are worth together, and the column under which that stands, from 0. */
  sums: Sums | undefined;
  sumAt: number;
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
      <div
        className={cn(
          // What is said beside the number may be longer than the column.
          "sticky left-(--lead) z-10 flex w-max min-w-full items-center gap-3 border-r border-hair bg-panel px-2 tabular-nums has-[p+p]:border-r-0",
          !isTicked && "pl-(--space-4)",
        )}
      >
        <p role="status" className="flex items-center gap-1.5">
          <span className="text-text-3">Count</span>
          <span className="font-medium text-foreground">{count.toLocaleString("en")}</span>
        </p>
        <Changing {...{ kind }} />
      </div>
      {sums && sumAt > 0 && count > 0 && !failed && (
        <p
          title={
            sayAmount(sums.total, sums.currency) +
            (sums.without_rate
              ? `, without ${sums.without_rate.toLocaleString("en")} in a currency that has no rate`
              : "")
          }
          style={{ gridColumn: sumAt + (isTicked ? 2 : 1) }}
          className="flex min-w-0 items-center justify-end px-2"
        >
          <span className="truncate font-medium text-foreground tabular-nums">
            {sayWhole(sums.total, sums.currency)}
          </span>
        </p>
      )}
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
