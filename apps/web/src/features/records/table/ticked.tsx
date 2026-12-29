import { Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { MOST_AT_ONCE } from "@/sync/records/acts";
import type { Ticks } from "./ticks";

const Rule = () => <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-hair-2" />;

/** What can be done with the rows that are ticked. It lies over the foot of the table. */
export function Ticked({
  ticks,
  count,
  remove,
  clear,
}: {
  ticks: Ticks;
  /** How many rows there are. */
  count: number;
  /** Delete these, as one change. */
  remove: (ids: string[]) => void;
  clear: () => void;
}) {
  const { size } = ticks.ids;
  if (!size && !ticks.isWaiting) return null;
  // One change has no more records, and nobody deletes only a part of what they ticked.
  const isTooMany = size > MOST_AT_ONCE;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-(--th-h) z-30 flex justify-start px-3 pb-3 max-sm:justify-center">
      <div
        role="toolbar"
        aria-label="Selected rows"
        className="surface-pop pointer-events-auto flex max-w-full pop-in items-center gap-0.5 rounded-xl p-1 max-sm:flex-wrap max-sm:justify-center"
      >
        <span role="status" className="px-2 font-medium whitespace-nowrap tabular-nums">
          {ticks.isWaiting ? "Selecting…" : `${size.toLocaleString("en")} selected`}
        </span>
        {!ticks.isWaiting && size > 1 && !ticks.isAll && (
          <Button variant="tool" size="sm" className="text-text-2 max-sm:h-11" onClick={ticks.all}>
            Select all {count.toLocaleString("en")}
          </Button>
        )}
        <Rule />
        {isTooMany && !ticks.isWaiting && (
          <span id="too-many" role="status" className="px-1.5 text-text-2">
            Up to {MOST_AT_ONCE} can be deleted at once
          </span>
        )}
        {!ticks.isWaiting && (
          <Button
            variant="tool"
            size="sm"
            aria-label="Delete"
            title="Delete"
            disabled={isTooMany}
            focusableWhenDisabled
            aria-describedby={isTooMany ? "too-many" : undefined}
            className="px-2 max-sm:size-11"
            onClick={() => remove([...ticks.ids])}
          >
            <Trash2 aria-hidden /> <span className="@max-3xl/page:hidden">Delete</span>
          </Button>
        )}
        <Rule />
        <Button
          variant="tool"
          size="icon-sm"
          aria-label="Clear the selection"
          title="Clear the selection  Esc"
          onClick={clear}
        >
          <X aria-hidden />
        </Button>
      </div>
    </div>
  );
}
