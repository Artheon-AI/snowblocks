import { ListFilter, X } from "lucide-react";
import { useRef, useState, type RefObject } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PickDay } from "@/features/records/pick-day";
import { PickMany } from "@/features/records/picker";
import { personIn, shortName, useSource, wordsOf } from "@/features/records/source";
import { dayLabel, today } from "@/lib/days";
import { cn } from "@/lib/utils";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Column } from "@/sync/records/types";
import { useShown } from "@/sync/records/use-records";
import {
  isBlank,
  LONGEST,
  MOST,
  MOST_VALUES,
  newFilter,
  operatorsOf,
  periods,
  takesEmpty,
  waysOf,
  words,
  type Filter,
} from "./condition";
import { FieldList } from "./field-list";

/** What a list of this kind is asked about under this name. */
export const askedOf = (records: RecordsOfPage, kind: string, field: string) =>
  records
    .cellsOf(kind)
    .map((name) => records.column({ kind, column: name })!)
    .find(({ asks }) => asks === field);
const operatorsIn = (records: RecordsOfPage, kind: string, { asks }: Column) =>
  operatorsOf(records.fields(kind) ?? [], asks);

/** A new condition about a cell. Nothing if a list cannot be asked about it. */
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
  /** `isFinished` says that it needs nothing more. */
  add: (filter: Filter, isFinished: boolean) => void;
  buttonRef: RefObject<HTMLButtonElement | null>;
}) {
  const { records } = useSource();
  const hasChosen = useRef(false);
  const isFull = count >= MOST;
  function choose(filter: Filter, isFinished: boolean) {
    hasChosen.current = !isFinished;
    setOpen(false);
    add(filter, isFinished);
  }
  return (
    <Popover
      open={isOpen && !isFull}
      onOpenChange={(open) => {
        if (open) hasChosen.current = false;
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
        className="w-64"
        // The keyboard goes on to the value.
        finalFocus={() => !hasChosen.current}
      >
        <FieldList
          kind={kind}
          search="Filter by"
          only={(name) =>
            operatorsIn(records, kind, records.column({ kind, column: name })!).length > 0
          }
          pick={(name) => choose(filterFor(records, kind, name)!, false)}
          pickText={(value) =>
            choose({ id: crypto.randomUUID(), field: "name", is: "contains", value }, true)
          }
        />
      </PopoverContent>
    </Popover>
  );
}

/** The conditions of a list, each as a sentence. All of them hold. */
export function Filters({
  kind,
  filters,
  fresh,
  change,
  leave,
}: {
  kind: string;
  filters: Filter[];
  /** The ID of the one that was just added, which opens at once. */
  fresh: string | undefined;
  change: (filters: Filter[]) => void;
  /** The last one with the keyboard is gone. */
  leave: () => void;
}) {
  const line = useRef<HTMLUListElement>(null);
  if (!filters.length) return null;
  function remove(at: number) {
    change(filters.toSpliced(at, 1));
    setTimeout(() => {
      const left = line.current?.querySelectorAll<HTMLElement>("[data-chip]");
      if (left?.length) left[Math.min(at, left.length - 1)]!.focus();
      else leave();
    });
  }
  return (
    <ul
      ref={line}
      aria-label="Filters"
      className="flex max-h-[30dvh] min-h-(--line-h) shrink-0 flex-wrap items-center gap-1 overflow-y-auto border-b border-hair py-1 pr-3 pl-(--space-3)"
    >
      {filters.map((filter, at) => (
        <li key={filter.id} className="flex max-w-full min-w-0 items-center gap-1">
          {at > 0 && <span className="shrink-0 px-1.5 text-text-2">and</span>}
          <Chip
            {...{ kind, filter }}
            isFresh={fresh === filter.id}
            change={(next) => change(filters.toSpliced(at, 1, next))}
            remove={() => remove(at)}
          />
        </li>
      ))}
    </ul>
  );
}

function Chip({
  kind,
  filter,
  isFresh,
  change,
  remove,
}: {
  kind: string;
  filter: Filter;
  isFresh: boolean;
  change: (filter: Filter) => void;
  remove: () => void;
}) {
  const { records } = useSource();
  const [isOpen, setOpen] = useState(isFresh);
  const column = askedOf(records, kind, filter.field);
  const label = column?.label ?? filter.field;
  return (
    <span className="flex h-(--ctl-sm) max-w-full min-w-0 items-stretch overflow-hidden rounded-lg border border-hair-2 bg-card shadow-(--sh-card) max-sm:h-11">
      <Popover open={isOpen && !!column} onOpenChange={setOpen}>
        <PopoverTrigger
          data-chip=""
          onKeyDown={(event) => {
            if (event.key !== "Backspace" && event.key !== "Delete") return;
            event.preventDefault();
            remove();
          }}
          className="flex min-w-0 items-center gap-1 px-2 -outline-offset-2 hover:bg-(--card-hover)"
        >
          <Sentence {...{ label, column, filter }} />
        </PopoverTrigger>
        <PopoverContent aria-label={`Filter by ${label.toLowerCase()}`} className="w-72 gap-1">
          {column && (
            <Asked {...{ column, filter, change }} operators={operatorsIn(records, kind, column)} />
          )}
        </PopoverContent>
      </Popover>
      <button
        type="button"
        aria-label={`Remove the filter ${label}`}
        onClick={remove}
        className="grid w-6 shrink-0 place-items-center border-l border-hair text-icon -outline-offset-2 hover:bg-(--card-hover) hover:text-foreground max-sm:w-11"
      >
        <X aria-hidden className="size-3" />
      </button>
    </span>
  );
}

const daysOf = (count: number) => `${String(count)} ${count === 1 ? "day" : "days"}`;
/** Names as somebody lists them, of which the first ones stand for many. */
function anyOf(names: string[]) {
  const [last, ...rest] = names.toReversed();
  if (names.length > 3)
    return `${names.slice(0, 2).join(", ")} or ${String(names.length - 2)} more`;
  return rest.length ? `${rest.toReversed().join(", ")} or ${last!}` : (last ?? "");
}
const no: string[] = [];

/** What a condition says, such as "Created is in the last 30 days". */
function Sentence({
  label,
  column,
  filter,
}: {
  label: string;
  column: Column | undefined;
  filter: Filter;
}) {
  const source = useSource();
  const { is, value, orEmpty } = filter;
  const chosen = Array.isArray(value) ? value : no;
  useShown(source.records, column?.is.type === "link" ? chosen : no);
  function said() {
    if (is === "empty" || is === "filled") return "";
    if (!column || isBlank(filter)) return "…";
    if (Array.isArray(value))
      return anyOf(
        value.map((id) => {
          const person = column.is.type === "person" && personIn(source, id)?.person;
          return person ? shortName(source, person) : wordsOf(source, column.is, id);
        }),
      );
    if (typeof value === "number") return `${daysOf(value)}${is === "more_than_ago" ? " ago" : ""}`;
    if (is === "before" || is === "after") return dayLabel(value);
    return column.is.type === "number" ? wordsOf(source, column.is, value) : value;
  }
  const text = said();
  return (
    <>
      <span className="truncate text-text-2">{label}</span>{" "}
      <span className="shrink-0 text-text-2">{words[is]}</span>{" "}
      {text && <span className="truncate font-medium">{text}</span>}{" "}
      {orEmpty && column && takesEmpty(column, filter) && !isBlank(filter) && (
        <span className="shrink-0 text-text-2">or empty</span>
      )}
    </>
  );
}

/** Asks for the way and the value. The list follows with every change. */
function Asked({
  column,
  operators,
  filter,
  change,
}: {
  column: Column;
  operators: Filter["is"][];
  filter: Filter;
  change: (filter: Filter) => void;
}) {
  return (
    <>
      <div
        role="group"
        aria-label="Condition"
        className="flex flex-wrap gap-0.5 border-b border-hair p-1 pb-1.5"
      >
        {waysOf(column, operators, filter, today()).map(({ is, name, value }) => (
          <button
            key={is}
            type="button"
            aria-pressed={filter.is === is}
            onClick={() => change({ ...filter, is, value })}
            className="h-(--ctl-xs) rounded-md px-1.5 text-xs text-text-2 hover:bg-(--wash-hover) aria-pressed:bg-(--wash-press) aria-pressed:font-medium aria-pressed:text-foreground max-sm:h-9 max-sm:px-2.5"
          >
            {name}
          </button>
        ))}
      </div>
      <Wanted
        key={filter.is}
        {...{ column, filter }}
        change={(value) => change({ ...filter, value })}
      />
      {takesEmpty(column, filter) && (
        <label className="flex h-(--ctl-sm) shrink-0 cursor-pointer items-center gap-2 px-2 text-text-2 max-sm:h-11">
          <Checkbox
            checked={!!filter.orEmpty}
            onCheckedChange={(orEmpty) => change({ ...filter, orEmpty })}
          />
          Or empty
        </label>
      )}
    </>
  );
}

const box =
  "surface-field h-(--ctl) min-w-0 rounded-lg px-2.5 outline-offset-1 focus-visible:outline-2 max-sm:h-11 max-sm:text-base";

/** The value of a condition, in the way that its field and its operator need it. */
function Wanted({
  column: { is: type, label },
  filter: { is, value },
  change,
}: {
  column: Column;
  filter: Filter;
  change: (value: Filter["value"]) => void;
}) {
  if (is === "empty" || is === "filled") return null;
  if (is === "is" || is === "is_not")
    return (
      <PickMany
        {...{ label }}
        is={type}
        value={Array.isArray(value) ? value : no}
        most={MOST_VALUES}
        pick={change}
      />
    );
  if (is === "during")
    return (
      <div role="group" aria-label="Period" className="grid grid-cols-3 gap-1 p-1.5">
        {periods.map((period) => (
          <Button
            key={period}
            size="xs"
            variant={value === period ? "default" : "secondary"}
            aria-pressed={value === period}
            onClick={() => change(period)}
          >
            {period.charAt(0).toUpperCase() + period.slice(1)}
          </Button>
        ))}
      </div>
    );
  if (is === "in_last" || is === "more_than_ago")
    return <Days isAgo={is === "more_than_ago"} count={Number(value)} change={change} />;
  if (is === "before" || is === "after")
    return <PickDay {...{ label }} value={String(value)} pick={change} />;
  const isNumber = type.type === "number";
  return (
    <div className="p-1.5">
      <input
        autoFocus
        aria-label={label}
        inputMode={isNumber ? "decimal" : "text"}
        autoComplete="off"
        spellCheck={false}
        maxLength={LONGEST}
        value={String(value)}
        placeholder={isNumber ? "0" : "Text"}
        onChange={(event) =>
          change(isNumber ? event.target.value.replace(/[^\d.,-]/g, "") : event.target.value)
        }
        className={cn(box, "w-full")}
      />
    </div>
  );
}

/** A number of days, typed or one of the usual ones. */
function Days({
  isAgo,
  count,
  change,
}: {
  isAgo: boolean;
  count: number;
  change: (count: number) => void;
}) {
  const [text, setText] = useState(String(count));
  return (
    <div className="flex flex-col gap-2 p-1.5">
      <label className="flex items-center gap-2">
        <input
          autoFocus
          aria-label="Days"
          inputMode="numeric"
          autoComplete="off"
          value={text}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => {
            const next = event.target.value.replace(/\D/g, "").slice(0, 4);
            setText(next);
            if (Number(next)) change(Number(next));
          }}
          className={cn(box, "w-20 text-right tabular-nums")}
        />
        <span className="text-text-2">{isAgo ? "days ago" : "days"}</span>
      </label>
      <div className="flex gap-1">
        {[7, 14, 30, 60, 90].map((usual) => (
          <Button
            key={usual}
            size="xs"
            variant={count === usual ? "default" : "secondary"}
            aria-pressed={count === usual}
            className="flex-1 tabular-nums"
            onClick={() => {
              setText(String(usual));
              change(usual);
            }}
          >
            {usual}
          </Button>
        ))}
      </div>
    </div>
  );
}
