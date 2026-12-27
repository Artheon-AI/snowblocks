// PROTOTYPE ONLY. The conditions of a view as chips that read as sentences. A press opens one and
// changes it there. The word between two chips says whether all of them count or any, and a chip
// can hold a few conditions of its own.
import { ListFilter, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

import { Button } from "../../ui/button";
import { Checkbox } from "../../ui/checkbox";
import { Input } from "../../ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { TODAY } from "./dates";
import { STRENGTHS } from "./derive";
import { FieldIcon, FieldList } from "./field-list";
import { memberName } from "./marks";
import {
  blank,
  recordIn,
  type Data,
  type Field,
  type Filter,
  type Kind,
  type Match,
  type Op,
  type Value,
} from "./model";
import { memberChoices, optionChoices, Pick, PickDay, PickRecord } from "./pickers";
import { euro, fieldAt } from "./schema";
import { OP_NAME, OPS, optionOf, PERIODS, relativeDay } from "./values";

type At = { data: Data; kind: Kind; listId?: string | undefined };

// ---------------------------------------------------------------- what a condition says

const days = (count: number) => `${String(count)} ${count === 1 ? "day" : "days"}`;
/** "Company › Status" is how a column says it. In a sentence it is the company's status. */
const spoken = (field: Field) => {
  const [via, end] = field.name.split(" › ");
  return end ? `${via ?? ""}’s ${end.charAt(0).toLowerCase()}${end.slice(1)}` : field.name;
};

/** The verb and the value: "is more than" and "30 days ago". */
export function says(data: Data, field: Field, filter: Filter): [verb: string, value: string] {
  const { op, value } = filter;
  if (op === "empty" || op === "filled") return [OP_NAME[op], ""];
  if (blank(value)) return [OP_NAME[op], "…"];
  if (field.type === "date") {
    if (op === "past" || op === "coming") return [OP_NAME[op], days(Number(value))];
    if (op === "during") return ["is", String(value)];
    if (typeof value === "number" && op === "before" && value < 0)
      return ["is more than", `${days(-value)} ago`];
    if (typeof value === "number" && op === "after" && value > 0)
      return ["is more than", `${days(value)} away`];
    return [OP_NAME[op], relativeDay(value)];
  }
  if (Array.isArray(value)) {
    const names = value.map((id) =>
      field.type === "user"
        ? (memberName(id).split(" ")[0] ?? "")
        : field.type === "record" || field.type === "records"
          ? (recordIn(data, id)?.name ?? "")
          : (optionOf(field, id)?.name ?? id),
    );
    const said =
      names.length > 3
        ? `${names.slice(0, 2).join(", ")} or ${String(names.length - 2)} more`
        : names.length > 1
          ? `${names.slice(0, -1).join(", ")} or ${names.at(-1) ?? ""}`
          : (names[0] ?? "");
    return [OP_NAME[op], said];
  }
  if (typeof value === "boolean") return ["is", value ? "yes" : "no"];
  if (typeof value === "number")
    return [
      OP_NAME[op],
      field.type === "money" || field.type === "value"
        ? euro(value)
        : field.type === "days"
          ? days(value)
          : field.type === "rating"
            ? `${String(value)} stars`
            : value.toLocaleString("en-GB"),
    ];
  return [OP_NAME[op], String(value as string)];
}

function Sentence({ at, filter }: { at: At; filter: Filter }) {
  if (filter.parts)
    return (
      <span className="flex min-w-0 items-center gap-1">
        {filter.parts.map((part, index) => (
          <span key={part.id} className="flex min-w-0 items-center gap-1">
            {index > 0 && (
              <span className="shrink-0 text-text-3">{filter.match === "all" ? "and" : "or"}</span>
            )}
            <Sentence at={at} filter={part} />
          </span>
        ))}
      </span>
    );
  const field = fieldAt(at.data, at.kind, filter.field, at.listId);
  if (!field) return null;
  const [verb, value] = says(at.data, field, filter);
  return (
    <span className="flex min-w-0 items-center gap-1">
      <span className="truncate text-text-2">{spoken(field)}</span>
      <span className="shrink-0 text-text-2">{verb}</span>
      {value && <span className="truncate font-medium">{value}</span>}
      {filter.orEmpty && !blank(filter.value) && (
        <span className="shrink-0 text-text-2">or empty</span>
      )}
    </span>
  );
}

// ---------------------------------------------------------------- making and changing one

export const newFilter = (field: Field, path: string): Filter => {
  const op: Op =
    field.type === "date" ? (field.computed ? "before" : "during") : (OPS[field.type][0] ?? "is");
  return {
    id: `${path}-${String(Date.now())}`,
    field: path,
    op,
    value:
      field.type === "check"
        ? true
        : field.type === "date"
          ? op === "before"
            ? -30
            : "this month"
          : op === "is"
            ? []
            : null,
  };
};

type Way = { id: string; name: string; on: boolean; to: Partial<Filter> };
/** The conditions a field can be asked for. A date is asked for in more ways than it has words. */
function waysOf(field: Field, filter: Filter): Way[] {
  const { op, value } = filter;
  if (field.type !== "date")
    return OPS[field.type].map((one) => ({
      id: one,
      name: OP_NAME[one],
      on: op === one,
      to: { op: one },
    }));
  const number = typeof value === "number";
  const count = number && value !== 0 ? Math.abs(value) : 30;
  const day = typeof value === "string" && /^\d{4}-/.test(value) ? value : TODAY;
  return [
    {
      id: "ago",
      name: "more than … ago",
      on: op === "before" && number,
      to: { op: "before", value: -count },
    },
    { id: "past", name: "in the last …", on: op === "past", to: { op: "past", value: count } },
    {
      id: "coming",
      name: "in the next …",
      on: op === "coming",
      to: { op: "coming", value: count },
    },
    {
      id: "during",
      name: "in a period",
      on: op === "during",
      to: { op: "during", value: "this month" },
    },
    {
      id: "before",
      name: "before a day",
      on: op === "before" && !number,
      to: { op: "before", value: day },
    },
    { id: "after", name: "after a day", on: op === "after", to: { op: "after", value: day } },
    { id: "empty", name: "is empty", on: op === "empty", to: { op: "empty" } },
    { id: "filled", name: "is filled in", on: op === "filled", to: { op: "filled" } },
  ];
}

function FilterValue({
  field,
  filter,
  change,
}: {
  field: Field;
  filter: Filter;
  change: (value: Value) => void;
}) {
  const { op, value } = filter;
  if (op === "empty" || op === "filled") return null;
  const list = Array.isArray(value) ? value : [];
  if (field.type === "check")
    return (
      <Pick
        choices={[
          { id: "yes", name: "Yes" },
          { id: "no", name: "No" },
        ]}
        value={[value === true ? "yes" : "no"]}
        onPick={([id]) => change(id === "yes")}
      />
    );
  if (op === "during")
    return (
      <div className="grid grid-cols-3 gap-1 p-1.5">
        {PERIODS.map((period) => (
          <Button
            key={period}
            size="xs"
            variant={value === period ? "default" : "secondary"}
            onClick={() => change(period)}
          >
            {period.charAt(0).toUpperCase() + period.slice(1)}
          </Button>
        ))}
      </div>
    );
  if (field.type === "date" && typeof value === "number")
    return <Days key={op} op={op} value={value} change={change} />;
  if (field.type === "date")
    return (
      <div className="p-1.5">
        <PickDay
          value={typeof value === "string" ? value : undefined}
          clear={null}
          onPick={change}
        />
      </div>
    );
  if (field.type === "record" || field.type === "records")
    return <PickRecord kind={field.to ?? "company"} many value={list} onPick={change} />;
  if (op === "is" || op === "not") {
    const choices =
      field.type === "user"
        ? memberChoices()
        : field.type === "strength"
          ? STRENGTHS.map((name) => ({ id: name, name }))
          : optionChoices(field.options);
    return <Pick many choices={choices} value={list} onPick={change} />;
  }
  const number = op === "over" || op === "under";
  return (
    <div className="p-1.5">
      <Input
        autoFocus
        aria-label={field.name}
        inputMode={number ? "numeric" : "text"}
        value={value === null || value === undefined ? "" : String(value as string | number)}
        placeholder={number ? "0" : "Text"}
        onChange={(event) =>
          change(
            number
              ? event.target.value.replace(/\D/g, "") === ""
                ? null
                : Number(event.target.value.replace(/\D/g, ""))
              : event.target.value,
          )
        }
      />
    </div>
  );
}

/** A number of days, typed or one of the usual ones. */
function Days({ op, value, change }: { op: Op; value: number; change: (value: number) => void }) {
  const sign = op === "before" ? -1 : 1;
  const count = Math.abs(value);
  const [text, setText] = useState(String(count));
  const set = (next: number) => {
    setText(String(next));
    change(next * sign);
  };
  return (
    <div className="flex flex-col gap-2 p-1.5">
      <label className="flex items-center gap-2">
        <Input
          autoFocus
          aria-label="Days"
          inputMode="numeric"
          className="w-20 text-right tabular-nums"
          value={text}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => {
            const next = event.target.value.replace(/\D/g, "").slice(0, 4);
            setText(next);
            if (Number(next) > 0) change(Number(next) * sign);
          }}
        />
        <span className="text-text-2">{op === "before" ? "days ago" : "days"}</span>
      </label>
      <div className="flex gap-1">
        {[7, 14, 30, 60, 90].map((one) => (
          <Button
            key={one}
            size="xs"
            className="flex-1 tabular-nums"
            variant={count === one ? "default" : "secondary"}
            onClick={() => set(one)}
          >
            {one}
          </Button>
        ))}
      </div>
    </div>
  );
}

function Condition({
  field,
  filter,
  change,
}: {
  field: Field;
  filter: Filter;
  change: (filter: Filter) => void;
}) {
  const ways = waysOf(field, filter);
  const says = filter.op === "empty" || filter.op === "filled";
  return (
    <>
      {ways.length > 1 && (
        <div
          role="group"
          aria-label="Condition"
          className="flex flex-wrap gap-0.5 border-b border-hair p-1 pb-1.5"
        >
          {ways.map((way) => (
            <button
              key={way.id}
              type="button"
              aria-pressed={way.on}
              onClick={() => change({ ...filter, ...way.to })}
              className={cn(
                "h-(--ctl-xs) rounded-md px-1.5 text-xs text-text-2 outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring max-sm:h-9 max-sm:px-2.5",
                way.on && "bg-(--wash-press) font-medium text-foreground hover:bg-(--wash-press)",
              )}
            >
              {way.name}
            </button>
          ))}
        </div>
      )}
      <FilterValue field={field} filter={filter} change={(value) => change({ ...filter, value })} />
      {!says && !["check", "strength", "days", "status"].includes(field.type) && (
        <label className="flex h-(--ctl-sm) items-center gap-2 px-2 text-text-2">
          <Checkbox
            checked={filter.orEmpty === true}
            onCheckedChange={(on) => change({ ...filter, orEmpty: on })}
          />
          Or empty
        </label>
      )}
    </>
  );
}

// ---------------------------------------------------------------- a few in one chip

function Group({
  at,
  filter,
  change,
}: {
  at: At;
  filter: Filter;
  change: (filter: Filter) => void;
}) {
  const parts = filter.parts ?? [];
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(parts.length < 2);
  return (
    <>
      <div role="group" aria-label="Which of these" className="flex gap-0.5 p-1 pb-0">
        {(["any", "all"] as const).map((match) => (
          <button
            key={match}
            type="button"
            aria-pressed={(filter.match ?? "any") === match}
            onClick={() => change({ ...filter, match })}
            className="h-(--ctl-xs) rounded-md px-1.5 text-xs text-text-2 outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-(--wash-press) aria-pressed:font-medium aria-pressed:text-foreground"
          >
            {match === "any" ? "Any of these" : "All of these"}
          </button>
        ))}
      </div>
      <ul className="flex flex-col">
        {parts.map((part) => {
          const field = fieldAt(at.data, at.kind, part.field, at.listId);
          if (!field) return null;
          return (
            <li key={part.id} className="border-b border-hair last:border-b-0">
              <div className="flex min-h-(--row-h) items-center gap-1 py-0.5">
                <button
                  type="button"
                  aria-expanded={open === part.id}
                  onClick={() => {
                    setOpen(open === part.id ? null : part.id);
                    setAdding(false);
                  }}
                  className="flex min-h-(--ctl-sm) min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <FieldIcon field={field} />
                  <Sentence at={at} filter={part} />
                </button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove the condition ${field.name}`}
                  onClick={() =>
                    change({ ...filter, parts: parts.filter((one) => one.id !== part.id) })
                  }
                >
                  <X />
                </Button>
              </div>
              {open === part.id && (
                <div className="pb-1">
                  <Condition
                    field={field}
                    filter={part}
                    change={(next) =>
                      change({
                        ...filter,
                        parts: parts.map((one) => (one.id === next.id ? next : one)),
                      })
                    }
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {adding ? (
        <FieldList
          {...at}
          onPick={(path) => {
            const field = fieldAt(at.data, at.kind, path, at.listId);
            if (!field) return;
            const fresh = newFilter(field, path);
            change({ ...filter, parts: [...parts, fresh] });
            setOpen(fresh.id);
            setAdding(false);
          }}
        />
      ) : (
        <Button
          variant="ghost"
          size="sm"
          className="justify-start font-normal text-text-2"
          onClick={() => {
            setAdding(true);
            setOpen(null);
          }}
        >
          <Plus data-icon="inline-start" />
          Another condition
        </Button>
      )}
    </>
  );
}

// ---------------------------------------------------------------- the chips

function FilterChip({
  at,
  filter,
  match,
  change,
  remove,
  fresh,
}: {
  at: At;
  filter: Filter;
  match: Match;
  change: (filter: Filter) => void;
  remove: () => void;
  fresh: boolean;
}) {
  const [open, setOpen] = useState(fresh);
  const field = fieldAt(at.data, at.kind, filter.field, at.listId);
  if (!field) return null;
  const close = () => {
    setOpen(false);
    // One condition needs no group, and none needs no chip.
    if (!filter.parts) return;
    const [one, ...rest] = filter.parts;
    if (!one) remove();
    else if (rest.length === 0) change({ ...one, id: filter.id });
  };
  return (
    <span className="flex h-(--ctl-sm) max-w-full min-w-0 items-stretch overflow-hidden rounded-lg border border-hair-2 bg-card shadow-(--sh-card)">
      <Popover open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
        <PopoverTrigger
          render={
            <button
              type="button"
              className="flex min-w-0 items-center px-2 outline-none hover:bg-(--card-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            />
          }
        >
          <Sentence at={at} filter={filter} />
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className={cn("gap-1 p-1", filter.parts ? "w-80" : "w-72")}
          initialFocus={(type) => type !== "touch"}
        >
          {filter.parts ? (
            <Group at={at} filter={filter} change={change} />
          ) : (
            <>
              <Condition field={field} filter={filter} change={change} />
              <div className="border-t border-hair pt-1">
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start font-normal text-text-2"
                  onClick={() =>
                    change({
                      id: filter.id,
                      field: filter.field,
                      op: "is",
                      value: null,
                      // Within a row where all count, only an "or" says something new.
                      match: match === "all" ? "any" : "all",
                      parts: [{ ...filter, id: `${filter.id}-first` }],
                    })
                  }
                >
                  <Plus data-icon="inline-start" />
                  {match === "all" ? "Or something else" : "And something else"}
                </Button>
              </div>
            </>
          )}
        </PopoverContent>
      </Popover>
      <button
        type="button"
        aria-label={`Remove the filter ${field.name}`}
        onClick={remove}
        className="grid w-6 shrink-0 place-items-center border-l border-hair text-icon outline-none hover:bg-(--card-hover) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset max-sm:w-9"
      >
        <X className="size-3" />
      </button>
    </span>
  );
}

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
      <PopoverContent align="start" className="w-64 p-1">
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

/** The ones there are, with the word that joins them. */
export function FilterChips({ data, kind, listId, filters, match = "all", onChange, fresh }: Many) {
  const at: At = { data, kind, listId };
  return (
    <>
      {filters.map((filter, index) => (
        <span key={filter.id} className="flex max-w-full min-w-0 items-center gap-1">
          {index > 0 && (
            <button
              type="button"
              title={match === "all" ? "All of these count" : "Any of these is enough"}
              aria-label={
                match === "all"
                  ? "And: all of these count. Change to or"
                  : "Or: any of these is enough. Change to and"
              }
              onClick={() => onChange(filters, match === "all" ? "any" : "all")}
              className="h-(--ctl-xs) shrink-0 rounded-md px-1.5 text-text-2 outline-none hover:bg-(--wash-on) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              {match === "all" ? "and" : "or"}
            </button>
          )}
          <FilterChip
            at={at}
            filter={filter}
            match={match}
            fresh={fresh === filter.id}
            change={(next) => onChange(filters.map((one) => (one.id === filter.id ? next : one)))}
            remove={() => onChange(filters.filter((one) => one.id !== filter.id))}
          />
        </span>
      ))}
    </>
  );
}
