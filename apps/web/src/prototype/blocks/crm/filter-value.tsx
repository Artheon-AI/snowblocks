// PROTOTYPE ONLY. The value of a filter: one short list or one field for each kind, and nothing
// else in the popover. What has no value is the last line of it.
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "../../ui/command";
import { Input } from "../../ui/input";
import { STRENGTHS } from "./derive";
import {
  canBeEmpty,
  datesOf,
  DAY_COUNTS,
  lineOf,
  readAsk,
  sameAsk,
  stars,
  type Ask,
  type Line,
} from "./filter-ask";
import { blank, type Field, type Filter, type Value } from "./model";
import { EmptyLine, memberChoices, optionChoices, Pick, PickDay, PickRecord } from "./pickers";
import { readValue } from "./values";

type Asked = {
  field: Field;
  filter: Filter;
  /** Changes it and stays open, for whoever goes on choosing. */
  change: (ask: Ask) => void;
  /** Changes it and is done. */
  done: (ask?: Ask) => void;
};

const ITEM = "min-h-(--ctl-sm) rounded-md py-1";

export function FilterValue(asked: Asked) {
  const { field, filter, change, done } = asked;
  const { op, value } = filter;
  if (field.type === "date") return <Dates {...asked} />;
  if (field.type === "check")
    return (
      <Pick
        choices={[
          { id: "yes", name: "Yes" },
          { id: "no", name: "No" },
        ]}
        value={[value === true ? "yes" : "no"]}
        onPick={([id]) => done({ op, value: id === "yes" })}
      />
    );
  if (field.type === "rating")
    return (
      <Pick
        choices={(op === "under" ? [2, 3, 4, 5] : [1, 2, 3, 4]).map((count) => ({
          id: String(count),
          name: stars(count),
        }))}
        value={[String(value as number)]}
        onPick={([id]) => done({ ...askOf(filter), value: Number(id) })}
      />
    );
  if (["has", "over", "under"].includes(op) || (op === "empty" && isTyped(field)))
    return <Typed {...asked} />;

  // Several can be chosen, and "Empty" is one of them.
  const none = op === "empty" || filter.orEmpty === true;
  const list = Array.isArray(value) ? value : [];
  const pick = (ids: string[], empty = none) =>
    change(
      ids.length === 0 && empty
        ? { op: "empty", value: null }
        : { op: op === "empty" ? "is" : op, value: ids, ...(empty ? { orEmpty: true } : {}) },
    );
  const empty =
    canBeEmpty(field) && op !== "not"
      ? { empty: { on: none, toggle: () => pick(list, !none), mark: noneMark(field) } }
      : {};
  if (field.type === "record" || field.type === "records")
    return (
      <PickRecord
        kind={field.to ?? "company"}
        many
        makes={false}
        value={list}
        onPick={(ids) => pick(ids)}
        {...empty}
      />
    );
  const choices =
    field.type === "user"
      ? memberChoices()
      : field.type === "strength"
        ? STRENGTHS.map((name) => ({ id: name, name }))
        : optionChoices(field.options);
  return <Pick many choices={choices} value={list} onPick={(ids) => pick(ids)} {...empty} />;
}

/** An empty place as wide as the marks over it. */
const noneMark = (field: Field) =>
  field.type === "user" || field.to ? (
    <span aria-hidden className="size-5 shrink-0 rounded-full border border-dashed border-hair-3" />
  ) : field.options?.some((option) => option.tone) ? (
    <span aria-hidden className="mx-1 size-1.5 shrink-0" />
  ) : undefined;

const isTyped = (field: Field) =>
  ["text", "long", "email", "phone", "link", "number", "money", "value"].includes(field.type);
const askOf = ({ op, value, orEmpty }: Filter): Ask => ({
  op,
  value,
  ...(orEmpty ? { orEmpty } : {}),
});

/** "Empty" while nothing is chosen, "Or empty" beside a value. */
function emptyOf({ field, filter, change, done }: Asked) {
  if (!canBeEmpty(field)) return undefined;
  const alone = filter.op === "empty" || blank(filter.value);
  const on = filter.op === "empty" || filter.orEmpty === true;
  return {
    name: alone ? "Empty" : "Or empty",
    on,
    toggle: () => {
      if (alone && !on) done({ op: "empty", value: null });
      else if (alone) change({ op: field.type === "date" ? "during" : first(field), value: null });
      else change({ op: filter.op, value: filter.value, ...(on ? {} : { orEmpty: true }) });
    },
  };
}
const first = (field: Field) =>
  ["number", "money", "value"].includes(field.type) ? ("over" as const) : ("has" as const);

// ---------------------------------------------------------------- a text or a number

function Typed(asked: Asked) {
  const { field, filter, change, done } = asked;
  const { value } = filter;
  const op = filter.op === "empty" ? first(field) : filter.op;
  const number = op !== "has";
  const [text, setText] = useState(
    typeof value === "number" ? value.toLocaleString("en-GB") : ((value as string | null) ?? ""),
  );
  const read = (typed: string): Value =>
    typed.trim() === "" ? null : number ? readValue({ ...field, type: "number" }, typed) : typed;
  const wrong = text.trim() !== "" && read(text) === undefined;
  const empty = emptyOf(asked);
  return (
    <>
      <div className="flex items-center gap-2 p-1">
        <Input
          autoFocus
          aria-label={field.name}
          aria-invalid={wrong || undefined}
          inputMode={number ? "decimal" : "text"}
          className="tabular-nums"
          value={text}
          placeholder={number ? "0" : "Text"}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => {
            setText(event.target.value);
            change({
              op,
              value: read(event.target.value) ?? null,
              ...(filter.orEmpty ? { orEmpty: true } : {}),
            });
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || wrong) return;
            event.preventDefault();
            done();
          }}
        />
        {field.type === "days" && <span className="shrink-0 pr-1 text-text-2">days</span>}
      </div>
      {empty && <EmptyFoot {...empty} />}
    </>
  );
}

/** The same line under a field or a calendar, where the focus gets to it with Tab. */
function EmptyFoot({ name, on, toggle }: { name: string; on: boolean; toggle: () => void }) {
  return (
    <div className="shrink-0 border-t border-hair p-1">
      <button
        type="button"
        aria-pressed={on}
        onClick={toggle}
        className="flex min-h-(--ctl-sm) w-full items-center justify-between rounded-md px-2 text-left text-text-2 outline-none hover:bg-(--wash-on) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        {name}
        {on && <Check className="size-4" />}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- a date

/**
 * The dates people name, in the order of time, and a field that understands the rest. A way that
 * counts days has a list of days, and one that names a day has the calendar.
 */
function Dates(asked: Asked) {
  const { field, filter, done } = asked;
  const { op, value } = filter;
  const counts = op === "coming" || op === "past" || (op !== "during" && typeof value === "number");
  const names = (op === "before" || op === "after") && !counts;
  const [typed, setTyped] = useState("");
  const [page, setPage] = useState<"earlier" | "before" | "after" | null>(names ? op : null);
  const [turned, setTurned] = useState(false);
  const orEmpty = filter.orEmpty ? { orEmpty: true } : {};
  const take = (ask: Ask) => done({ ...orEmpty, ...ask });
  const empty = emptyOf(asked);
  const now = lineOf(filter);
  // The line Enter takes. In a new filter it is the date people mean most often.
  const [at, setAt] = useState(
    now
      ? counts
        ? String(Math.abs(Number(value)))
        : now.id
      : counts
        ? "30"
        : field.behind
          ? "ago"
          : "this month",
  );

  /** To another list in the same popover, or back to the line that led there. */
  const turn = (to: typeof page) => {
    setAt(to === "earlier" ? "last week" : `to-${page ?? ""}`);
    setPage(to);
    setTurned(true);
  };

  if (page === "before" || page === "after")
    return (
      <>
        <Back name={page === "before" ? "Before a day" : "After a day"} go={() => turn(null)} />
        <div className="p-1">
          <PickDay
            value={typeof value === "string" && names ? value : undefined}
            clear={null}
            onPick={(day) => day && take({ op: page, value: day })}
          />
        </div>
        {empty && names && value !== null && <EmptyFoot {...empty} />}
      </>
    );

  const line = (one: Line) => (
    <CommandItem
      key={one.id + one.name}
      value={one.id}
      data-checked={sameAsk(one.ask, filter)}
      onSelect={() => take(one.ask)}
      className={ITEM}
    >
      <span className="truncate tabular-nums">{one.name}</span>
    </CommandItem>
  );
  const onward = (id: "earlier" | "before" | "after", name: string) => (
    <CommandItem key={id} value={`to-${id}`} onSelect={() => turn(id)} className={ITEM}>
      <span className="truncate">{name}</span>
      <CommandShortcut>
        <ChevronRight className="size-3.5 text-icon" />
      </CommandShortcut>
    </CommandItem>
  );
  const earlier = datesOf("back");
  const { now: today, beside, counted } = datesOf(field.behind ? "back" : "ahead");
  // The number of days somebody has takes the place of the usual 30.
  const own = (lines: Line[]) =>
    lines.map((one) => (now && one.id === now.id && one.ask.op !== "during" ? now : one));
  let lists: ReactNode;
  if (typed.trim()) {
    const found = readAsk(field, typed);
    const begins = (name: string) =>
      typed.trim().length > 1 && name.startsWith(typed.trim().toLowerCase());
    const days = [
      begins("before a day") && onward("before", "Before a day"),
      begins("after a day") && onward("after", "After a day"),
    ].filter(Boolean);
    lists = (found.length > 0 || days.length > 0) && (
      <CommandGroup>
        {found.map(line)}
        {days}
      </CommandGroup>
    );
  } else if (counts) {
    const count = typeof value === "number" ? Math.abs(value) : undefined;
    const sign = op === "before" ? -1 : 1;
    const all = [...new Set([...DAY_COUNTS, ...(count ? [count] : [])])].sort((a, b) => a - b);
    lists = (
      <CommandGroup>
        {all.map((one) => (
          <CommandItem
            key={one}
            value={String(one)}
            data-checked={one === count}
            onSelect={() => take({ op, value: one * sign })}
            className={ITEM}
          >
            <span className="tabular-nums">
              {one} {one === 1 ? "day" : "days"}
              {op === "before" ? " ago" : op === "after" ? " away" : ""}
            </span>
          </CommandItem>
        ))}
      </CommandGroup>
    );
  } else if (page === "earlier")
    lists = (
      <CommandGroup>
        <CommandItem value="back" onSelect={() => turn(null)} className={cn(ITEM, "text-text-2")}>
          <ChevronLeft className="size-3.5" />
          Earlier
        </CommandItem>
        {own([...earlier.beside, ...earlier.counted]).map(line)}
      </CommandGroup>
    );
  else
    lists = (
      <>
        {/* The arrow keys go down one column and then the other, and across. */}
        <CommandGroup className="**:[[cmdk-group-items]]:grid **:[[cmdk-group-items]]:grid-cols-2">
          {[today, beside].map((column, index) =>
            column.map((one) => (
              <div key={one.id} style={{ gridColumn: index + 1, gridRow: one.row }}>
                {line(one)}
              </div>
            )),
          )}
        </CommandGroup>
        <CommandGroup className="border-t border-hair">{own(counted).map(line)}</CommandGroup>
        <CommandGroup className="border-t border-hair">
          {onward("before", "Before a day")}
          {onward("after", "After a day")}
          {!field.behind && onward("earlier", "Earlier")}
        </CommandGroup>
      </>
    );
  return (
    <Command
      key={page}
      shouldFilter={false}
      loop
      className="min-h-0 p-0"
      value={at}
      onValueChange={setAt}
    >
      <CommandInput
        autoFocus={turned}
        value={typed}
        onValueChange={setTyped}
        aria-label={`When, ${field.name}`}
        placeholder={
          field.behind ? "30 days ago, after 1 Dec" : "45 days, next quarter, before 20 Jan"
        }
        onKeyDown={(event) => {
          if (typed !== "") return;
          if (event.key === "Backspace" && page) turn(null);
          // From "This month" to "Next month" and back.
          const from = event.key === "ArrowRight" ? today : beside;
          const row = from.find((one) => one.id === at)?.row;
          const to = (from === today ? beside : today).find((one) => one.row === row);
          if (!row || !to || !event.key.startsWith("Arrow") || page || counts) return;
          if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
          event.preventDefault();
          setAt(to.id);
        }}
      />
      <CommandList className="max-h-none min-h-0 flex-1">
        <CommandEmpty className="py-4 text-text-2">Nothing found</CommandEmpty>
        {lists}
        {empty && !typed.trim() && page === null && (
          <CommandGroup className="border-t border-hair">
            <EmptyLine {...empty} />
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}

function Back({ name, go }: { name: string; go: () => void }) {
  return (
    <button
      type="button"
      onClick={go}
      className="flex min-h-(--ctl-sm) shrink-0 items-center gap-2 rounded-md px-2 text-left text-text-2 outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <ChevronLeft className="size-3.5" />
      {name}
    </button>
  );
}
