// PROTOTYPE ONLY. A field of the team's own: its name, what kind of value it holds, and its
// options. The same form stands in the popover of a table's last column and in the settings.
import { useState } from "react";

import { cn } from "@/lib/utils";

import { Question, TextField } from "../../shared/form-window";
import { Button } from "../../ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { Switch } from "../../ui/switch";
import { told } from "./actions";
import { FieldIcon } from "./field-list";
import {
  addField,
  addListField,
  blank,
  deleteOwnField,
  KIND_NAME,
  newId,
  recordsOf,
  setOwnField,
  useCrm,
  type Data,
  type Field,
  type FieldType,
  type Kind,
  type Option,
} from "./model";
import { OptionsEditor } from "./options-editor";
import { fieldsOf, READY_VIEWS } from "./schema";

/** Where a field belongs: to every record of a kind, or to one list. */
export type FieldPlace = Kind | { list: string };

export const OWN_TYPES: { type: FieldType; name: string }[] = [
  { type: "text", name: "Text" },
  { type: "number", name: "Number" },
  { type: "money", name: "Money" },
  { type: "date", name: "Date" },
  { type: "select", name: "Choice" },
  { type: "multi", name: "Several choices" },
  { type: "check", name: "Yes or no" },
  { type: "link", name: "Link" },
  { type: "user", name: "Person" },
  { type: "rating", name: "Rating" },
];
const TYPE_NAME: Partial<Record<FieldType, string>> = {
  ...Object.fromEntries(OWN_TYPES.map(({ type, name }) => [type, name])),
  long: "Text",
  value: "Money",
  status: "Choice",
  record: "Link to a record",
  records: "Links to records",
  email: "Email address",
  phone: "Phone number",
  strength: "Calculated",
  step: "Next task",
  days: "Calculated",
};
export const typeName = (field: Field): string =>
  field.computed ? "Calculated" : (TYPE_NAME[field.type] ?? "Text");

const WIDTH: Partial<Record<FieldType, number>> = {
  text: 180,
  number: 104,
  money: 116,
  date: 116,
  select: 130,
  multi: 200,
  check: 96,
  link: 180,
  user: 112,
  rating: 112,
};
const hasOptions = (type: FieldType) => type === "select" || type === "multi";

/** How much would go with a field: the records that say something, and the views that show it. */
export function usedIn(data: Data, place: FieldPlace, field: Field) {
  const list = typeof place === "string" ? undefined : data.lists[place.list];
  const values =
    typeof place === "string"
      ? recordsOf(data, place).map((rec) => rec.values[field.id])
      : (list?.entries.map((entry) => entry.values[field.id]) ?? []);
  const page = typeof place === "string" ? KIND_NAME[place].page : `list-${place.list}`;
  const path = typeof place === "string" ? field.id : `list.${field.id}`;
  const views = [
    ...READY_VIEWS.filter((view) => !data.views[view.id]),
    ...Object.values(data.views),
  ].filter((view) => view.page === page && view.columns.some((column) => column.field === path));
  return {
    filled: values.filter((value) => !blank(value) && value !== false).length,
    of: values.length,
    views,
    options: (id: string) =>
      values.filter((value) => value === id || (Array.isArray(value) && value.includes(id))).length,
  };
}

export function FieldForm({
  kind,
  listId,
  field,
  name: named = "",
  onDone,
  onCancel,
}: {
  kind: Kind;
  /** On the page of a list the field can belong to the list alone. */
  listId?: string | undefined;
  /** The one to change. Without it the form makes a new one. */
  field?: Field;
  name?: string;
  /** With the path of a new field, so that a table can show it. */
  onDone: (path: string) => void;
  onCancel: () => void;
}) {
  const data = useCrm();
  const list = listId ? data.lists[listId] : undefined;
  const [name, setName] = useState(field?.name ?? named);
  const [type, setType] = useState<FieldType>(field?.type ?? "text");
  const [options, setOptions] = useState<Option[]>(
    field?.options ?? [
      { id: newId("o"), name: "", tone: "slate" },
      { id: newId("o"), name: "", tone: "blue" },
    ],
  );
  const [here, setHere] = useState(list !== undefined);
  const [ask, setAsk] = useState(field?.ask ?? false);
  const [wrong, setWrong] = useState<string | false>(false);
  const place: FieldPlace = list && here ? { list: list.id } : kind;
  const use = field ? usedIn(data, place, field) : undefined;
  const { one: single, many } = KIND_NAME[kind];
  const save = () => {
    const title = name.trim();
    if (!title) return setWrong("Give it a name.");
    const others = typeof place === "string" ? fieldsOf(data, place) : (list?.fields ?? []);
    if (
      others.some((one) => one.id !== field?.id && one.name.toLowerCase() === title.toLowerCase())
    )
      return setWrong("A field has this name already.");
    const kept = options.flatMap((option) =>
      option.name.trim() ? [{ ...option, name: option.name.trim() }] : [],
    );
    const made = {
      name: title,
      type,
      ask: typeof place === "string" && ask,
      width: field?.width ?? WIDTH[type] ?? 140,
      ...(hasOptions(type) ? { options: kept } : {}),
    };
    if (field) {
      setOwnField(place, { ...field, ...made });
      return onDone(field.id);
    }
    return onDone(
      typeof place === "string" ? addField(place, made) : `list.${addListField(place.list, made)}`,
    );
  };
  return (
    <form
      noValidate
      className="flex flex-col gap-(--space-3)"
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        save();
      }}
    >
      <TextField
        label="Name"
        autoFocus
        value={name}
        error={wrong}
        placeholder={type === "rating" ? "Fit" : type === "select" ? "Tier" : ""}
        onChange={(next) => {
          setName(next);
          setWrong(false);
        }}
      />
      {!field && (
        <fieldset>
          <legend className="mb-(--space-1-5) font-medium">Type</legend>
          <div className="grid grid-cols-2 gap-0.5">
            {OWN_TYPES.map((one) => (
              <button
                key={one.type}
                type="button"
                aria-pressed={type === one.type}
                onClick={() => setType(one.type)}
                className="flex h-(--ctl-sm) items-center gap-2 rounded-md px-2 text-left text-text-2 outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-(--wash-press) aria-pressed:font-medium aria-pressed:text-foreground"
              >
                <FieldIcon field={{ id: one.type, name: one.name, type: one.type }} />
                {one.name}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {hasOptions(type) && (
        <div className="max-h-64 overflow-y-auto p-0.5">
          <OptionsEditor
            legend="Options"
            add="Add an option"
            options={options}
            onChange={setOptions}
            {...(use ? { used: use.options } : {})}
          />
        </div>
      )}
      {list && !field && (
        <fieldset>
          <legend className="mb-(--space-1-5) font-medium">For</legend>
          <div className="flex flex-col gap-0.5">
            {[
              { on: here, name: `Only ${list.name}`, set: true },
              { on: !here, name: `All ${many}, in every list`, set: false },
            ].map((one) => (
              <button
                key={one.name}
                type="button"
                role="radio"
                aria-checked={one.on}
                onClick={() => setHere(one.set)}
                className="flex min-h-(--ctl-sm) items-center gap-2 rounded-md px-2 text-left text-text-2 outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring aria-checked:bg-(--wash-press) aria-checked:font-medium aria-checked:text-foreground"
              >
                <span className="truncate">{one.name}</span>
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {typeof place === "string" && (
        <label className="flex min-h-(--ctl-sm) items-center justify-between gap-3 font-medium">
          Ask for it in a new {single}
          <Switch checked={ask} onCheckedChange={setAsk} />
        </label>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm">
          {field ? "Save" : "Add field"}
        </Button>
      </div>
    </form>
  );
}

const counted = (number: number, one: string, many: string) =>
  `${String(number)} ${number === 1 ? one : many}`;

/** Asks before a field goes, and says what goes with it. */
export function DeleteField({
  place,
  field,
  close,
}: {
  place: FieldPlace;
  field: Field;
  close: () => void;
}) {
  const data = useCrm();
  const { filled, views } = usedIn(data, place, field);
  const kind = typeof place === "string" ? place : (data.lists[place.list]?.of ?? "company");
  const { one, many } = KIND_NAME[kind];
  return (
    <Question
      over
      destructive
      title={`Delete the field ${field.name}?`}
      text={
        filled === 0
          ? `It is empty on every ${one}.`
          : `Its values on ${counted(filled, one, many)} go with it${
              views.length > 0
                ? `, and it disappears from ${counted(views.length, "view", "views")}: ${views.map((view) => view.name).join(", ")}`
                : ""
            }.`
      }
      action="Delete field"
      close={close}
      onConfirm={() => {
        close();
        told(`The field ${field.name} is deleted`, deleteOwnField(place, field));
      }}
    />
  );
}

/** A quiet way to a new field for a kind of record, for the end of a list of facts. */
export function AddField({
  kind,
  onAdded,
  className,
}: {
  kind: Kind;
  onAdded?: (path: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            data-changes
            type="button"
            className={cn(
              "self-start rounded-sm py-1 text-text-3 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
              className,
            )}
          />
        }
      >
        New field
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-(--space-3)">
        <FieldForm
          kind={kind}
          onCancel={() => setOpen(false)}
          onDone={(path) => {
            setOpen(false);
            onAdded?.(path);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
