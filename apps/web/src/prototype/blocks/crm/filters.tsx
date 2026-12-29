// PROTOTYPE ONLY. The conditions of a view as chips that read as sentences. A chip has three parts,
// the field, the way to ask and the value, and a press on one opens the short list for that part
// alone. The word between two chips says whether all of them count or any, and a chip can hold a
// few conditions of its own.
import { ListFilter, Plus, X } from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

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

function Chip({ at, filter, change, remove, leave, fresh, more }: ChipProps) {
  const field = fieldAt(at.data, at.kind, filter.field, at.listId);
  const [verb, value] = field ? says(at.data, field, filter) : ["", ""];
  const [open, setOpen] = useState<Part | null>(fresh ? (value ? "value" : "way") : null);
  const chip = useRef<HTMLSpanElement>(null);
  /** The list that is open, for one that is still fading out. */
  const current = useRef(open);
  useLayoutEffect(() => {
    current.current = open;
  }, [open]);
  /** A press on another part closes this list before it opens the next one. */
  const [pressed, setPressed] = useState<"down" | "done" | null>(null);
  useEffect(() => {
    if (!pressed) return;
    const free = () => window.setTimeout(() => setPressed(null), 50);
    // The Tab key gets here without a press, so nothing is let go.
    const late = window.setTimeout(() => setPressed(null), pressed === "done" ? 50 : 1000);
    window.addEventListener("pointerup", free, { once: true });
    return () => {
      window.clearTimeout(late);
      window.removeEventListener("pointerup", free);
    };
  }, [pressed]);
  const real = asks(filter);
  const had = useRef(real);
  // Without a value it lives as long as one of its lists is open.
  useLayoutEffect(() => {
    if (real) had.current = true;
    else if (open === null && !pressed) leave(had.current ? "neighbour" : "adder");
  });
  if (!field) return null;
  const toggle =
    (part: Part) =>
    (on: boolean, { event }: { event: Event }) => {
      const inside = [event.target, (event as FocusEvent).relatedTarget].some(
        (one) => one instanceof Node && chip.current?.contains(one),
      );
      if (!on && inside) setPressed(event.type === "click" ? "done" : "down");
      setOpen((now) => (on ? part : now === part ? null : now));
    };
  const ask = ({ op, value: next, orEmpty }: Ask) =>
    change({
      id: filter.id,
      field: filter.field,
      op,
      value: next,
      ...(orEmpty ? { orEmpty } : {}),
    });
  /** To the part that was opened. "Is filled in" has no value to go back to. */
  const back = (part: Part) => () =>
    // Another list has the focus by now, or the chip became something else.
    current.current === null &&
    (chip.current?.querySelector<HTMLElement>(`[data-part=${part}]`) ??
      endOf(chip.current) ??
      false);
  return (
    <span
      ref={chip}
      role="group"
      aria-label={[spoken(field), verb, value, filter.orEmpty && "or empty"]
        .filter(Boolean)
        .join(" ")}
      className={CHIP}
    >
      <Popover open={open === "field"} onOpenChange={toggle("field")}>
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
            chosen={filter.field}
            onPick={(path) => {
              const to = fieldAt(at.data, at.kind, path, at.listId);
              if (!to) return;
              if (path === filter.field) return real ? setOpen(null) : setOpen("value");
              const next = otherField(filter, field, to, path);
              change(next);
              if (to.type === "step") setOpen("way");
              else if (blank(next.value) && !["empty", "filled"].includes(next.op))
                setOpen("value");
              else setOpen(null);
            }}
          />
        </PopoverContent>
      </Popover>
      <DropdownMenu open={open === "way"} onOpenChange={toggle("way")}>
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
          {waysOf(field, filter).map((way) => (
            <Fragment key={way.id}>
              {way.id === "empty" && field.type !== "step" && <DropdownMenuSeparator />}
              <DropdownMenuCheckboxItem
                checked={way.on}
                closeOnClick
                onCheckedChange={() => {
                  if (!way.on) ask(way.to);
                  const valued = way.to.op !== "empty" && way.to.op !== "filled";
                  if (valued && (way.guess || blank(way.to.value))) setOpen("value");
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
        <Popover open={open === "value"} onOpenChange={toggle("value")}>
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
            {filter.orEmpty && <span className="shrink-0 pl-1 text-text-2">or empty</span>}
          </PopoverTrigger>
          <PopoverContent align="start" className={cn(LIST, "w-72")} finalFocus={back("value")}>
            <FilterValue
              key={filter.field}
              field={field}
              filter={filter}
              change={ask}
              done={(next) => {
                if (next) ask(next);
                setOpen(null);
              }}
            />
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
          leave: (to) => {
            const focus = document.activeElement;
            // Whoever went elsewhere stays there.
            if (
              !focus ||
              focus === document.body ||
              focus.closest("[data-chip], [data-slot$=-content]")
            )
              drop(filter.id, to);
            else onChange(filters.filter((one) => one.id !== filter.id));
          },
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
