import type { Ticks } from "./ticks";

/** How many rows are ticked, and what can be done with them. */
export function Ticked({ ticks, clear }: { ticks: Ticks; clear: () => void }) {
  if (!ticks.ids.size && !ticks.isWaiting) return null;
  return (
    <div role="group" aria-label="Selected rows" className="flex items-center gap-1">
      <span role="status" className="text-foreground">
        {ticks.isWaiting ? "Selecting…" : `${ticks.ids.size.toLocaleString("en")} selected`}
      </span>
      <button
        type="button"
        onClick={clear}
        className="h-6 cursor-pointer rounded-md px-1.5 hover:bg-(--wash-on) hover:text-foreground"
      >
        Clear
      </button>
    </div>
  );
}
