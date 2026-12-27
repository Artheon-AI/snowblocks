// PROTOTYPE ONLY. The conditions of a view as chips: one says what it asks for, and a press opens
// it. Adding one picks a field first, own or of the company.
import { ListFilter, X } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { STRENGTHS } from "./derive";
import { FieldList } from "./field-list";
import { memberName } from "./marks";
import {
  recordIn,
  type Data,
  type Field,
  type Filter,
  type Kind,
  type Op,
  type Value,
} from "./model";
import { memberChoices, optionChoices, Pick, PickDay, PickRecord } from "./pickers";
import { euro, fieldAt } from "./schema";
import { OP_NAME, OPS, optionOf, relativeDay } from "./values";

const says = (data: Data, field: Field, filter: Filter): string => {
  const { op, value } = filter;
  if (op === "empty" || op === "filled") return "";
  if (field.type === "date") return relativeDay(value);
  if (Array.isArray(value)) {
    const names = value.map((id) =>
      field.type === "user"
        ? memberName(id).split(" ")[0]
        : field.type === "record" || field.type === "records"
          ? recordIn(data, id)?.name
          : (optionOf(field, id)?.name ?? id),
    );
    return names.length > 2
      ? `${names.slice(0, 2).join(", ")} +${String(names.length - 2)}`
      : names.join(" or ");
  }
  if (typeof value === "number")
    return field.type === "money" || field.type === "value" ? euro(value) : String(value);
  if (typeof value === "boolean") return value ? "yes" : "no";
  return typeof value === "string" ? value : "";
};

export const newFilter = (field: Field, path: string): Filter => {
  const op = OPS[field.type][0] ?? "is";
  return {
    id: `${path}-${String(Date.now())}`,
    field: path,
    op,
    value: field.type === "check" ? true : op === "is" ? [] : null,
  };
};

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
  if (field.type === "date")
    return (
      <div className="flex flex-col gap-2 p-1.5">
        <div className="flex flex-wrap gap-1">
          {[-90, -60, -30, -14, -7, 0, 7, 30].map((days) => (
            <Button
              key={days}
              size="xs"
              variant={value === days ? "default" : "secondary"}
              onClick={() => change(days)}
            >
              {relativeDay(days)}
            </Button>
          ))}
        </div>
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
              ? event.target.value === ""
                ? null
                : Number(event.target.value.replace(/\D/g, ""))
              : event.target.value,
          )
        }
      />
    </div>
  );
}

function FilterChip({
  data,
  filter,
  field,
  change,
  remove,
  fresh,
}: {
  data: Data;
  filter: Filter;
  field: Field;
  change: (filter: Filter) => void;
  remove: () => void;
  fresh: boolean;
}) {
  const [open, setOpen] = useState(fresh);
  const text = says(data, field, filter);
  const ops = OPS[field.type];
  return (
    <span className="flex h-(--ctl-sm) max-w-full min-w-0 items-stretch overflow-hidden rounded-lg border border-hair-2 bg-card shadow-(--sh-card)">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <button
              type="button"
              className="flex min-w-0 items-center gap-1 px-2 outline-none hover:bg-(--card-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            />
          }
        >
          <span className="truncate text-text-2">{field.name}</span>
          <span className="shrink-0 text-text-2">{OP_NAME[filter.op]}</span>
          {text && <span className="truncate font-medium">{text}</span>}
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64 gap-1 p-1">
          {ops.length > 1 && (
            <div
              role="group"
              aria-label="Condition"
              className="flex flex-wrap gap-0.5 border-b border-hair p-1 pb-1.5"
            >
              {ops.map((op: Op) => (
                <button
                  key={op}
                  type="button"
                  aria-pressed={filter.op === op}
                  onClick={() => change({ ...filter, op })}
                  className={cn(
                    "h-6 rounded-md px-1.5 text-xs text-text-2 outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring",
                    filter.op === op &&
                      "bg-(--wash-press) font-medium text-foreground hover:bg-(--wash-press)",
                  )}
                >
                  {OP_NAME[op]}
                </button>
              ))}
            </div>
          )}
          <FilterValue
            field={field}
            filter={filter}
            change={(value) => change({ ...filter, value })}
          />
        </PopoverContent>
      </Popover>
      <button
        type="button"
        aria-label={`Remove the filter ${field.name}`}
        onClick={remove}
        className="grid w-6 shrink-0 place-items-center border-l border-hair text-icon outline-none hover:bg-(--card-hover) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <X className="size-3" />
      </button>
    </span>
  );
}

export function Filters({
  data,
  kind,
  listId,
  filters,
  onChange,
  fresh,
  onFresh,
}: {
  data: Data;
  kind: Kind;
  listId?: string | undefined;
  filters: Filter[];
  onChange: (filters: Filter[]) => void;
  /** The filter that was just added opens at once. */
  fresh: string | null;
  onFresh: (id: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={<Button variant="ghost" size="sm" aria-label="Filter" className="font-normal" />}
        >
          <ListFilter data-icon="inline-start" />
          {filters.length === 0 && <span className="@max-lg:hidden">Filter</span>}
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64 p-1">
          <FieldList
            data={data}
            kind={kind}
            listId={listId}
            onPick={(path) => {
              const field = fieldAt(data, kind, path, listId);
              setOpen(false);
              if (!field) return;
              const filter = newFilter(field, path);
              onFresh(filter.id);
              onChange([...filters, filter]);
            }}
          />
        </PopoverContent>
      </Popover>
      {filters.map((filter) => {
        const field = fieldAt(data, kind, filter.field, listId);
        return field ? (
          <FilterChip
            key={filter.id}
            data={data}
            field={field}
            filter={filter}
            fresh={fresh === filter.id}
            change={(next) => onChange(filters.map((one) => (one.id === next.id ? next : one)))}
            remove={() => onChange(filters.filter((one) => one.id !== filter.id))}
          />
        ) : null;
      })}
    </>
  );
}
