import { MOST_AT_ONCE } from "@/sync/records/acts";
import type { Ticks } from "./ticks";

const button =
  "h-6 cursor-pointer rounded-md px-1.5 hover:bg-(--wash-on) hover:text-foreground aria-disabled:cursor-default aria-disabled:bg-transparent aria-disabled:text-text-3";

/** How many rows are ticked, and what can be done with them. */
export function Ticked({
  ticks,
  remove,
  clear,
}: {
  ticks: Ticks;
  /** Delete these, as one change. */
  remove: (ids: string[]) => void;
  clear: () => void;
}) {
  if (!ticks.ids.size && !ticks.isWaiting) return null;
  // One change has no more records, and nobody deletes only a part of what they ticked.
  const isTooMany = ticks.ids.size > MOST_AT_ONCE;
  return (
    <div role="group" aria-label="Selected rows" className="flex items-center gap-1">
      <span role="status" className="text-foreground">
        {ticks.isWaiting ? "Selecting…" : `${ticks.ids.size.toLocaleString("en")} selected`}
      </span>
      {!ticks.isWaiting && (
        <button
          type="button"
          aria-disabled={isTooMany}
          aria-describedby={isTooMany ? "too-many" : undefined}
          onClick={() => !isTooMany && remove([...ticks.ids])}
          className={button}
        >
          Delete
        </button>
      )}
      <button type="button" onClick={clear} className={button}>
        Clear
      </button>
      {isTooMany && !ticks.isWaiting && (
        <span id="too-many" role="status" className="px-1.5">
          Up to {MOST_AT_ONCE} can be deleted at once.
        </span>
      )}
    </div>
  );
}
