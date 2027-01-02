import { Menu } from "@base-ui/react/menu";
import { X } from "lucide-react";
import { Fragment, memo, useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";

import { MenuChoice, MenuRule, menuSurface } from "@/components/menu";
import { calledAmong } from "@/components/person";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { personIn, useSource, wordsOf } from "@/features/records/source";
import { starsOf } from "@/features/records/stars";
import { sayAmount } from "@/lib/amounts";
import { shortDay } from "@/lib/days";
import { useToday } from "@/lib/today";
import { asList } from "@/lib/press-outside";
import { cn } from "@/lib/utils";
import type { RecordsOfPage } from "@/sync/records/records";
import { ownType } from "@/sync/records/reading";
import type { Column } from "@/sync/records/types";
import { useShown } from "@/sync/records/use-records";
import {
  about,
  amountFrom,
  canBeEmpty,
  counts,
  daysAsked,
  isBlank,
  operatorsOf,
  saysAll,
  takesEmpty,
  waysOf,
  words,
  type Filter,
} from "./condition";
import { FieldIcon, FieldList } from "./field-list";
import { FilterValue } from "./filter-value";
import { daysOf } from "./typed-days";

/** The cell of this kind that a list is asked about under this name. */
const nameOf = (records: RecordsOfPage, kind: string, field: string) =>
  records.cellsOf(kind).find((name) => records.column({ kind, column: name })!.asks === field);
export function askedOf(records: RecordsOfPage, kind: string, field: string) {
  const column = nameOf(records, kind, field);
  return column === undefined ? undefined : records.column({ kind, column });
}
export const operatorsIn = (records: RecordsOfPage, kind: string, { asks }: Column) =>
  operatorsOf(records.fields(kind) ?? [], asks);
/** Whether a list can be asked about this cell. */
export const canAsk = (records: RecordsOfPage, kind: string) => (name: string) =>
  operatorsIn(records, kind, records.column({ kind, column: name })!).length > 0;

/** On a phone a list is as wide as the screen. */
export const listWidth = "max-sm:w-[calc(100vw-1rem)]";

/** Names as somebody lists them, of which the first ones stand for many. */
function anyOf(names: string[]) {
  const [last, ...rest] = names.toReversed();
  if (names.length > 3)
    return `${names.slice(0, 2).join(", ")} or ${String(names.length - 2)} more`;
  return rest.length ? `${rest.toReversed().join(", ")} or ${last!}` : (last ?? "");
}
const no: string[] = [];

/** What a condition says between its field and "or empty": how it asks, and for what. */
function useSaid(column: Column | undefined, filter: Filter): [way: string, value: string] {
  const source = useSource();
  const today = useToday(source.zone);
  const { is, value } = filter;
  const chosen = Array.isArray(value) ? value : no;
  useShown(source.records, column?.is.type === "link" ? chosen : no);
  // Nothing at all is one of the values, wherever the list of them has it.
  if (is === "empty" && column && canBeEmpty(column)) return [words.is, "empty"];
  if (is === "empty" || is === "filled") return [words[is], ""];
  function said() {
    if (!column || isBlank(filter)) return "…";
    if (Array.isArray(value))
      return anyOf(
        value.map((id) => {
          const person = column.is.type === "person" && personIn(source, id)?.person;
          return person ? calledAmong(source.people, person, true) : wordsOf(source, column.is, id);
        }),
      );
    if (typeof value === "boolean") return value ? "yes" : "no";
    if (counts(is)) {
      const end = { more_than_ago: " ago", more_than_away: " away" }[is as string] ?? "";
      return `${daysOf(Number(value))}${end}`;
    }
    if (is === "before" || is === "after") return shortDay(String(value), today);
    const amount = amountFrom(column.is, String(value));
    if (column.is.type === "days") return daysOf(Number(amount ?? 0));
    // It can come from an address, and asks nothing if it cannot be compared.
    if (column.is.type === "money")
      return amount === undefined ? "…" : sayAmount(String(amount), column.is.currencies[0]);
    if (ownType(column.is) === "rating") return starsOf(Number(amount ?? 0));
    return is === "during" ? String(value) : wordsOf(source, column.is, String(amount ?? value));
  }
  return [words[is], said()];
}

/** A list that fades out stays as it was, also when the question behind it is another one again. */
const WhileOpen = memo(
  ({ children }: { isOpen: boolean; children: ReactNode }) => children,
  (_, next) => !next.isOpen,
);

type Part = "field" | "way" | "value";
const part =
  "flex min-w-0 cursor-pointer items-center -outline-offset-2 hover:bg-(--card-hover) aria-expanded:bg-(--wash-press) max-sm:min-w-11 max-sm:justify-center";
/** The part at which the keyboard stops: the value, or how it asks where that says it all. */
export const stopOf = (chip: Element | null | undefined) =>
  chip?.querySelector<HTMLElement>("[data-part=value]") ??
  chip?.querySelector<HTMLElement>("[data-part=way]");

/**
 * One condition as a sentence. Its field, how it asks and its value are pressed one by one, and
 * each opens one short list.
 */
export function Chip({
  kind,
  filter: saved,
  isAdded,
  settle,
  change,
  remove,
  abandon,
}: {
  kind: string;
  /** A blank one was just added, and asks for its value at once. */
  filter: Filter;
  /** It was just added. Without a value to ask for, it shows how else it can ask. */
  isAdded: boolean;
  /** It is there, and not just added any more. */
  settle: () => void;
  change: (filter: Filter) => void;
  remove: () => void;
  /** Nobody is at it any more, and it asks for nothing. */
  abandon: () => void;
}) {
  const { records, zone } = useSource();
  const today = useToday(zone);
  /** Another question that needs a value first. Until then the one before goes on. */
  const [draft, setDraft] = useState<Filter>();
  const filter = draft ?? saved;
  const [open, setOpen] = useState<Part | undefined>(
    isBlank(saved) && !saved.isOfView ? "value" : isAdded && saysAll(saved) ? "way" : undefined,
  );
  const settled = useEffectEvent(settle);
  useEffect(() => {
    if (isAdded) settled();
  }, [isAdded]);
  const chip = useRef<HTMLSpanElement>(null);
  /** The part that somebody pressed. The lists after the first one open by themselves. */
  const pressed = useRef<Part>("value");
  /** Where the keyboard goes once a list closes. Nowhere if another one opens. */
  const goal = useRef<Part>(undefined);
  const column = askedOf(records, kind, filter.field);
  const [way, value] = useSaid(column, filter);
  const label = column?.label ?? filter.field;
  const operators = column ? operatorsIn(records, kind, column) : [];
  const orEmpty = !!filter.orEmpty && !!column && takesEmpty(column, filter) && !isBlank(filter);

  function close(to: Part) {
    // Whoever gave up the other question is back where they pressed.
    goal.current = draft ? pressed.current : to;
    setOpen(undefined);
    setDraft(undefined);
    if (!draft && isBlank(saved)) abandon();
  }
  function show(next: Part) {
    goal.current = undefined;
    setOpen(next);
  }
  /** Another field or another way to ask. It counts at once unless it needs a value. */
  function ask(next: Filter) {
    if (!isBlank(next)) {
      setDraft(undefined);
      change(next);
      goal.current = open;
      return setOpen(undefined);
    }
    if (isBlank(saved)) change(next);
    else setDraft(next);
    show("value");
  }
  function say(next: Filter) {
    if (draft && isBlank(next)) return setDraft(next);
    setDraft(undefined);
    change(next);
  }
  const listOf = (one: Part) => ({
    open: open === one && !!column,
    onOpenChange(
      isOpen: boolean,
      { reason, event }: { reason: string; event: Event & { relatedTarget?: EventTarget | null } },
    ) {
      if (isOpen) {
        pressed.current = one;
        return show(one);
      }
      if (reason === "item-press") return;
      // Another part of it is not elsewhere, and opens its own list.
      const isInside = [event.target, event.relatedTarget].some(
        (to) => to instanceof Node && chip.current?.contains(to),
      );
      if (reason !== "trigger-press" && reason !== "escape-key" && isInside && isBlank(filter))
        return;
      close(one);
    },
  });
  function finalFocus() {
    const now = document.activeElement;
    // Whoever pressed a field somewhere else types there.
    const isElsewhere =
      now?.matches("input, textarea, [contenteditable=true]") &&
      !now.closest("[role=dialog], [role=menu]");
    if (!goal.current || isElsewhere) return false;
    // "Is filled in" has no value to go back to.
    const to = chip.current?.querySelector<HTMLElement>(`[data-part=${goal.current}]`);
    return to ?? stopOf(chip.current) ?? false;
  }
  // The other ways begin with what it really asks, so that the first one has its value again.
  const ways = waysOf(operators, saved.field === filter.field ? saved : filter);

  return (
    <span
      ref={chip}
      role="group"
      data-chip=""
      data-together=""
      aria-label={[label, way, value, orEmpty && "or empty"].filter(Boolean).join(" ")}
      // The hairline stands outside of what a thumb needs.
      className="flex h-(--ctl-sm) max-w-full min-w-0 items-stretch overflow-hidden rounded-lg border border-hair-2 bg-card shadow-(--sh-card) max-sm:h-[46px]"
    >
      <Popover {...listOf("field")}>
        <PopoverTrigger
          data-part="field"
          tabIndex={-1}
          aria-label={`Field: ${label}`}
          className={cn(part, "max-w-44 shrink-0 gap-1.5 pr-1 pl-2 text-text-2")}
        >
          {column && <FieldIcon is={column.is} of={column.of} />}
          <span className="truncate">{label}</span>
        </PopoverTrigger>
        <PopoverContent
          aria-label="Field"
          className={cn("w-64", listWidth)}
          finalFocus={finalFocus}
        >
          <FieldList
            kind={kind}
            search="Filter by"
            only={canAsk(records, kind)}
            chosen={nameOf(records, kind, filter.field)}
            pick={(name) => {
              const next = records.column({ kind, column: name })!;
              if (next.asks === saved.field && !isBlank(saved)) return ask(saved);
              if (next.asks === filter.field) return show("value");
              ask(about(filter, [column!, operators], [next, operatorsIn(records, kind, next)]));
            }}
          />
        </PopoverContent>
      </Popover>
      <Menu.Root modal={false} {...listOf("way")}>
        <Menu.Trigger
          data-part="way"
          tabIndex={value ? -1 : 0}
          aria-label={`Condition: ${way}`}
          className={cn(part, "shrink-0 px-1 text-text-2")}
        >
          {way}
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="start" sideOffset={4} collisionPadding={8} className="z-50">
            <Menu.Popup ref={asList} className={menuSurface} finalFocus={finalFocus}>
              <Menu.RadioGroup value={filter.is}>
                {ways.map(({ is, name, to }) => (
                  <Fragment key={is}>
                    {is === "empty" && <MenuRule />}
                    <MenuChoice
                      value={is}
                      onClick={() => (is === filter.is && !isBlank(to) ? close("way") : ask(to))}
                    >
                      {name}
                    </MenuChoice>
                  </Fragment>
                ))}
              </Menu.RadioGroup>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {value && (
        <Popover {...listOf("value")}>
          <PopoverTrigger
            data-part="value"
            title={daysAsked(filter, today) || undefined}
            aria-label={`Value: ${value}${orEmpty ? " or empty" : ""}`}
            className={cn(part, "pr-2 pl-1")}
          >
            <span className={cn("truncate", value === "…" ? "text-text-3" : "font-medium")}>
              {value}
            </span>
            {orEmpty && <span className="shrink-0 pl-1 text-text-2">or empty</span>}
          </PopoverTrigger>
          <PopoverContent
            aria-label={`Filter by ${label.toLowerCase()}`}
            className={cn("w-72", listWidth)}
            finalFocus={finalFocus}
          >
            {column && (
              <WhileOpen isOpen={open === "value"}>
                <FilterValue
                  key={`${filter.field} ${draft ? filter.is : ""}`}
                  {...{ column, operators, filter }}
                  change={say}
                  done={(next) => {
                    if (!next) return close("value");
                    say(next);
                    goal.current = "value";
                    setOpen(undefined);
                  }}
                />
              </WhileOpen>
            )}
          </PopoverContent>
        </Popover>
      )}
      <button
        type="button"
        data-part="remove"
        tabIndex={-1}
        aria-label={`Remove the filter ${label}`}
        onClick={remove}
        className="grid w-6 shrink-0 place-items-center border-l border-hair text-icon -outline-offset-2 hover:bg-(--card-hover) hover:text-foreground max-sm:w-11"
      >
        <X aria-hidden className="size-3" />
      </button>
    </span>
  );
}
