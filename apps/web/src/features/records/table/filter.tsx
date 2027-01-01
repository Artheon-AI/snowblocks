import { ListFilter } from "lucide-react";
import { useRef, type KeyboardEvent, type RefObject } from "react";

import { buttonVariants } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useSource } from "@/features/records/source";
import { cn } from "@/lib/utils";
import type { RecordsOfPage } from "@/sync/records/records";
import { canAsk, Chip, listWidth, operatorsIn, stopOf } from "./chip";
import { isBlank, MOST, newFilter, ownOf, saysAll, type Filter } from "./condition";
import { FieldList } from "./field-list";

/** A new condition about a cell, which needs a value. Nothing if a list cannot be asked about it. */
export function filterFor(records: RecordsOfPage, kind: string, name: string) {
  const column = records.column({ kind, column: name })!;
  const operators = operatorsIn(records, kind, column);
  return operators.length ? newFilter(column, operators) : undefined;
}

/** Why there is no other condition. */
export const tooMany = `A list has at most ${String(MOST)} conditions`;

/** Lists the fields. Whoever chooses one is asked for the value. */
export function FilterButton({
  kind,
  count,
  isOpen,
  setOpen,
  add,
  buttonRef,
}: {
  kind: string;
  /** How many conditions there are already. */
  count: number;
  isOpen: boolean;
  setOpen: (is: boolean) => void;
  add: (filter: Filter) => void;
  buttonRef: RefObject<HTMLButtonElement | null>;
}) {
  const { records } = useSource();
  const isAsking = useRef(false);
  const isFull = count >= MOST;
  function choose(filter: Filter) {
    isAsking.current = isBlank(filter) || saysAll(filter);
    setOpen(false);
    add(filter);
  }
  return (
    <Popover
      open={isOpen && !isFull}
      onOpenChange={(open) => {
        if (open) isAsking.current = false;
        setOpen(open);
      }}
    >
      <PopoverTrigger
        ref={buttonRef}
        aria-label="Filter"
        aria-keyshortcuts="/"
        disabled={isFull}
        title={isFull ? tooMany : "Filter  /"}
        className={cn(
          buttonVariants({ variant: "tool", size: "sm" }),
          "px-2 @max-lg/page:w-(--ctl-sm) @max-lg/page:px-0! max-sm:h-11! max-sm:w-[34px]!",
        )}
      >
        <ListFilter aria-hidden /> <span className="@max-lg/page:hidden">Filter</span>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Filter"
        className={cn("w-64", listWidth)}
        // The keyboard goes on to the value, or to how it asks.
        finalFocus={() => !isAsking.current}
      >
        <FieldList
          kind={kind}
          search="Filter by"
          only={canAsk(records, kind)}
          pick={(name) => choose(filterFor(records, kind, name)!)}
          pickText={(value) =>
            choose({ id: crypto.randomUUID(), field: "name", is: "contains", value })
          }
        />
      </PopoverContent>
    </Popover>
  );
}

/** A condition that asks for nothing yet, or no more, and stands among the others while it does. */
export type Unfinished = {
  filter: Filter;
  /** Before which one it stands. */
  at: number;
  /** It never asked for anything. */
  isNew: boolean;
};

/** The conditions of a list, each as a sentence, and whether all of them count or any is enough. */
export function Filters({
  kind,
  filters,
  isAny,
  change,
  setAny,
  unfinished,
  setUnfinished,
  added,
  settle,
  toButton,
}: {
  kind: string;
  /** Each of them asks for something. */
  filters: Filter[];
  /** One of those that somebody added is enough. Those of the view always count. */
  isAny: boolean;
  change: (filters: Filter[]) => void;
  setAny: (is: boolean) => void;
  unfinished: Unfinished | undefined;
  setUnfinished: (next: Unfinished | undefined) => void;
  /** The one that was just added, until `settle` says that it is there. */
  added: string | undefined;
  settle: () => void;
  /** Gives the keyboard to the button that adds one. */
  toButton: () => void;
}) {
  const line = useRef<HTMLUListElement>(null);
  const all = unfinished ? filters.toSpliced(unfinished.at, 0, unfinished.filter) : filters;
  if (!all.length) return null;
  const without = (at: number) =>
    unfinished?.at === at ? filters : filters.toSpliced(filters.indexOf(all[at]!), 1);
  /** The keyboard goes on with the one before, or else with the one that follows. */
  function neighbourOf(at: number) {
    const chips = line.current?.querySelectorAll("[data-chip]");
    const stop = stopOf(chips?.[at - 1] ?? chips?.[at + 1]);
    return stop ? () => stop.focus() : toButton;
  }
  function put(at: number, next: Filter) {
    const rest = without(at);
    if (isBlank(next)) {
      setUnfinished({ filter: next, at, isNew: unfinished?.at === at && unfinished.isNew });
      if (rest !== filters) change(rest);
    } else {
      if (unfinished?.at === at) setUnfinished(undefined);
      change(rest.toSpliced(at, 0, next));
    }
  }
  function remove(at: number) {
    // First, so that whoever presses the next key at once is there already.
    neighbourOf(at)();
    const rest = without(at);
    if (unfinished?.at === at) setUnfinished(undefined);
    else change(rest);
    // The next two begin like the first two.
    if (isAny && ownOf(rest).length < 2) setAny(false);
  }
  function abandon(at: number) {
    // Beside the button nobody removes another one by pressing Backspace once more.
    const goOn = unfinished?.isNew ? toButton : neighbourOf(at);
    setUnfinished(undefined);
    setTimeout(() => {
      // Whoever went on somewhere else stays there.
      if (document.activeElement === document.body) goOn();
    });
  }
  function keydown(event: KeyboardEvent) {
    const from = event.target as HTMLElement;
    const { key } = event;
    // What somebody types in an open list comes by here too.
    if (!line.current?.contains(from) || event.metaKey || event.ctrlKey || event.altKey) return;
    if (key === "ArrowLeft" || key === "ArrowRight") {
      const parts = [...line.current.querySelectorAll<HTMLElement>("[data-part]")];
      parts[parts.indexOf(from) + (key === "ArrowRight" ? 1 : -1)]?.focus();
    } else if (key === "Backspace" || key === "Delete") {
      const chips = [...line.current.querySelectorAll("[data-chip]")];
      const at = chips.indexOf(from.closest("[data-chip]")!);
      // Between two chips there is nothing to remove.
      if (at < 0) return;
      remove(at);
    } else return;
    event.preventDefault();
  }
  const firstOwn = all.findIndex(({ isOfView }) => !isOfView);
  return (
    <ul
      ref={line}
      aria-label="Filters"
      onKeyDown={keydown}
      className="flex max-h-[30dvh] min-h-(--line-h) shrink-0 flex-wrap items-center gap-1 overflow-y-auto border-b border-hair py-1 pr-3 pl-(--space-3)"
    >
      {all.map((filter, at) => (
        <li key={filter.id} className="flex max-w-full min-w-0 items-center gap-1">
          {at > 0 &&
            (all[at - 1]!.isOfView || filter.isOfView ? (
              <span className="shrink-0 px-1.5 text-text-2">and</span>
            ) : (
              <Joins {...{ isAny }} isFirst={at === firstOwn + 1} change={() => setAny(!isAny)} />
            ))}
          <Chip
            {...{ kind, filter, settle }}
            isAdded={filter.id === added}
            change={(next) => put(at, next)}
            remove={() => remove(at)}
            abandon={() => abandon(at)}
          />
        </li>
      ))}
    </ul>
  );
}

/** Stands between two conditions. A press on any of them turns all of them. */
function Joins({
  isAny,
  isFirst,
  change,
}: {
  isAny: boolean;
  /** The keyboard stops only here, and the arrows go on to the others. */
  isFirst: boolean;
  change: () => void;
}) {
  return (
    <button
      type="button"
      data-part="joins"
      tabIndex={isFirst ? 0 : -1}
      title={isAny ? "Any of these is enough" : "All of these count"}
      aria-label={
        isAny
          ? "Or: any of these is enough. Change to and"
          : "And: all of these count. Change to or"
      }
      onClick={change}
      className="h-(--ctl-xs) shrink-0 cursor-pointer rounded-md px-1.5 text-text-2 hover:bg-(--wash-on) hover:text-foreground max-sm:h-(--ctl-sm) max-sm:min-w-(--ctl-sm)"
    >
      {isAny ? "or" : "and"}
    </button>
  );
}
