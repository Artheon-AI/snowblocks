import { cn } from "@/lib/utils";
import type { Cell } from "@/sync/records/edits";
import { needsYou } from "./notice";

/** Beside a value that is not saved, or that takes a while. */
export function Mark({ cell, className }: { cell: Cell; className?: string }) {
  const asks = needsYou(cell);
  if (!asks && cell.state !== "slow") return null;
  const says = asks ? "Not saved" : "Saving…";
  return (
    <span
      title={says}
      className={cn(
        "size-1.5 shrink-0 rounded-full",
        asks ? "bg-mark-amber" : "animate-pulse bg-icon",
        className,
      )}
    >
      <span className="sr-only">{says}</span>
    </span>
  );
}
