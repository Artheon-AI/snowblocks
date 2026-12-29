// PROTOTYPE ONLY. Choosing a value: one of several, a record, a day, or an amount. They are the
// inside of a popover, so a cell, a filter and a form use the same ones.
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useMemo, useState, type ComponentProps, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { PEOPLE } from "../../data";
import { Button } from "../../ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "../../ui/command";
import { Input } from "../../ui/input";
import { addDays, at, dayLabel, fullDate, monthOf, readDate, TODAY } from "./dates";
import { Dot, MemberMark, RecordMark } from "./marks";
import {
  createRecord,
  recordIn,
  recordsOf,
  useCrm,
  type Kind,
  type Money,
  type Option,
} from "./model";
import { euro, isForeign, ours, price, rateNow } from "./schema";
import { CurrencyPick } from "./value-fields";

export type Choice = { id: string; name: string; mark?: ReactNode; note?: string | undefined };

export const optionChoices = (options: Option[] = []): Choice[] =>
  options.map((option) => ({
    id: option.id,
    name: option.name,
    ...(option.tone ? { mark: <Dot tone={option.tone} className="mx-1" /> } : {}),
  }));

/** The members of a workspace. Everybody of the prototype's team can own something. */
export const memberChoices = (): Choice[] =>
  PEOPLE.map((person) => ({
    id: person.id,
    name: person.name,
    mark: <MemberMark id={person.id} />,
  }));

/** A list to pick from, with a search once it is long. */
export function Pick({
  choices,
  value,
  onPick,
  many = false,
  clear,
  typed: start = "",
  search = choices.length > 7 || start !== "",
  placeholder = "Search",
  create,
  empty,
}: {
  choices: Choice[];
  value: string[];
  onPick: (ids: string[]) => void;
  many?: boolean;
  /** The words for taking the value away. */
  clear?: string | undefined;
  search?: boolean;
  /** What somebody typed already, over a cell that opened with it. */
  typed?: string;
  placeholder?: string;
  create?: { label: string; run: (name: string) => string } | undefined;
  /** A line for what has no value, as a filter asks for it. */
  empty?: Omit<ComponentProps<typeof EmptyLine>, "name"> | undefined;
}) {
  const [typed, setTyped] = useState(start);
  // What is chosen stands first when the list opens, and holds still after that.
  const [first] = useState(value);
  const shown = useMemo(() => {
    const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
    const rank = (choice: Choice) => (many && first.includes(choice.id) ? 0 : 1);
    return choices
      .filter((choice) => {
        const text = `${choice.name} ${choice.note ?? ""}`.toLowerCase();
        return words.every((word) => text.includes(word));
      })
      .sort((a, b) => (search && many ? rank(a) - rank(b) : 0))
      .slice(0, 60);
  }, [choices, typed, first, many, search]);
  const toggle = (id: string) =>
    onPick(many ? (value.includes(id) ? value.filter((one) => one !== id) : [...value, id]) : [id]);
  return (
    <Command shouldFilter={false} loop className="p-0" {...(search ? {} : { tabIndex: 0 })}>
      {search ? (
        <CommandInput autoFocus value={typed} onValueChange={setTyped} placeholder={placeholder} />
      ) : (
        // Something has to hold the focus, so that the arrow keys work in a short list too.
        <input
          autoFocus
          readOnly
          aria-label="Choose with the arrow keys"
          className="sr-only"
          data-pick=""
        />
      )}
      <CommandList className={cn(empty && "scroll-pb-12")}>
        <CommandEmpty className={cn("py-4 text-text-2", create && typed.trim() && "hidden")}>
          Nothing found
        </CommandEmpty>
        <CommandGroup>
          {shown.map((choice) => (
            <CommandItem
              key={choice.id}
              value={choice.id}
              data-checked={value.includes(choice.id)}
              onSelect={() => toggle(choice.id)}
              className="min-h-(--ctl-sm) rounded-md py-1"
            >
              {choice.mark}
              <span className="truncate">{choice.name}</span>
              {choice.note && (
                <span className="min-w-0 flex-1 truncate text-text-3">{choice.note}</span>
              )}
            </CommandItem>
          ))}
          {create &&
            typed.trim() &&
            !shown.some((one) => one.name.toLowerCase() === typed.trim().toLowerCase()) && (
              <CommandItem
                value="create"
                onSelect={() => {
                  const id = create.run(typed.trim());
                  onPick(many ? [...value, id] : [id]);
                }}
                className="min-h-(--ctl-sm) rounded-md py-1"
              >
                <Plus />
                <span className="truncate">
                  {create.label} “{typed.trim()}”
                </span>
              </CommandItem>
            )}
          {clear && value.length > 0 && !typed && (
            <CommandItem
              value="clear"
              onSelect={() => onPick([])}
              className="min-h-(--ctl-sm) rounded-md py-1 text-text-2"
            >
              {clear}
            </CommandItem>
          )}
        </CommandGroup>
        {empty && !typed && (
          <CommandGroup className="sticky bottom-0 border-t border-hair bg-popover">
            <EmptyLine {...empty} name="Empty" />
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}

/** The last line of a filter's values. */
export function EmptyLine({
  name,
  on,
  toggle,
  mark,
}: {
  name: string;
  on: boolean;
  toggle: () => void;
  /** Keeps its name in line with those over it. */
  mark?: ReactNode;
}) {
  return (
    <CommandItem
      value="none-at-all"
      data-checked={on}
      onSelect={toggle}
      className="min-h-(--ctl-sm) rounded-md py-1 text-text-2"
    >
      {mark}
      {name}
    </CommandItem>
  );
}

/** Contacts, companies or deals to choose from, and a new one by its name. */
export function PickRecord({
  kind,
  value,
  onPick,
  many = false,
  clear,
  typed,
  makes = true,
  empty,
}: {
  kind: Kind;
  value: string[];
  onPick: (refs: string[]) => void;
  many?: boolean;
  clear?: string;
  typed?: string;
  /** Offers a new record by the typed name. */
  makes?: boolean;
  empty?: Omit<ComponentProps<typeof EmptyLine>, "name">;
}) {
  const data = useCrm();
  const choices = useMemo(
    () =>
      recordsOf(data, kind)
        .map((rec) => ({
          id: rec.ref,
          name: rec.name,
          mark: <RecordMark rec={rec} />,
          note:
            kind === "person"
              ? (recordIn(data, String(rec.values.company ?? ""))?.name ?? "")
              : kind === "company"
                ? String(rec.values.place ?? "").split(",")[0]
                : "",
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [data, kind],
  );
  return (
    <Pick
      choices={choices}
      value={value}
      onPick={onPick}
      many={many}
      search
      clear={clear}
      {...(typed ? { typed } : {})}
      placeholder={`Find a ${kind === "person" ? "contact" : kind}`}
      empty={empty}
      create={
        makes
          ? {
              label: kind === "person" ? "New contact" : `New ${kind}`,
              run: (name) => createRecord({ kind, name }),
            }
          : undefined
      }
    />
  );
}

// ---------------------------------------------------------------- a day

const WEEK = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

export function PickDay({
  value,
  onPick,
  clear = "No date",
  typed: begun = "",
}: {
  value: string | undefined;
  onPick: (day: string | null) => void;
  clear?: string | null;
  typed?: string;
}) {
  const [typed, setTyped] = useState(begun);
  const [month, setMonth] = useState((value ?? TODAY).slice(0, 7));
  const read = readDate(typed);
  const first = `${month}-01`;
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const start = addDays(first, -lead);
  const move = (by: number) => {
    const [year = 2026, number = 1] = month.split("-").map(Number);
    setMonth(new Date(Date.UTC(year, number - 1 + by, 1)).toISOString().slice(0, 7));
  };
  const chosen = read ?? value?.slice(0, 10);
  const quick: [string, string][] = [
    ["Today", TODAY],
    ["Tomorrow", at(1)],
    ["Next week", readDate("next week") ?? at(7)],
  ];
  return (
    <div className="flex flex-col gap-2">
      <Input
        autoFocus
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value);
          const day = readDate(event.target.value);
          if (day) setMonth(day.slice(0, 7));
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          event.stopPropagation();
          if (read) onPick(read);
        }}
        placeholder={value ? dayLabel(value) : "Friday, in 2 weeks, 20 Jan"}
        aria-label="Day"
        aria-invalid={(typed.trim() !== "" && !read) || undefined}
      />
      <div className="flex gap-1">
        {quick.map(([name, day]) => (
          <Button
            key={name}
            variant="secondary"
            size="xs"
            className="flex-1"
            onClick={() => onPick(day)}
          >
            {name}
          </Button>
        ))}
      </div>
      <div className="flex items-center justify-between pl-1.5">
        <span className="font-medium">
          {monthOf(first)} {first.slice(0, 4)}
        </span>
        <span className="flex">
          <Button variant="ghost" size="icon-xs" aria-label="Month before" onClick={() => move(-1)}>
            <ChevronLeft />
          </Button>
          <Button variant="ghost" size="icon-xs" aria-label="Month after" onClick={() => move(1)}>
            <ChevronRight />
          </Button>
        </span>
      </div>
      <div className="grid grid-cols-7 gap-y-0.5 text-center text-xs tabular-nums">
        {WEEK.map((name) => (
          <span key={name} className="pb-0.5 text-faint">
            {name}
          </span>
        ))}
        {Array.from({ length: 42 }, (_, index) => addDays(start, index)).map((day) => (
          <button
            key={day}
            type="button"
            title={fullDate(day)}
            aria-label={fullDate(day)}
            aria-pressed={day === chosen}
            onClick={() => onPick(day)}
            className={cn(
              "h-7 rounded-md outline-none hover:bg-(--wash-on) max-sm:h-11 focus-visible:ring-2 focus-visible:ring-ring",
              day.slice(0, 7) !== month && "text-text-3/70",
              day === TODAY && "font-semibold underline underline-offset-3",
              day === chosen && "bg-primary text-primary-foreground hover:bg-primary",
            )}
          >
            {Number(day.slice(8))}
          </button>
        ))}
      </div>
      {clear && value && (
        <Button
          variant="ghost"
          size="sm"
          className="justify-start text-text-2"
          onClick={() => onPick(null)}
        >
          {clear}
        </Button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- an amount

/** One-off, monthly, or both, with what it comes to. */
export function PickMoney({
  value,
  onChange,
  onDone,
}: {
  value: Money;
  onChange: (value: Money) => void;
  onDone: () => void;
}) {
  const field = (key: "once" | "monthly" | "months", label: string, focus = false) => (
    <label className="flex items-center justify-between gap-3">
      <span className="text-text-2">{label}</span>
      <Input
        autoFocus={focus}
        inputMode="numeric"
        className="h-(--ctl-sm) w-28 text-right tabular-nums"
        value={value[key] === 0 ? "" : value[key].toLocaleString("en-GB")}
        placeholder="0"
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) =>
          onChange({ ...value, [key]: Number(event.target.value.replace(/\D/g, "")) || 0 })
        }
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          event.stopPropagation();
          onDone();
        }}
      />
    </label>
  );
  return (
    <div className="flex flex-col gap-2">
      {field("once", "One-off", value.monthly === 0)}
      {field("monthly", "Monthly", value.monthly > 0)}
      {value.monthly > 0 && field("months", "For months")}
      <div className="flex items-center justify-between gap-3">
        <span className="text-text-2">Currency</span>
        <CurrencyPick value={value} onChange={onChange} size="sm" className="w-28" />
      </div>
      <p className="flex justify-between gap-3 border-t border-hair pt-2 font-medium">
        <span>Value</span>
        <span className="tabular-nums">{price(value)}</span>
      </p>
      {isForeign(value) && (
        <p className="flex justify-between gap-3 text-text-2 tabular-nums">
          <span>At {Number(rateNow(value).toPrecision(4))}</span>
          {euro(ours(value))}
        </p>
      )}
    </div>
  );
}
