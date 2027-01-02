import { useEffect, useEffectEvent, useRef, useState, type ComponentProps } from "react";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { GoneField } from "@/sync/records/gone-fields";
import type { Field, FieldRefused, Problem } from "@/sync/records/types";
import { useFields, useGoneField } from "@/sync/records/use-records";
import { numbered } from "@/features/records/changes";
import { useCount } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import { useWhoDeleted } from "./deleted";

/** What goes with a field: its values, and its place in the views that everybody sees. */
type Goes = Required<Pick<FieldRefused, "records" | "views">>;
/** The same in a sentence, before somebody deletes it. */
export function whatGoes({ records, views }: Goes, kind: string, count: (many: number) => string) {
  const of = views.length
    ? `it disappears from ${numbered(views.length, "view")}: ${views.join(", ")}`
    : "";
  const also = of && `, and ${of}`;
  return records
    ? `Its values on ${count(records)} go with it${also}.`
    : `It is empty on every ${kind}${also}.`;
}

/** Why it is still there. */
function whyNot(problem: Problem) {
  switch (problem) {
    case "field_used":
      return "Somebody changed its values meanwhile, so nothing was deleted. Look again.";
    case "field_changed":
      return "Somebody changed this field meanwhile, so nothing was deleted. Look again.";
    case "field_unknown":
      return "Somebody deleted this field meanwhile.";
    case "forbidden":
      return "You can no longer change fields, so nothing was deleted.";
    default:
      return "Nothing was deleted. Check your access and try again.";
  }
}

/** Asks whether to delete a field of the team. It says first what goes with it. */
export function DeleteField({
  kind,
  field,
  close,
  ...content
}: {
  /** Of which records it is a field. */
  kind: string;
  field: Field;
  close: () => void;
} & Pick<ComponentProps<typeof AlertDialogContent>, "finalFocus">) {
  return (
    <AlertDialog open onOpenChange={(open) => !open && close()}>
      <AlertDialogContent {...content}>
        <Question {...{ kind, field, close }} />
      </AlertDialogContent>
    </AlertDialog>
  );
}

function Question({ kind, field, close }: { kind: string; field: Field; close: () => void }) {
  const { records, canEdit } = useSource();
  const count = useCount(kind);
  const { fields } = useFields(records, kind);
  const gone = useGoneField(records, { kind, column: field.field });
  // Somebody can have renamed it since they opened this.
  const now = fields?.find((one) => one.id === field.id) ?? field;
  const id = field.id!;
  const [goes, setGoes] = useState<Goes | "failed">();
  const [problem, setProblem] = useState<Problem>();
  const [state, setState] = useState<"deleting" | "unknown">();
  /** What was sent, for as long as nobody knows what became of it. */
  const sent = useRef<{ operation: string; count: number; name: string }>(undefined);
  function counted(found: FieldRefused | undefined) {
    if (!found) return setGoes("failed");
    if (found.records === undefined) setProblem(found.problem);
    else setGoes({ records: found.records, views: found.views ?? [] });
  }
  const onCounted = useEffectEvent(counted);
  useEffect(
    () => void records.valuesOfField(kind, id).then((found) => onCounted(found)),
    [records, kind, id],
  );
  const again = () => {
    setGoes(undefined);
    void records.valuesOfField(kind, id).then(counted);
  };

  async function remove() {
    if (state === "deleting" || !goes || goes === "failed") return;
    sent.current ??= { operation: crypto.randomUUID(), count: goes.records, name: now.name };
    const { operation, count, name } = sent.current;
    setState("deleting");
    setProblem(undefined);
    const answer = await records.changeField(operation, {
      ...{ kind, id, remove: { count }, saw: { name } },
    });
    if (!answer) return setState("unknown");
    sent.current = undefined;
    // The message says it from here on, and has the "Undo".
    if ("field" in answer) return close();
    setState(undefined);
    setProblem(answer.problem);
    if (answer.records !== undefined)
      setGoes({ records: answer.records, views: answer.views ?? [] });
    else if (answer.problem === "field_changed") again();
  }
  const isTold = problem === "field_unknown" || (gone && state !== "deleting");
  const isOver = isTold || !canEdit || problem === "forbidden";
  return (
    <>
      <AlertDialogTitle>Delete the field {now.name}?</AlertDialogTitle>
      <AlertDialogDescription render={<div />} className="flex flex-col gap-(--space-2)">
        {isOver ? (
          gone ? (
            <WhoDid {...{ gone }} />
          ) : (
            <p role="alert">{whyNot(isTold ? "field_unknown" : "forbidden")}</p>
          )
        ) : (
          <>
            {goes === "failed" ? (
              <p role="alert">Could not find out what goes with it.</p>
            ) : goes ? (
              <p className="wrap-anywhere">{whatGoes(goes, kind, count)}</p>
            ) : (
              <p role="status">Counting its values…</p>
            )}
            {problem && (
              <p role="alert" className="text-destructive">
                {whyNot(problem)}
              </p>
            )}
            {state === "unknown" && (
              <p role="alert" className="text-destructive">
                Could not confirm that the field is deleted.
              </p>
            )}
          </>
        )}
      </AlertDialogDescription>
      <div className="mt-2 flex justify-end gap-2">
        <AlertDialogCancel
          render={<Button variant="outline" className="max-sm:h-11 max-sm:flex-1" />}
        >
          {isOver || state ? "Close" : "Cancel"}
        </AlertDialogCancel>
        {!isOver && (
          <Button
            variant={goes === "failed" ? "default" : "destructive"}
            className="max-sm:h-11 max-sm:flex-1"
            disabled={!goes || state === "deleting"}
            focusableWhenDisabled
            onClick={() => (goes === "failed" ? again() : void remove())}
          >
            {goes === "failed"
              ? "Retry"
              : state === "deleting"
                ? "Deleting…"
                : state === "unknown"
                  ? "Try again"
                  : "Delete field"}
          </Button>
        )}
      </div>
    </>
  );
}
const WhoDid = ({ gone }: { gone: GoneField }) => <p role="alert">{useWhoDeleted(gone)}</p>;
