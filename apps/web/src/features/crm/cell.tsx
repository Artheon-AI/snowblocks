import { Maximize2 } from "lucide-react";
import { memo, useEffect, useRef } from "react";

import { Editor } from "@/features/records/editor";
import { isLeft, type Leaving } from "@/features/records/leaving";
import { Mark } from "@/features/records/mark";
import { needsYou, Notice } from "@/features/records/notice";
import { Others, othersOf } from "@/features/records/several";
import { useRecordLink } from "@/features/records/record-link";
import { useShown, useSource } from "@/features/records/source";
import { Value } from "@/features/records/value";
import { cn } from "@/lib/utils";
import type { RecordKind } from "@/lib/place";
import type { At } from "@/sync/records/edits";
import type { Query } from "@/sync/records/types";
import { useCell, useOf } from "@/sync/records/use-records";

/** One value of one record. It is drawn again only when it says something else. */
export const TableCell = memo(function TableCell({
  kind,
  id,
  column,
  label,
  query,
  place,
  isSelected,
  isEdited,
  typed,
  select,
  edit,
  leave,
}: At & {
  label: string;
  /** The list that the table shows. */
  query: Query;
  /** Its column in the table, from 1. */
  place: number;
  isSelected: boolean;
  isEdited: boolean;
  /** The letter that opened it. */
  typed?: string | undefined;
  select: (id: string, column: string) => void;
  /** Missing for whoever may only read. */
  edit: (() => void) | undefined;
  leave: (to: Leaving) => void;
}) {
  const at = { kind, id, column };
  const { records } = useSource();
  const cell = useCell(records, at);
  const { is, of } = records.column(at)!;
  const shown = useShown(is, cell.text);
  const others = useOf(records, id, () => othersOf(records, at).length);
  /** Something beside the first value waits for them, which only the editor shows. */
  const asksBeside = useOf(records, id, () =>
    othersOf(records, at).some((other) => needsYou(records.cell({ ...at, column: other }))),
  );
  const control = useRef<HTMLElement>(null);
  const below = useRef<HTMLDivElement>(null);
  const asks = needsYou(cell);
  const isTold = asks && isSelected;
  const hasOthers = isEdited && !!of && (others > 0 || !!cell.saved);
  const isBelow = isTold || hasOthers;
  useEffect(() => {
    if (isBelow) below.current?.scrollIntoView({ block: "nearest" });
  }, [isBelow, others]);
  return (
    <div
      role={place === 1 ? "rowheader" : "gridcell"}
      aria-colindex={place}
      aria-selected={isSelected}
      id={`cell-${id}-${column}`}
      onPointerDown={() => select(id, column)}
      onDoubleClick={isEdited ? undefined : edit}
      onBlur={(event) => {
        if (isEdited && isLeft(event)) leave("away");
      }}
      onKeyDown={(event) => {
        if (!isEdited || event.defaultPrevented) return;
        // The values below are one step further down.
        if (event.key === "ArrowDown" && event.target === control.current && hasOthers) {
          event.preventDefault();
          below.current?.querySelector("button")?.focus();
        } else if (event.key === "Escape") leave("here");
      }}
      className={cn(
        "relative flex min-w-0 items-center border-r border-hair",
        place === 1 && "font-medium",
        isSelected && "outline-2 -outline-offset-1 outline-ring",
        isSelected && !isEdited && "bg-(--wash-on)",
      )}
    >
      {isEdited ? (
        <Editor {...{ at, label, typed, leave }} controlRef={control} place="cell" />
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-1.5 px-(--space-3)">
          <Value is={is} text={shown} />
          {others > 0 && <span className="shrink-0 font-normal text-text-2">+{others}</span>}
        </span>
      )}
      {(asksBeside || asks || cell.state === "slow") && (
        <Mark
          cell={asksBeside && !asks ? { ...cell, state: "refused" } : cell}
          className="mr-(--space-3)"
        />
      )}
      {place === 1 && !isEdited && <Open {...{ kind, id }} from={query} />}
      {isBelow && (
        <div ref={below} className="absolute top-full left-0 z-20 pt-1 pb-3">
          <div className="flex max-h-72 w-80 max-w-[calc(100vw-2rem)] cursor-default flex-col overflow-y-auto rounded-xl border border-hair-2 bg-popover font-normal whitespace-normal shadow-(--sh-toast)">
            {isTold && (
              <div className="p-3">
                <Notice
                  {...{ at, cell }}
                  column={records.column(at)!}
                  done={(typing) => (typing && isEdited ? control.current?.focus() : leave("here"))}
                />
              </div>
            )}
            {hasOthers && (
              <div className={cn("p-1", isTold && "border-t border-hair")}>
                <Others at={at} />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
});

/** Leads from a row to the page of its record. */
function Open({ kind, id, from }: { kind: string; id: string; from: Query }) {
  const link = useRecordLink(kind as RecordKind, id, { from });
  return (
    <a
      {...link}
      aria-label="Open"
      title="Open"
      // The table has one stop for the keyboard.
      tabIndex={-1}
      onDoubleClick={(event) => event.stopPropagation()}
      className="mr-(--space-2) grid size-(--ctl-sm) shrink-0 place-items-center rounded-md text-icon opacity-0 group-hover/row:opacity-100 hover:bg-(--wash-press) hover:text-foreground in-aria-selected:opacity-100 pointer-coarse:opacity-100"
    >
      <Maximize2 aria-hidden className="size-3.5" />
    </a>
  );
}
