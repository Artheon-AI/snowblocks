import { Input } from "@base-ui/react/input";
import { ChevronDown } from "lucide-react";
import { useId, useState, type ComponentProps, type ReactNode } from "react";

import { field as fieldLook } from "@/components/form-window";
import { PickDay } from "@/features/records/pick-day";
import { Choice } from "@/features/records/picker";
import { NewMark } from "@/features/records/record-mark";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useSource } from "@/features/records/source";
import { MarkOf, Value } from "@/features/records/value";
import { dayLabel } from "@/lib/days";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import { newName } from "@/sync/records/newcomers";
import type { FieldType } from "@/sync/records/types";
import { useOf } from "@/sync/records/use-records";
import type { Draft } from "./making";

const look =
  "h-(--ctl) rounded-lg border border-hair-2 bg-card pr-2 pl-2.5 shadow-(--sh-card) hover:bg-(--card-hover) max-sm:h-11";

/** What a field of the window for a new record is about. */
export type Name = Exclude<keyof Draft, "also" | "own" | "contacts" | "records">;
export type LineProps = {
  /** A `Name`, or the key of a field of the team. */
  name: string;
  label: string;
  value: string;
  change: (value: string) => void;
  wrong: string | undefined;
  /** What stands below it as long as nothing is wrong. */
  hint?: ReactNode;
  readOnly: boolean;
};
export function Labelled({
  id,
  label,
  wrong,
  hint,
  children,
}: Pick<LineProps, "label" | "wrong" | "hint"> & {
  id: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-(--space-1-5)">
      <label htmlFor={id} title={label} className="truncate font-medium">
        {label}
      </label>
      {children}
      {wrong ? (
        <p id={`${id}-note`} role="alert" className="text-pretty text-destructive">
          {wrong}
        </p>
      ) : (
        hint && (
          <div id={`${id}-note`} role="status">
            {hint}
          </div>
        )
      )}
    </div>
  );
}
export function Line({
  label,
  change,
  wrong,
  hint,
  ...input
}: LineProps & {
  inputMode?: "email" | "tel" | "url" | "decimal" | undefined;
  onBlur?: () => void;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <Labelled {...{ id, label, wrong, hint }}>
      <Input
        id={id}
        autoComplete="off"
        autoCapitalize={input.inputMode ? "none" : undefined}
        spellCheck={false}
        aria-invalid={!!wrong}
        aria-describedby={wrong || hint ? `${id}-note` : undefined}
        className={cn(fieldLook, "w-full")}
        onChange={(event) => change(event.target.value)}
        {...input}
      />
    </Labelled>
  );
}
export function Chosen({
  name,
  label,
  value,
  change,
  wrong,
  hint,
  readOnly,
  is,
  nothing,
  search,
  autoFocus,
  empty: placeholder = "None",
  children,
}: LineProps & {
  /** Nothing until the instance said what there is to choose. */
  is: FieldType | undefined;
  nothing?: string | undefined;
  /** What the field for typing in the list says. */
  search?: string;
  autoFocus?: boolean;
  /** Stands there until they choose. */
  empty?: string;
  /** What it will be without a choice. */
  children?: ReactNode;
}) {
  const id = useId();
  const isNew = is?.type === "link" && newName(value) !== undefined;
  const { records } = useSource();
  const called = useOf(records, value, () => records.called(value)) || "No name";
  return (
    <Labelled {...{ id, label, wrong, hint }}>
      {is ? (
        <Choice
          {...{ id, name, is, label, nothing, search, autoFocus }}
          now={value}
          // A new record never had one that the team removed.
          kept=""
          choose={change}
          disabled={readOnly}
          aria-invalid={!!wrong}
          className={cn(look, "aria-invalid:border-destructive")}
        >
          {isNew ? (
            <span className="flex min-w-0 items-center gap-1.5">
              <NewMark kind={is.kind} />
              <span className="truncate">{newName(value)}</span>
              <span className="shrink-0 text-text-3">New</span>
            </span>
          ) : value && is.type === "link" ? (
            <span className="flex min-w-0 items-center gap-1.5">
              <MarkOf kind={is.kind} id={value} />
              <span className="truncate">{called}</span>
            </span>
          ) : value && is.type === "choice" && newName(value) !== undefined ? (
            <span className="flex min-w-0 items-center gap-1.5">
              <Value is={is} text={value} />
              <span className="shrink-0 text-text-3">New</span>
            </span>
          ) : value ? undefined : (
            children || <span className="truncate text-text-3">{placeholder}</span>
          )}
        </Choice>
      ) : (
        <div className={look} />
      )}
    </Labelled>
  );
}

/** One of a few, all of them in sight. */
export function Chips({
  name,
  label,
  choices,
  value,
  change,
  wrong,
  readOnly = false,
}: Pick<LineProps, "label" | "value" | "change"> & {
  name: string;
  choices: { id: string; name: string }[];
  wrong?: string | undefined;
  readOnly?: boolean;
}) {
  const id = useId();
  return (
    <fieldset
      className="flex min-w-0 flex-col"
      aria-describedby={wrong ? `${id}-why` : undefined}
      disabled={readOnly}
    >
      <legend className="mb-(--space-1-5) font-medium">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {choices.map((choice) => (
          <label
            key={choice.id}
            className={cn(
              "flex h-(--ctl-sm) cursor-pointer items-center rounded-lg border border-hair-2 px-2.5 text-text-2 hover:bg-(--wash-hover) hover:text-foreground has-checked:border-foreground has-checked:bg-(--wash-on) has-checked:font-medium has-checked:text-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 max-sm:h-11",
              wrong && "border-destructive",
            )}
          >
            <input
              type="radio"
              {...{ name }}
              className="sr-only"
              checked={value === choice.id}
              onChange={() => change(choice.id)}
            />
            {choice.name}
          </label>
        ))}
      </div>
      {wrong && (
        <p id={`${id}-why`} role="alert" className="pt-(--space-1-5) text-destructive">
          {wrong}
        </p>
      )}
    </fieldset>
  );
}

/** The button of a field whose choices open at it. */
export function Opener({ children, ...button }: ComponentProps<typeof PopoverTrigger>) {
  return (
    <PopoverTrigger
      className={cn(
        look,
        "flex w-full min-w-0 cursor-pointer items-center gap-2 text-left aria-invalid:border-destructive",
      )}
      {...button}
    >
      <span className="flex min-w-0 flex-1 items-center gap-1.5">{children}</span>
      <ChevronDown aria-hidden className="size-3.5 shrink-0 text-icon" />
    </PopoverTrigger>
  );
}
/** A day, which opens as in a cell. */
export function DayField({
  name,
  label,
  value,
  change,
  wrong,
  hint,
  readOnly,
  empty: placeholder,
  nothing,
  ...days
}: LineProps & {
  /** Stands there while there is none. */
  empty?: string;
  /** What taking it away is called, where that can be done. */
  nothing?: string;
} & Pick<ComponentProps<typeof PickDay>, "isPast" | "days">) {
  const id = useId();
  const [isOpen, setOpen] = useState(false);
  const today = useToday(useSource().zone);
  return (
    <Labelled {...{ id, label, wrong, hint }}>
      <Popover open={isOpen} onOpenChange={(open) => setOpen(open && !readOnly)}>
        <Opener {...{ id, name }} aria-invalid={!!wrong}>
          {value ? (
            <span className="truncate">{dayLabel(value, today)}</span>
          ) : (
            <span className="truncate text-text-3">{placeholder}</span>
          )}
        </Opener>
        <PopoverContent aria-label={label} className="w-60">
          <PickDay
            {...{ label, value, ...days }}
            nothing={value ? nothing : undefined}
            pick={(day) => {
              change(day);
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
    </Labelled>
  );
}
