import type { Popover as BasePopover } from "@base-ui/react/popover";
import { useId, useRef, useState, type ComponentProps, type SubmitEvent } from "react";

import { Field as NameField } from "@/components/field";
import { Alert } from "@/components/form-window";
import { Button } from "@/components/ui/button";
import { PopoverContent } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { useSource } from "@/features/records/source";
import { FieldIcon } from "@/features/records/table/field-list";
import type { Field, FieldChange, OwnType, Problem } from "@/sync/records/types";
import { useTypedForm } from "@/sync/unsaved";
import { useGoneField } from "@/sync/records/use-records";
import { DeletedField } from "./deleted";
import { firstOptions, NewOptions } from "./new-options";
import { lookOf, ownTypes } from "./type-name";

const taken = "A field has this name already.";
/** An example of a name, for the types that say little by themselves. */
const examples: Partial<Record<OwnType, string>> = { choice: "Tier", rating: "Fit" };
const isChoice = (type: OwnType | null | undefined) => type === "choice" || type === "several";

type Wrong = { name?: string; options?: string; all?: string };
function whyNot(problem: Problem): Wrong {
  switch (problem) {
    case "field_name_taken":
      return { name: taken };
    case "invalid_name":
      return { name: "A name has 1 to 100 characters." };
    case "option_name_taken":
      return { options: "Two options have the same name." };
    case "option_limit":
      return { options: "This is more than the 250 options that a field can have." };
    case "field_limit":
      return { all: "There are 100 fields already, which is the most." };
    case "field_changed":
      return { all: "Somebody changed this field meanwhile. Save again to keep yours." };
    case "field_unknown":
      return { all: "Somebody deleted this field meanwhile." };
    case "forbidden":
      return { all: "You can no longer change fields." };
    default:
      return { all: "This was not accepted. Check your access and try again." };
  }
}

export type FieldFormProps = {
  /** Of which records it is a field. */
  kind: string;
  /** The one to change, as it is now. Without it the form makes a new one. */
  field?: Field | undefined;
  /** What somebody typed already. */
  name?: string;
  /** It is saved, and every place has it. `name` is that of its cell. */
  done: (name: string) => void;
  cancel: () => void;
};

/**
 * A field of the team: what it is called, which kind of value it holds, and its first options. It
 * is the same form wherever somebody makes or changes one.
 */
export function FieldForm({ kind, field, name: typed = "", done, cancel }: FieldFormProps) {
  const { records } = useSource();
  /** What they saw of it when they began, or after they heard that somebody else changed it. */
  const [saw, setSaw] = useState({ name: field?.name ?? "", ask: !!field?.ask });
  const [name, setName] = useState(field ? field.name : typed);
  const [type, setType] = useState<OwnType>(field?.own_type ?? "text");
  const [options, setOptions] = useState(firstOptions);
  const [ask, setAsk] = useState(saw.ask);
  const [wrong, setWrong] = useState<Wrong>({});
  const [state, setState] = useState<"saving" | "unknown">();
  /** What was sent, for as long as nobody knows what became of it. */
  const sent = useRef<{ operation: string; change: FieldChange }>(undefined);
  const box = useRef<HTMLFormElement>(null);
  const askId = useId();
  /** Somebody deleted the field meanwhile, so nothing can be saved. What they wrote stays. */
  const gone = useGoneField(records, { kind, column: field?.field ?? "" });
  const isFixed = state !== undefined || !!gone;
  const hasOptions = !field && isChoice(type);
  const isTyped =
    name.trim() !== saw.name ||
    ask !== saw.ask ||
    (hasOptions && options.some((one) => !!one.name.trim()));
  useTypedForm(isTyped);

  function refuse(why: Wrong) {
    setWrong(why);
    if (why.name) box.current?.querySelector<HTMLElement>("input")?.focus();
  }
  async function send(next?: FieldChange) {
    if (next) sent.current = { operation: crypto.randomUUID(), change: next };
    const { operation, change } = sent.current!;
    setState("saving");
    const answer = await records.changeField(operation, change);
    if (!answer) return setState("unknown");
    sent.current = undefined;
    // The form that closes now stays as it is, or a second press would add another one.
    if ("field" in answer) return done(answer.field);
    setState(undefined);
    if (answer.problem === "field_changed") {
      const now = records.fields(kind)?.find(({ id }) => id === field?.id);
      if (now) setSaw({ name: now.name, ask: !!now.ask });
    }
    refuse(whyNot(answer.problem));
  }
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    // A form around it has nothing to do with this one.
    event.stopPropagation();
    if (state === "saving" || gone) return;
    if (state === "unknown") return void send();
    const called = name.trim();
    if (!called) return refuse({ name: "Give it a name." });
    if (isTaken(called)) return refuse({ name: taken });
    if (!field) {
      const named = options.flatMap(({ name, colour }) =>
        name.trim() ? [{ name: name.trim(), colour }] : [],
      );
      const says = { name: called, type, ask, options: hasOptions ? named : [] };
      return void send({ kind, add: says });
    }
    const edit = {
      ...(called !== saw.name && { name: called }),
      ...(ask !== saw.ask && { ask }),
    };
    if (!Object.keys(edit).length) return cancel();
    void send({
      ...{ kind, id: field.id!, edit },
      saw: { ...("name" in edit && { name: saw.name }), ...("ask" in edit && { ask: saw.ask }) },
    });
  }
  /** Another field has it, whoever made that, however it is written. */
  function isTaken(called: string) {
    const others = (records.fields(kind) ?? []).filter((one) => one.field !== field?.field);
    const cells = records
      .cellsOf(kind)
      .flatMap((cell) =>
        cell === field?.field ? [] : (records.column({ kind, column: cell })?.label ?? []),
      );
    const names = [...others.map((one) => one.name), ...cells];
    return names.some((one) => one.toLowerCase() === called.toLowerCase());
  }
  return (
    <form
      ref={box}
      noValidate
      data-written={state === "saving" ? "sending" : isTyped || isFixed ? "" : undefined}
      className="flex min-w-0 flex-col gap-(--space-3)"
      onSubmit={submit}
    >
      <NameField
        label="Name"
        autoFocus
        autoComplete="off"
        maxLength={100}
        placeholder={field ? "" : (examples[type] ?? "")}
        value={name}
        readOnly={isFixed}
        error={wrong.name}
        onChange={({ target }) => {
          setName(target.value);
          setWrong({});
        }}
      />
      {!field && (
        <fieldset disabled={isFixed}>
          <legend className="mb-(--space-1-5) font-medium">Type</legend>
          <div className="grid grid-cols-2 gap-0.5">
            {ownTypes.map(([one, called]) => (
              <button
                key={one}
                type="button"
                aria-pressed={type === one}
                onClick={() => {
                  setType(one);
                  setWrong({});
                }}
                className="flex h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-left whitespace-nowrap text-text-2 hover:bg-(--wash-hover) aria-pressed:bg-(--wash-press) aria-pressed:font-medium aria-pressed:text-foreground sm:h-(--ctl-sm)"
              >
                <FieldIcon is={lookOf(one)} />
                {called}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {hasOptions && (
        <div className="-mx-1 max-h-64 overflow-y-auto p-1">
          <NewOptions
            {...{ options, error: wrong.options, disabled: isFixed }}
            change={(next) => {
              setOptions(next);
              setWrong({});
            }}
          />
        </div>
      )}
      <div className="flex min-h-(--ctl-sm) items-center justify-between gap-3 font-medium">
        <label htmlFor={askId}>Ask for it in a new {kind}</label>
        <Switch id={askId} checked={ask} onCheckedChange={setAsk} disabled={isFixed} />
      </div>
      {gone ? <DeletedField gone={gone} /> : wrong.all && <Alert>{wrong.all}</Alert>}
      {state === "unknown" && (
        <Alert>Could not confirm that this was saved. Try again. Nothing is added twice.</Alert>
      )}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="max-sm:h-11"
          disabled={state === "saving"}
          onClick={cancel}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          className="max-sm:h-11"
          disabled={state === "saving" || !!gone}
          focusableWhenDisabled
        >
          {state === "saving"
            ? field
              ? "Saving…"
              : "Adding…"
            : state === "unknown"
              ? "Try again"
              : field
                ? "Save"
                : "Add field"}
        </Button>
      </div>
    </form>
  );
}

/** How wide the form is where it opens over the page. */
export const formWidth = "w-72 p-(--space-3)";
/** The form where it opens at a button or a heading. */
export function FieldPopover({
  anchor,
  align = "start",
  finalFocus,
  ...form
}: FieldFormProps &
  Pick<ComponentProps<typeof PopoverContent>, "anchor" | "align" | "finalFocus">) {
  return (
    <PopoverContent
      {...{ anchor, align, finalFocus }}
      aria-label={form.field ? "Edit field" : "New field"}
      className={formWidth}
    >
      <FieldForm {...form} />
    </PopoverContent>
  );
}
/**
 * Whether the popover around the form closes now. A press beside it does not take away what
 * somebody wrote, and nothing does while that is being saved.
 */
export function mayClose({ reason }: BasePopover.Root.ChangeEventDetails) {
  const form = document.querySelector<HTMLElement>("form[data-written]");
  if (!form) return true;
  const isBeside = reason === "outside-press" || reason === "focus-out";
  return form.dataset.written !== "sending" && !isBeside && reason !== "trigger-press";
}
