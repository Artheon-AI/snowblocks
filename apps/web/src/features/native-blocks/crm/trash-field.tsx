import { useRef, useState } from "react";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useRestoring } from "@/features/records/fields/deleted";
import { useSource } from "@/features/records/source";
import { FieldIcon } from "@/features/records/table/field-list";
import { daysLeft, isAlmostErased } from "@/lib/dates";
import type { RecordKind } from "@/lib/place";
import { useClock } from "@/lib/today";
import { cn } from "@/lib/utils";
import type { Field, Problem } from "@/sync/records/types";
import { recordKinds } from "./kinds";

/** A field of the team in the trash, with its values. */
export function FieldInTrash({ kind, field }: { kind: RecordKind; field: Field }) {
  const { canEdit, canErase } = useSource();
  const { name, trashed_at: trashedAt } = field;
  const { isRestoring, why, restore } = useRestoring(kind, { id: field.id ?? null, name });
  const [isAsking, ask] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const left = useClock(() => daysLeft(trashedAt!));
  return (
    <li className="flex min-h-(--item-h) items-center gap-2.5 py-1.5">
      <span className="grid size-7 shrink-0 place-items-center rounded-md border border-hair-2 bg-card text-icon">
        <FieldIcon is={field} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span title={name} className="truncate font-medium">
          {name}
        </span>
        <span className="text-pretty text-text-2">
          Field of {recordKinds[kind].many.toLowerCase()},{" "}
          <span className={cn("tabular-nums", isAlmostErased(trashedAt!) && "text-destructive")}>
            {left.toLowerCase()}
          </span>
        </span>
        {why && (
          <span role="alert" className="text-pretty wrap-anywhere text-destructive">
            {why}
          </span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-1">
        {canErase && (
          <>
            <Button
              ref={button}
              variant="tool"
              size="sm"
              className="max-sm:h-11"
              aria-label={`Erase ${name} now`}
              onClick={() => ask(true)}
            >
              Erase now
            </Button>
            <AlertDialog open={isAsking} onOpenChange={ask}>
              <AlertDialogContent finalFocus={button}>
                <Question {...{ kind, field }} close={() => ask(false)} />
              </AlertDialogContent>
            </AlertDialog>
          </>
        )}
        {canEdit && (
          <Button
            variant="outline"
            size="sm"
            className="max-sm:h-11"
            aria-label={`Restore ${name}`}
            aria-disabled={isRestoring}
            onClick={() => void restore()}
          >
            {isRestoring ? "Restoring…" : "Restore"}
          </Button>
        )}
      </span>
    </li>
  );
}

/** Why it is not erased. */
function whyNot(problem: Problem) {
  switch (problem) {
    case "field_unknown":
      return "This is not in the trash any more.";
    case "forbidden":
      return "Only the Owner and Admins erase fields.";
    default:
      return "Nothing was erased. Check your access and try again.";
  }
}
function Question({ kind, field, close }: { kind: string; field: Field; close: () => void }) {
  const { records } = useSource();
  const [state, setState] = useState<"erasing" | "unknown">();
  const [problem, setProblem] = useState<Problem>();
  const operation = useRef<string>(undefined);
  async function erase() {
    if (state === "erasing") return;
    setState("erasing");
    setProblem(undefined);
    operation.current ??= crypto.randomUUID();
    const change = { kind, id: field.id!, erase: true } as const;
    const answer = await records.changeField(operation.current, change);
    if (!answer) return setState("unknown");
    operation.current = undefined;
    if ("field" in answer) return close();
    setState(undefined);
    setProblem(answer.problem);
  }
  return (
    <>
      <AlertDialogTitle>Erase {field.name} now?</AlertDialogTitle>
      <AlertDialogDescription>Its values go with it. This cannot be undone.</AlertDialogDescription>
      {(problem || state === "unknown") && (
        <p role="alert" className="text-pretty text-destructive">
          {problem ? whyNot(problem) : "Could not confirm that the field is erased."}
        </p>
      )}
      <div className="mt-2 flex justify-end gap-2">
        <AlertDialogCancel
          render={<Button variant="outline" className="max-sm:h-11 max-sm:flex-1" />}
        >
          {state ? "Close" : "Cancel"}
        </AlertDialogCancel>
        <Button
          variant="destructive"
          className="max-sm:h-11 max-sm:flex-1"
          disabled={state === "erasing"}
          focusableWhenDisabled
          onClick={() => void erase()}
        >
          {state === "erasing" ? "Erasing…" : state === "unknown" ? "Try again" : "Erase now"}
        </Button>
      </div>
    </>
  );
}
