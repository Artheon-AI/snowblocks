import { Input } from "@base-ui/react/input";
import { useId, type ReactNode } from "react";

import { field as fieldLook } from "@/components/form-window";
import { Choice } from "@/features/records/picker";
import { NewMark } from "@/features/records/record-mark";
import { cn } from "@/lib/utils";
import { newName } from "@/sync/records/newcomers";
import type { FieldType } from "@/sync/records/types";
import type { Draft } from "./draft";

/** What a field of the window for a new record is about. */
export type Name = Exclude<keyof Draft, "also">;
export type LineProps = {
  name: Name;
  label: string;
  value: string;
  change: (value: string) => void;
  wrong: string | undefined;
  readOnly: boolean;
};
function Labelled({
  id,
  label,
  wrong,
  children,
}: Pick<LineProps, "label" | "wrong"> & { id: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-(--space-1-5)">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      {children}
      {wrong && (
        <p id={`${id}-note`} role="alert" className="text-pretty text-destructive">
          {wrong}
        </p>
      )}
    </div>
  );
}
export function Line({
  label,
  change,
  wrong,
  ...input
}: LineProps & {
  inputMode?: "email" | "tel" | "url";
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <Labelled {...{ id, label, wrong }}>
      <Input
        id={id}
        autoComplete="off"
        autoCapitalize={input.inputMode ? "none" : undefined}
        spellCheck={false}
        aria-invalid={!!wrong}
        aria-describedby={wrong ? `${id}-note` : undefined}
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
  readOnly,
  is,
  nothing,
  empty: placeholder = "None",
  children,
}: LineProps & {
  /** Nothing until the instance said what there is to choose. */
  is: FieldType | undefined;
  nothing?: string;
  /** Stands there until they choose. */
  empty?: string;
  /** What it will be without a choice. */
  children?: ReactNode;
}) {
  const id = useId();
  const isNew = is?.type === "link" && newName(value) !== undefined;
  const look =
    "h-(--ctl) rounded-lg border border-hair-2 bg-card pr-2 pl-2.5 shadow-(--sh-card) hover:bg-(--card-hover) max-sm:h-11";
  return (
    <Labelled {...{ id, label, wrong }}>
      {is ? (
        <Choice
          {...{ id, name, is, label, nothing }}
          now={value}
          choose={change}
          disabled={readOnly}
          aria-invalid={!!wrong}
          className={look}
        >
          {isNew ? (
            <span className="flex min-w-0 items-center gap-1.5">
              <NewMark kind={is.kind} />
              <span className="truncate">{newName(value)}</span>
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
