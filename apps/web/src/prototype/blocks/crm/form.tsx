// PROTOTYPE ONLY. One field of a window's form. It takes a value the same way a cell does, only
// nothing is saved until the form is.
import { useId, useState } from "react";

import { cn } from "@/lib/utils";

import { TextField } from "../../shared/form-window";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { SelectChevron } from "./marks";
import { Show } from "./fields";
import { blank, useCrm, type Field, type Kind, type Value } from "./model";
import { memberChoices, optionChoices, Pick, PickDay, PickMoney, PickRecord } from "./pickers";
import { isMoney, NO_MONEY, total } from "./schema";

const TYPED = new Set<Field["type"]>(["text", "long", "email", "phone", "link", "number"]);

export function FormField({
  kind,
  field,
  value,
  onChange,
  label = field.name,
  placeholder = "",
  autoFocus = false,
  error,
}: {
  kind: Kind;
  field: Field;
  value: Value;
  onChange: (value: Value) => void;
  label?: string;
  placeholder?: string;
  autoFocus?: boolean;
  error?: string | false | undefined;
}) {
  if (TYPED.has(field.type))
    return (
      <TextField
        label={label}
        value={String(value ?? "")}
        onChange={(text) =>
          onChange(field.type === "number" ? Number(text.replace(/\D/g, "")) || null : text)
        }
        type={field.type === "email" ? "email" : "text"}
        placeholder={placeholder}
        autoFocus={autoFocus}
        error={error}
      />
    );
  return (
    <Chosen
      kind={kind}
      field={field}
      value={value}
      onChange={onChange}
      label={label}
      placeholder={placeholder}
    />
  );
}

function Chosen({
  kind,
  field,
  value,
  onChange,
  label,
  placeholder,
}: {
  kind: Kind;
  field: Field;
  value: Value;
  onChange: (value: Value) => void;
  label: string;
  placeholder: string;
}) {
  const data = useCrm();
  const id = useId();
  const [open, setOpen] = useState(false);
  const many = field.type === "records" || field.type === "multi";
  const chosen = Array.isArray(value) ? value : typeof value === "string" && value ? [value] : [];
  const pick = (ids: string[]) => {
    onChange(many ? ids : (ids[0] ?? null));
    if (!many) setOpen(false);
  };
  const empty = blank(value) || (field.type === "value" && total(value) === 0);
  const clear =
    field.type === "status" ? undefined : field.type === "user" ? "Nobody" : "Leave empty";
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-(--space-1-5)">
      <span id={id} className="font-medium">
        {label}
      </span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-labelledby={id}
              className="flex h-(--ctl) min-w-0 items-center gap-2 rounded-lg border border-hair-2 bg-card pr-2 pl-2.5 text-left shadow-(--sh-card) outline-none hover:bg-(--card-hover) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid"
            />
          }
        >
          <span className={cn("flex min-w-0 flex-1 items-center", empty && "text-faint")}>
            {empty ? (
              placeholder || "None"
            ) : (
              <Show
                plain
                data={data}
                row={{
                  key: "draft",
                  rec: {
                    ref: "draft",
                    kind,
                    name: "",
                    values: { [field.id]: value },
                    created: "",
                    by: { type: "person", name: "" },
                  },
                }}
                path={field.id}
                field={field}
              />
            )}
          </span>
          <SelectChevron />
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className={cn(
            field.type === "date"
              ? "w-60"
              : field.type === "value"
                ? "w-64"
                : "w-(--anchor-width) min-w-56 p-1",
          )}
        >
          {field.type === "date" ? (
            <PickDay
              value={typeof value === "string" ? value : undefined}
              onPick={(day) => {
                onChange(day);
                setOpen(false);
              }}
            />
          ) : field.type === "value" ? (
            <PickMoney
              value={isMoney(value) ? value : NO_MONEY}
              onChange={onChange}
              onDone={() => setOpen(false)}
            />
          ) : field.type === "record" || field.type === "records" ? (
            <PickRecord
              kind={field.to ?? "company"}
              value={chosen}
              many={many}
              onPick={pick}
              {...(many ? {} : { clear: `No ${field.name.toLowerCase()}` })}
            />
          ) : (
            <Pick
              choices={field.type === "user" ? memberChoices() : optionChoices(field.options)}
              value={chosen}
              many={many}
              clear={clear}
              onPick={pick}
            />
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
