import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useId, useState, type KeyboardEvent } from "react";

import { ListSearch, listSearch } from "@/components/ui/combobox";
import { PickDay } from "@/features/records/pick-day";
import { useSource } from "@/features/records/source";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import type { Column } from "@/sync/records/types";
import { counts, liesAhead, LONGEST, type Filter, type Operator } from "./condition";
import { daysOf, readDays, usualCounts, usualDays, type Line } from "./typed-days";

/** The line for what has no value: alone, or beside one that is chosen. */
export type Empty = { name: string; isOn: boolean; toggle: () => void };
type Row = {
  id: string;
  name: string;
  choose: () => void;
  isChosen?: boolean;
  /** It leads to another list, or back to the one before. */
  leads?: "on" | "back";
  isQuiet?: boolean;
  /** In two columns, so that "This month" and "Next month" stand beside each other. */
  place?: { row: number; column: 1 | 2 };
};
type Page = "earlier" | "before" | "after";

const idOf = ({ is, value }: Pick<Line, "is" | "value">) => `${is} ${String(value)}`;

/**
 * Asks for days: typed as somebody says them, or one of those that people name most often. A
 * condition that counts days has numbers to choose from, and one that names a day has the month.
 */
export function Days({
  column: { label },
  operators,
  filter,
  empty,
  done,
}: {
  column: Column;
  operators: Operator[];
  filter: Filter;
  empty: Empty | undefined;
  /** This is what they ask. */
  done: (filter: Filter) => void;
}) {
  const now = useToday(useSource().zone);
  const { is, value } = filter;
  const isAhead = liesAhead(operators);
  const isCount = counts(is);
  const { beside, counted } = isAhead ? usualDays.ahead : usualDays.back;
  const earlier = [...usualDays.back.beside, ...usualDays.back.counted];
  const current = idOf(filter);
  const [page, setPage] = useState<Page | undefined>(
    is === "before" || is === "after"
      ? is
      : isAhead && !isCount && earlier.some((line) => idOf(line) === current)
        ? "earlier"
        : undefined,
  );
  const [text, setText] = useState("");
  // Enter takes this one. In a new filter it is what people mean most often.
  const [at, setAt] = useState(
    value
      ? current
      : isCount
        ? `${is} 30`
        : is === "empty"
          ? "empty"
          : isAhead
            ? "during this month"
            : "more_than_ago 30",
  );
  function turn(to: Page | undefined) {
    // Back to the line that led there.
    setAt(to ? "" : `to ${page ?? ""}`);
    setPage(to);
    setText("");
  }
  const take = (line: Pick<Line, "is" | "value" | "orEmpty">) =>
    done({ ...filter, is: line.is, value: line.value, orEmpty: line.orEmpty ?? !!filter.orEmpty });

  if (page === "before" || page === "after")
    return (
      <>
        <button
          type="button"
          onClick={() => turn(undefined)}
          className="flex min-h-(--ctl-sm) shrink-0 items-center gap-2 rounded-md px-2 text-left text-text-2 -outline-offset-2 hover:bg-(--wash-hover) max-sm:min-h-11"
        >
          <ChevronLeft aria-hidden className="size-3.5" />
          {page === "before" ? "Before a day" : "After a day"}
        </button>
        <PickDay
          {...{ label }}
          isPast={!isAhead}
          value={is === page ? String(value) : ""}
          pick={(day) => take({ is: page, value: day })}
        />
        {empty && is === page && !!value && <EmptyFoot {...empty} />}
      </>
    );

  const rowOf = (line: Line): Row => ({
    id: idOf(line),
    name: line.name,
    choose: () => take(line),
    isChosen: idOf(line) === current && is !== "empty",
  });
  const leadTo = (to: Page): Row => ({
    id: `to ${to}`,
    name: { before: "Before a day", after: "After a day", earlier: "Earlier" }[to],
    choose: () => turn(to),
    leads: "on",
  });
  const typed = text.trim().toLowerCase();
  function groupsOf(): Row[][] {
    if (typed) {
      const found = readDays(operators, text, now);
      // "45" in a condition that counts days is another number for the same condition.
      if (isCount) found.sort((a, b) => Number(b.is === is) - Number(a.is === is));
      const sides = [leadTo("before"), leadTo("after")];
      return [
        [
          ...found.map(rowOf),
          ...sides.filter(({ name }) => typed.length > 1 && name.toLowerCase().startsWith(typed)),
        ],
      ];
    }
    const last: Row[][] = empty
      ? [
          [
            {
              ...{ id: "empty", name: empty.name, choose: empty.toggle },
              ...{ isChosen: empty.isOn, isQuiet: true },
            },
          ],
        ]
      : [];
    if (isCount) {
      const all = new Set([...usualCounts, ...(typeof value === "number" ? [value] : [])]);
      const after = { more_than_ago: " ago", more_than_away: " away" }[is as string] ?? "";
      const rows = [...all]
        .toSorted((a, b) => a - b)
        .map((count) => rowOf({ is, value: count, name: `${daysOf(count)}${after}` }));
      return [rows, ...last];
    }
    if (page === "earlier")
      return [
        [
          {
            id: "back",
            name: "Earlier",
            choose: () => turn(undefined),
            leads: "back",
            isQuiet: true,
          },
          ...earlier.map(rowOf),
        ],
      ];
    const place = (column: 1 | 2, first: number) => (line: Line, at: number) => ({
      ...rowOf(line),
      place: { column, row: at + first },
    });
    return [
      [
        ...usualDays.present.map(place(1, 1)),
        // No day is yesterday's week, so those of before begin beside this one.
        ...beside.map(place(2, isAhead ? 1 : 2)),
      ],
      counted.map(rowOf),
      [leadTo("before"), leadTo("after"), ...(isAhead ? [leadTo("earlier")] : [])],
      ...last,
    ];
  }
  return (
    <Rows
      key={page ?? ""}
      label={`When, ${label}`}
      placeholder={isAhead ? "45 days, next quarter, before 20 Jan" : "30 days ago, after 1 Dec"}
      groups={groupsOf()}
      {...{ text, at, setAt }}
      type={(next) => {
        setText(next);
        setAt("");
      }}
      back={page && (() => turn(undefined))}
    />
  );
}

/** A field to type in, and what can be chosen below it. The keyboard stays in the field. */
function Rows({
  label,
  placeholder,
  groups,
  text,
  type,
  at,
  setAt,
  back,
}: {
  label: string;
  placeholder: string;
  groups: Row[][];
  text: string;
  type: (text: string) => void;
  /** The ID of the one that Enter takes. Without it, or with one that is not there, the first. */
  at: string;
  setAt: (id: string) => void;
  /** To the list before. */
  back: (() => void) | undefined;
}) {
  const list = useId();
  const rows = groups.flat();
  const index = Math.max(
    0,
    rows.findIndex(({ id }) => id === at),
  );
  const current = rows[index];
  const optionOf = (id: string) => `${list}-${id.replaceAll(" ", "-")}`;
  function go(to: Row | undefined) {
    if (!to) return;
    setAt(to.id);
    document.getElementById(optionOf(to.id))?.scrollIntoView({ block: "nearest" });
  }
  function keydown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
    const { key } = event;
    const side = { ArrowLeft: 1, ArrowRight: 2 }[key];
    if (key === "Enter") current?.choose();
    else if (key === "ArrowDown") go(rows[(index + 1) % rows.length]);
    else if (key === "ArrowUp") go(rows.at(index - 1));
    else if (key === "Backspace" && !text && back) back();
    else if (side && !text && current?.place)
      go(rows.find(({ place }) => place?.column === side && place.row === current.place!.row));
    else return;
    event.preventDefault();
  }
  return (
    <>
      <ListSearch>
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls={list}
          aria-autocomplete="list"
          aria-activedescendant={current && optionOf(current.id)}
          aria-label={label}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          maxLength={LONGEST}
          value={text}
          onChange={(event) => type(event.target.value)}
          onKeyDown={keydown}
          className={listSearch}
        />
      </ListSearch>
      {/* What a finger or the mouse presses leaves the keyboard in the field. */}
      <div
        role="listbox"
        id={list}
        aria-label={label}
        onMouseDown={(event) => event.preventDefault()}
        className="min-h-0 overflow-y-auto overscroll-contain"
      >
        {groups.map(
          (group, at) =>
            group.length > 0 && (
              <div
                key={group[0]!.id}
                role="presentation"
                className={cn(
                  "p-1",
                  at > 0 && "border-t border-hair",
                  group[0]!.place && "grid grid-cols-2",
                )}
              >
                {group.map((row) => (
                  <div
                    key={row.id}
                    role="option"
                    id={optionOf(row.id)}
                    aria-selected={!!row.isChosen}
                    data-highlighted={row === current ? "" : undefined}
                    onClick={row.choose}
                    onPointerMove={() => row !== current && setAt(row.id)}
                    style={row.place && { gridColumn: row.place.column, gridRow: row.place.row }}
                    className={cn(
                      "flex min-h-(--ctl-sm) cursor-pointer items-center gap-2 rounded-md px-2 py-1 tabular-nums select-none data-highlighted:bg-(--wash-on) max-sm:min-h-11",
                      row.isQuiet && "text-text-2",
                    )}
                  >
                    {row.leads === "back" && <ChevronLeft aria-hidden className="size-3.5" />}
                    <span className="truncate">{row.name}</span>
                    {row.isChosen && <Check aria-hidden className="ml-auto size-4 shrink-0" />}
                    {row.leads === "on" && (
                      <ChevronRight aria-hidden className="ml-auto size-3.5 text-icon" />
                    )}
                  </div>
                ))}
              </div>
            ),
        )}
      </div>
      {!rows.length && (
        <p role="status" className="py-4 text-center text-text-2">
          Nothing found
        </p>
      )}
    </>
  );
}

/** The same line below a field or a month, where Tab leads to it. */
export const EmptyFoot = ({ name, isOn, toggle }: Empty) => (
  <div className="-mx-1 mt-1 border-t border-hair px-2 pt-1">
    <button
      type="button"
      aria-pressed={isOn}
      onClick={toggle}
      className="flex min-h-(--ctl-sm) w-full items-center justify-between rounded-md px-2 text-left text-text-2 -outline-offset-2 hover:bg-(--wash-on) max-sm:min-h-11"
    >
      {name}
      {isOn && <Check aria-hidden className="size-4" />}
    </button>
  </div>
);
