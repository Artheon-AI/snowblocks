import { PencilLine, Trash2, UserRound, X, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useSource } from "@/features/records/source";
import { MOST_AT_ONCE } from "@/sync/records/acts";
import { cn } from "@/lib/utils";
import { EditField, NewValue, useCanSay } from "./edit-many";
import type { Ticks } from "./ticks";

/** On a phone the bar needs the place, so that the last button does not stand alone below. */
const Rule = () => <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-hair-2 max-sm:hidden" />;

/** A button of the bar, with what it asks for above it. */
export function Tool({
  icon: Icon,
  label,
  isOff,
  hides = "@max-3xl/page:hidden",
  className = "w-64",
  turned,
  children,
}: {
  icon: LucideIcon;
  label: string;
  isOff: boolean;
  /** Hides the word where the bar has no room for it. */
  hides?: string;
  className?: string;
  /** It is open now, or not any more. */
  turned?: (isOpen: boolean) => void;
  children: (close: () => void) => ReactNode;
}) {
  const [isOpen, setOpen] = useState(false);
  const turn = (next: boolean) => {
    setOpen(next);
    turned?.(next);
  };
  return (
    <Popover open={isOpen} onOpenChange={turn}>
      <PopoverTrigger
        render={
          <Button
            variant="tool"
            size="sm"
            aria-label={label}
            title={label}
            disabled={isOff}
            focusableWhenDisabled
            aria-describedby={isOff ? "too-many" : undefined}
            className="px-2 max-sm:size-11"
          />
        }
      >
        <Icon aria-hidden /> <span className={hides}>{label}</span>
      </PopoverTrigger>
      <PopoverContent side="top" {...{ className }} aria-label={label}>
        {children(() => turn(false))}
      </PopoverContent>
    </Popover>
  );
}

/** What can be done with the rows or the cards that are ticked. It lies over the foot of a table. */
export function Ticked({
  kind,
  ticks,
  count,
  remove,
  clear,
  label = "Selected rows",
  isOver = true,
}: {
  kind: string;
  ticks: Pick<Ticks, "ids" | "isWaiting" | "isAll" | "all">;
  label?: string;
  /** A board has no foot below it. */
  isOver?: boolean;
  /** How many rows there are. */
  count: number;
  /** Delete these, as one change. */
  remove: (ids: string[]) => void;
  clear: () => void;
}) {
  const { records, canEdit } = useSource();
  const canSay = useCanSay(kind);
  const [isAsking, setAsking] = useState(false);
  const { size } = ticks.ids;
  // What somebody typed stays with them, also when they became a Viewer meanwhile.
  if ((!size && !ticks.isWaiting) || (!canEdit && !isAsking)) return null;
  // One change has no more records, and nobody deletes only a part of what they ticked.
  const isTooMany = size > MOST_AT_ONCE;
  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-x-0 z-30 flex justify-start px-3 pb-3 max-sm:justify-center",
        isOver ? "bottom-(--th-h)" : "bottom-0",
      )}
    >
      <div
        role="toolbar"
        aria-label={label}
        // The messages stand above it.
        data-ticked-bar=""
        className="surface-pop pointer-events-auto flex max-w-full pop-in items-center gap-0.5 rounded-xl p-1 max-sm:flex-wrap max-sm:justify-center max-sm:gap-0"
      >
        <span role="status" className="px-2 font-medium whitespace-nowrap tabular-nums">
          {ticks.isWaiting ? "Selecting…" : `${size.toLocaleString("en")} selected`}
        </span>
        {canEdit && !ticks.isWaiting && size > 1 && !ticks.isAll && (
          <Button variant="tool" size="sm" className="text-text-2 max-sm:h-11" onClick={ticks.all}>
            Select all {count.toLocaleString("en")}
          </Button>
        )}
        <Rule />
        {isTooMany && !ticks.isWaiting && (
          <span id="too-many" role="status" className="px-1.5 text-text-2">
            Up to {MOST_AT_ONCE} can be changed at once
          </span>
        )}
        {!ticks.isWaiting && (
          <Tool
            icon={PencilLine}
            label="Edit a field"
            isOff={isTooMany}
            turned={(isOpen) => {
              setAsking(isOpen);
              if (!isOpen && !canEdit) clear();
            }}
          >
            {(close) => <EditField {...{ kind, close }} ids={[...ticks.ids]} />}
          </Tool>
        )}
        {canEdit &&
          !ticks.isWaiting &&
          records.cellsOf(kind).includes("owner") &&
          canSay("owner") && (
            <Tool icon={UserRound} label="Assign" isOff={isTooMany}>
              {(close) => <NewValue {...{ kind, close }} column="owner" ids={[...ticks.ids]} />}
            </Tool>
          )}
        {canEdit && !ticks.isWaiting && (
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
