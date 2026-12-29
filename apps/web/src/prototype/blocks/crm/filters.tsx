// PROTOTYPE ONLY. The conditions of a view as chips that read as sentences. A chip has three parts,
// the field, the way to ask and the value, and a press on one opens the short list for that part
// alone. The word between two chips says whether all of them count or any, and a chip can hold a
// few conditions of its own.
import { ListFilter, Plus, X } from "lucide-react";
import {
  Fragment,
  memo,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { flushSync } from "react-dom";

import { cn } from "@/lib/utils";

import { Button } from "../../ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { FieldIcon, FieldList } from "./field-list";
import { newFilter, otherField, says, spoken, waysOf, type Ask } from "./filter-ask";
import { FilterValue } from "./filter-value";
import { blank, type Data, type Filter, type Kind, type Match } from "./model";
import { asks, finished } from "./query";
import { fieldAt } from "./schema";

/** Where the focus rests on a chip: its value, or its way where that says it all. */
const endOf = (chip: Element | null | undefined) =>
  chip?.querySelector<HTMLElement>("[data-part=value]") ??
  chip?.querySelector<HTMLElement>("[data-part=way]");

/** Somebody pressed a control outside the filter, so the focus stays there. */
const isElsewhere = () => {
  const at = document.activeElement?.closest("button, a, input, textarea, [contenteditable]");
  return Boolean(at && !at.closest("[data-chip], [data-slot$=-content]"));
};

type At = { data: Data; kind: Kind; listId?: string | undefined };

/** On a phone a list is as wide as the screen, and it never leaves it. */
const LIST =
  "max-h-(--available-height) gap-0 p-1 max-sm:w-[calc(100vw-1rem)] max-sm:max-w-[calc(100vw-1rem)] max-sm:**:data-[slot=input-group]:h-(--ctl)!";
const PART =
  "flex min-w-0 items-center outline-none hover:bg-(--card-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-expanded:bg-(--wash-press) max-sm:min-w-(--ctl-sm) max-sm:justify-center";

// Its hairline stands outside the 44px a thumb needs.
const CHIP =
  "flex h-(--ctl-sm) max-w-full min-w-0 items-stretch overflow-hidden rounded-lg border border-hair-2 bg-card shadow-(--sh-card) max-sm:h-[calc(var(--ctl-sm)+2px)]";

/** What a chip of a few conditions says, on one line. */
function Sentence({ at, filter }: { at: At; filter: Filter }) {
  const parts = filter.parts ?? [];
  return (
    <span className="truncate">
      {parts.map((part, index) => {
        const field = fieldAt(at.data, at.kind, part.field, at.listId);
        if (!field) return null;
        const [verb, value] = says(at.data, field, part);
        return (
          <Fragment key={part.id}>
            {index > 0 && (
              <span className="text-text-3">{filter.match === "all" ? " and " : " or "}</span>
            )}
            <span className="text-text-2">
              {spoken(field)} {verb}{" "}
            </span>
            <span className="font-medium">{value}</span>
            {part.orEmpty && <span className="text-text-2"> or empty</span>}
          </Fragment>
        );
      })}
    </span>
  );
}

// ---------------------------------------------------------------- one condition

type Part = "field" | "way" | "value";
type ChipProps = {
  at: At;
  filter: Filter;
  change: (filter: Filter) => void;
  remove: () => void;
  /** Takes it away when it asks nothing and nobody is at it any more. `to` is where the focus goes. */
  leave: (to: "adder" | "neighbour") => void;
  /** It was just added, so its value is asked for at once. */
  fresh: boolean;
  /** Turns it into one of a few, joined by the other word. */
  more?: { name: string; add: () => void } | undefined;
};

/** A list that is fading out stays as it was, also when the question under it changes. */
const WhileOpen = memo(
  function WhileOpen({ children }: { open: boolean; children: ReactNode }) {
    return children;
  },
  (_, next) => !next.open,
);

/** Its value has still to be chosen. */
const wants = ({ op, value }: Ask) => op !== "empty" && op !== "filled" && blank(value);

function Chip({ at, filter, change, remove, leave, fresh, more }: ChipProps) {
  /** Asked in another way or about another field, and still without a value of its own. */
  const [draft, setDraft] = useState<Filter | null>(null);
  const shown = draft ?? filter;
  const field = fieldAt(at.data, at.kind, shown.field, at.listId);
  const [verb, value] = field ? says(at.data, field, shown) : ["", ""];
  const [list, setList] = useState<Part | null>(fresh ? (value ? "value" : "way") : null);
  const chip = useRef<HTMLSpanElement>(null);
  /** The list that is open, for one that is still fading out. */
  const current = useRef(list);
  /** The last thing it asked, and the part that was pressed to ask something else. */
  const old = useRef<{ filter: Filter; part: Part } | null>(null);
  /** The part the focus goes back to, when that is not the one whose list was open. */
  const returns = useRef<Part | null>(null);
  /** A press on another part closes this list before it opens the next one. */
  const pressed = useRef(false);
  const real = asks(filter);
  const had = useRef(real);
  const go = (to: Part | null) => {
    current.current = to;
    if (to) returns.current = null;
    setList(to);
  };
  const returnTo = (part: Part) => {
    returns.current = part;
    if (!isElsewhere()) chip.current?.querySelector<HTMLElement>(`[data-part=${part}]`)?.focus();
  };
  const forget = () => {
    if (!draft) return;
    if (old.current) returnTo(old.current.part);
    setDraft(null);
  };
  /** Every list is closed. What asks nothing goes, or what it asked before comes back. */
  const rest = () => {
    const before = old.current;
    old.current = null;
    if (real) return;
    if (!before) return leave(had.current ? "neighbour" : "adder");
    returnTo(before.part);
    change(before.filter);
  };
  const onClosed = useEffectEvent(rest);
  const onReleased = useEffectEvent(() => {
    pressed.current = false;
    if (current.current !== null) return;
    forget();
    rest();
  });
  useLayoutEffect(() => {
    if (real) had.current = true;
    if (list === null && !pressed.current) onClosed();
  }, [list, real]);
  useEffect(() => {
    const down = (event: PointerEvent) => {
      if (event.target instanceof Node && chip.current?.contains(event.target))
        pressed.current = true;
    };
    // The click comes after it, however long the press was.
    let timer = 0;
    const up = () => {
      if (pressed.current) timer = window.setTimeout(onReleased, 50);
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, []);
  if (!field) return null;
  const toggle = (part: Part) => (on: boolean) => {
    if (on) return go(part);
    if (current.current !== part) return;
    if (!pressed.current) forget();
    go(null);
  };
  const withAsk = ({ op, value: next, orEmpty }: Ask): Filter => ({
    id: filter.id,
    field: shown.field,
    op,
    value: next,
    ...(orEmpty ? { orEmpty } : {}),
  });
  const settle = (next: Filter) => {
    setDraft(null);
    change(next);
  };
  /** Asks for the value first. Until then the view goes on with the old question. */
  const hold = (next: Filter, part: Part, then: Part) => {
    if (real) old.current = { filter, part };
    else if (old.current) old.current.part = part;
    setDraft(next);
    go(then);
  };
  const ask = (to: Ask) => {
    const next = withAsk(to);
    if (draft && !asks(next)) setDraft(next);
    else settle(next);
  };
  /** The other ways start from what is really asked, so that the first one is there to go back to. */
  const from = shown.field === filter.field ? filter : shown;
  const starts = waysOf(field, from);
  /** To the part that was opened. "Is filled in" has no value to go back to. */
  const back = (part: Part) => () =>
    // Another list has the focus by now, or the chip became something else.
    current.current === null &&
    (chip.current?.querySelector<HTMLElement>(`[data-part=${returns.current ?? part}]`) ??
      endOf(chip.current) ??
      false);
  return (
    <span
      ref={chip}
      role="group"
      aria-label={[spoken(field), verb, value, shown.orEmpty && "or empty"]
        .filter(Boolean)
        .join(" ")}
      className={CHIP}
    >
      <Popover open={list === "field"} onOpenChange={toggle("field")}>
        <PopoverTrigger
          render={
            <button
              type="button"
              data-part="field"
              tabIndex={-1}
              aria-label={`Field: ${spoken(field)}`}
              className={cn(PART, "max-w-44 shrink-0 gap-1.5 pr-1 pl-2 text-text-2")}
            />
          }
        >
          <FieldIcon field={field} />
          <span className="truncate">{spoken(field)}</span>
        </PopoverTrigger>
        <PopoverContent align="start" className={cn(LIST, "w-64")} finalFocus={back("field")}>
          <FieldList
            {...at}
            placeholder="Filter by"
            chosen={shown.field}
            onPick={(path) => {
              const to = fieldAt(at.data, at.kind, path, at.listId);
              if (!to) return;
              if (path === filter.field && real) {
                setDraft(null);
                go(null);
                return;
              }
              if (path === shown.field) return go("value");
              const next = otherField(shown, field, to, path);
              if (to.type === "step") hold(next, "field", "way");
              else if (wants(next)) hold(next, "field", "value");
              else {
                settle(next);
                go(null);
              }
            }}
          />
        </PopoverContent>
      </Popover>
      <DropdownMenu open={list === "way"} onOpenChange={toggle("way")}>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              data-part="way"
              tabIndex={value ? -1 : 0}
              aria-label={`Condition: ${verb}`}
              className={cn(PART, "shrink-0 px-1 text-text-2")}
            />
          }
        >
          {verb}
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-56" finalFocus={back("way")}>
          {waysOf(field, shown).map((way) => (
            <Fragment key={way.id}>
              {way.id === "empty" && field.type !== "step" && <DropdownMenuSeparator />}
              <DropdownMenuCheckboxItem
                checked={way.on}
                closeOnClick
                onCheckedChange={() => {
                  const { to, guess } = starts.find(({ id }) => id === way.id) ?? way;
                  const next = withAsk(to);
                  if (wants(next) || guess) hold(next, "way", "value");
                  else if (draft || !way.on) settle(next);
                }}
              >
                {way.name}
              </DropdownMenuCheckboxItem>
            </Fragment>
          ))}
          {more && real && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={more.add}>
                <Plus />
                {more.name}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {value && (
        <Popover open={list === "value"} onOpenChange={toggle("value")}>
          <PopoverTrigger
            render={
              <button
                type="button"
                data-part="value"
                aria-label={`Value: ${value}`}
                className={cn(PART, "pr-2 pl-1")}
              />
            }
          >
            <span className={cn("truncate", value === "…" ? "text-text-3" : "font-medium")}>
              {value}
            </span>
            {shown.orEmpty && <span className="shrink-0 pl-1 text-text-2">or empty</span>}
          </PopoverTrigger>
          <PopoverContent align="start" className={cn(LIST, "w-72")} finalFocus={back("value")}>
            <WhileOpen open={list === "value"}>
              <FilterValue
                key={shown.field}
                field={field}
                filter={shown}
                change={ask}
                done={(next) => {
                  if (next) ask(next);
                  go(null);
                }}
              />
            </WhileOpen>
          </PopoverContent>
        </Popover>
      )}
      <Remove name={spoken(field)} remove={remove} />
    </span>
  );
}

function Remove({ name, remove }: { name: string; remove: () => void }) {
  return (
    <button
      type="button"
      data-part="remove"
      tabIndex={-1}
      aria-label={`Remove the filter ${name}`}
      onClick={remove}
      className="grid w-6 shrink-0 place-items-center border-l border-hair text-icon outline-none hover:bg-(--card-hover) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset max-sm:w-(--ctl-sm)"
    >
      <X className="size-3" />
    </button>
  );
}

// ---------------------------------------------------------------- a few in one chip

/** A press opens them as the chips they are, one under the other. */
function GroupChip({ at, filter, change, remove, fresh }: ChipProps) {
  const [open, setOpen] = useState(fresh);
  const [made, setMade] = useState<string | null>(null);
  const [adding, setAdding] = useState(fresh);
  const parts = filter.parts ?? [];
  const names = parts.map((part) => fieldAt(at.data, at.kind, part.field, at.listId)?.name ?? "");
  const close = () => {
    setOpen(false);
    setAdding(false);
    // One condition needs no group, and none needs no chip.
    const [one] = finished([filter]);
    if (!one) remove();
    else if (one.parts) change(one);
    else {
      flushSync(() => change(one));
      requestAnimationFrame(() =>
        endOf(document.querySelector(`[data-chip="${filter.id}"]`))?.focus(),
      );
    }
  };
  return (
    <span className={CHIP}>
      <Popover open={open} onOpenChange={(on) => (on ? setOpen(true) : close())}>
        <PopoverTrigger
          render={<button type="button" data-part="value" className={cn(PART, "px-2")} />}
        >
          <Sentence at={at} filter={filter} />
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className={cn(LIST, "w-auto max-w-96 min-w-64 gap-1")}
          // The fields for the next one are open over it already.
          initialFocus={() => !adding}
        >
          <div className="flex flex-col items-start gap-1 p-1">
            <FilterChips
              {...at}
              filters={parts}
              match={filter.match ?? "any"}
              fresh={made}
              onFresh={setMade}
              nested
              onChange={(next, match) =>
                change({ ...filter, parts: next, ...(match ? { match } : {}) })
              }
            />
          </div>
          <Popover open={adding} onOpenChange={setAdding}>
            <PopoverTrigger
              render={
                <Button
                  data-adds-filter
                  variant="ghost"
                  size="sm"
                  className="justify-start font-normal text-text-2"
                />
              }
            >
              <Plus data-icon="inline-start" />
              Another condition
            </PopoverTrigger>
            <PopoverContent align="start" className={cn(LIST, "w-64")}>
              <FieldList
                {...at}
                placeholder="Filter by"
                onPick={(path) => {
                  const field = fieldAt(at.data, at.kind, path, at.listId);
                  if (!field) return;
                  const next = newFilter(field, path);
                  setMade(next.id);
                  setAdding(false);
                  change({ ...filter, parts: [...parts, next] });
                }}
              />
            </PopoverContent>
          </Popover>
        </PopoverContent>
      </Popover>
      <Remove name={names.join(", ")} remove={remove} />
    </span>
  );
}

// ---------------------------------------------------------------- all of them

type Many = {
  data: Data;
  kind: Kind;
  listId?: string | undefined;
  filters: Filter[];
  match?: Match | undefined;
  onChange: (filters: Filter[], match?: Match) => void;
  /** The filter that was just added opens at once. */
  fresh: string | null;
  onFresh: (id: string | null) => void;
};

/** Adds one. */
export function FilterButton({ data, kind, listId, filters, onChange, onFresh }: Many) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const start = () => setOpen(true);
    window.addEventListener("crm-filter", start);
    return () => window.removeEventListener("crm-filter", start);
  }, []);
  const add = (filter: Filter) => {
    setOpen(false);
    onChange([...filters, filter]);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            data-adds-filter
            variant="ghost"
            size="sm"
            aria-label="Filter"
            title="Filter  /"
            className="font-normal"
          />
        }
      >
        <ListFilter data-icon="inline-start" />
        <span className="@max-lg:hidden">Filter</span>
      </PopoverTrigger>
      <PopoverContent align="start" className={cn(LIST, "w-64")}>
        <FieldList
          data={data}
          kind={kind}
          listId={listId}
          placeholder="Filter by"
          onPick={(path) => {
            const field = fieldAt(data, kind, path, listId);
            if (!field) return;
            const filter = newFilter(field, path);
            onFresh(filter.id);
            add(filter);
          }}
          onText={(text) =>
            add({ id: `name-${String(Date.now())}`, field: "name", op: "has", value: text })
          }
        />
      </PopoverContent>
    </Popover>
  );
}

const STOPS = "button[data-part], button[data-joins]";

/** The ones there are, with the word that joins them. */
export function FilterChips({
  data,
  kind,
  listId,
  filters,
  match = "all",
  onChange,
  fresh,
  onFresh,
  nested = false,
}: Many & { nested?: boolean }) {
  const at: At = { data, kind, listId };
  const row = useRef<HTMLDivElement>(null);
  // Once it is open it is like any other, also when the page is drawn again.
  useEffect(() => {
    if (fresh && filters.some((one) => one.id === fresh)) onFresh(null);
  }, [fresh, filters, onFresh]);
  const drop = (id: string, to: "adder" | "neighbour" = "neighbour") => {
    // The focus goes first, to the one before or else to the one that follows.
    const chips = [...(row.current?.querySelectorAll<HTMLElement>("[data-chip]") ?? [])];
    const index = chips.findIndex((one) => one.dataset.chip === id);
    const near = to === "neighbour" ? endOf(chips[index - 1] ?? chips[index + 1]) : null;
    const around = nested ? row.current?.closest("[data-slot=popover-content]") : document;
    (near ?? around?.querySelector<HTMLElement>("[data-adds-filter]"))?.focus();
    onChange(filters.filter((one) => one.id !== id));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const from = event.target as HTMLElement;
    // What is typed in an open list comes by here too.
    if (!row.current?.contains(from) || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const stops = [...row.current.querySelectorAll<HTMLElement>(STOPS)];
      const to = stops[stops.indexOf(from) + (event.key === "ArrowRight" ? 1 : -1)];
      event.preventDefault();
      to?.focus();
    } else if (event.key === "Backspace" || event.key === "Delete") {
      const id = from.closest<HTMLElement>("[data-chip]")?.dataset.chip;
      if (!id || from.dataset.joins !== undefined) return;
      event.preventDefault();
      drop(id);
    }
  };
  const all = match === "all";
  return (
    <div ref={row} role="group" aria-label="Filters" className="contents" onKeyDown={onKeyDown}>
      {filters.map((filter, index) => {
        const chip: ChipProps = {
          at,
          filter,
          fresh: fresh === filter.id,
          change: (next) => onChange(filters.map((one) => (one.id === filter.id ? next : one))),
          remove: () => drop(filter.id),
          leave: (to) =>
            isElsewhere()
              ? onChange(filters.filter((one) => one.id !== filter.id))
              : drop(filter.id, to),
          ...(nested
            ? {}
            : {
                more: {
                  name: all ? "Or something else" : "And something else",
                  add: () => {
                    onFresh(filter.id);
                    onChange(
                      filters.map((one) =>
                        one.id === filter.id
                          ? {
                              id: one.id,
                              field: one.field,
                              op: "is",
                              value: null,
                              // Within a row where all count, only an "or" says something new.
                              match: all ? "any" : "all",
                              parts: [{ ...one, id: `${one.id}-first` }],
                            }
                          : one,
                      ),
                    );
                  },
                },
              }),
        };
        return (
          <span
            key={filter.id}
            data-chip={filter.id}
            className="flex max-w-full min-w-0 items-center gap-1"
          >
            {index > 0 && (
              <button
                type="button"
                data-joins
                tabIndex={index === 1 ? 0 : -1}
                title={all ? "All of these count" : "Any of these is enough"}
                aria-label={
                  all
                    ? "And: all of these count. Change to or"
                    : "Or: any of these is enough. Change to and"
                }
                onClick={() => onChange(filters, all ? "any" : "all")}
                className="h-(--ctl-xs) shrink-0 rounded-md px-1.5 text-text-2 outline-none hover:bg-(--wash-on) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-sm:h-(--ctl-sm) max-sm:min-w-(--ctl-sm)"
              >
                {all ? "and" : "or"}
              </button>
            )}
            {filter.parts ? <GroupChip {...chip} /> : <Chip {...chip} />}
          </span>
        );
      })}
    </div>
  );
}
