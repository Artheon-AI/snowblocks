import { memo, useEffect, useRef, type KeyboardEvent } from "react";

import { cn } from "@/lib/utils";
import type { At } from "@/sync/records/edits";
import type { RecordsOfPage } from "@/sync/records/records";
import { useCell } from "@/sync/records/use-records";
import { CellNotice, needsYou } from "./cell-notice";

/** Where the keyboard goes once the text in a cell was left. "away" if it is gone already. */
export type Leaving = "away" | "here" | "down" | "right" | "left";

/** One value of one record. It is drawn again only when it says something else. */
export const TableCell = memo(function TableCell({
  records,
  kind,
  id,
  column,
  label,
  place,
  isSelected,
  isEdited,
  select,
  edit,
  leave,
}: At & {
  records: RecordsOfPage;
  label: string;
  /** Its column in the table, from 1. */
  place: number;
  isSelected: boolean;
  isEdited: boolean;
  select: (id: string, column: string) => void;
  /** Missing for whoever may only read. */
  edit: (() => void) | undefined;
  leave: (to: Leaving) => void;
}) {
  const at = { kind, id, column };
  const cell = useCell(records, at);
  const own = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const notice = useRef<HTMLDivElement>(null);
  const asks = needsYou(cell);
  const isTold = asks && isSelected;
  useEffect(() => {
    if (isTold) notice.current?.scrollIntoView({ block: "nearest" });
  }, [isTold]);
  function keydown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const to =
      event.key === "Enter"
        ? "down"
        : event.key === "Escape"
          ? "here"
          : // From a cell with a question Tab goes to its answers.
            event.key === "Tab" && !asks
            ? event.shiftKey
              ? "left"
              : "right"
            : undefined;
    // The table has other uses for these keys.
    event.stopPropagation();
    if (!to) return;
    event.preventDefault();
    if (event.key === "Escape") records.cancel(at);
    leave(to);
  }
  return (
    <div
      ref={own}
      role={place === 1 ? "rowheader" : "gridcell"}
      aria-colindex={place}
      aria-selected={isSelected}
      id={`cell-${id}-${column}`}
      onPointerDown={() => select(id, column)}
      onDoubleClick={edit}
      onBlur={({ relatedTarget }) => {
        // Another window of the computer takes the keyboard for a while, and nobody left the cell.
        if (!isEdited || own.current?.contains(relatedTarget) || !document.hasFocus()) return;
        leave("away");
      }}
      className={cn(
        "relative flex min-w-0 items-center border-r border-hair",
        place === 1 && "font-medium",
        isSelected && "outline-2 -outline-offset-1 outline-ring",
        isSelected && !isEdited && "bg-(--wash-on)",
      )}
    >
      {isEdited ? (
        <input
          ref={input}
          aria-label={label}
          aria-invalid={asks}
          autoComplete="off"
          autoFocus
          value={cell.text}
          onChange={(event) => records.type(at, event.target.value)}
          onKeyDown={keydown}
          className="h-full w-full min-w-0 bg-card px-(--space-3) outline-none"
        />
      ) : (
        <span className="min-w-0 flex-1 truncate px-(--space-3)">{cell.text}</span>
      )}
      {(asks || cell.state === "slow") && (
        <span
          title={asks ? "Not saved" : "Saving…"}
          className={cn(
            "mr-(--space-3) size-1.5 shrink-0 rounded-full",
            asks ? "bg-mark-amber" : "animate-pulse bg-icon",
          )}
        >
          <span className="sr-only">{asks ? "Not saved" : "Saving…"}</span>
        </span>
      )}
      {isTold && (
        <div ref={notice} className="absolute top-full left-0 z-20 pt-1 pb-3">
          <CellNotice
            {...{ records, at, cell }}
            done={(typing) => (typing && isEdited ? input.current?.focus() : leave("here"))}
          />
        </div>
      )}
    </div>
  );
});
