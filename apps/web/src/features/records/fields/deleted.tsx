import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";

import type { People } from "@/components/person";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { At } from "@/sync/records/edits";
import type { GoneField } from "@/sync/records/gone-fields";
import type { Problem } from "@/sync/records/types";
import { useCopied, useSay } from "@/features/records/messages";
import { useSource } from "@/features/records/source";
import { whoIs } from "@/features/records/who";

/** What a field is called that nobody can name any more. */
export const nameless = "a field that is gone";
/** Why a field stays in the trash. */
function whyNotBack(problem: Problem, name: string) {
  switch (problem) {
    case "field_name_taken":
      return `Another field is called ${name} by now. Rename that one first.`;
    case "field_limit":
      return "There are 100 fields already, which is the most. Delete another one first.";
    case "field_unknown":
      return `The field ${name} is gone for good.`;
    case "forbidden":
      return "You can no longer change fields.";
    default:
      return "It did not come back. Check your access and try again.";
  }
}

/** Brings a field back from the trash. Whoever got no answer asks the same once more. */
export function useRestoring(kind: string, { id, name }: { id?: string | null; name: string }) {
  const { records } = useSource();
  const [state, setState] = useState<"restoring" | "unknown">();
  const [why, setWhy] = useState<string>();
  const operation = useRef<string>(undefined);
  return {
    isRestoring: state === "restoring",
    why: state === "unknown" ? "Could not confirm that the field is back. Try again." : why,
    restore: async () => {
      if (state === "restoring" || !id) return;
      setState("restoring");
      setWhy(undefined);
      operation.current ??= crypto.randomUUID();
      const answer = await records.changeField(operation.current, { kind, id, restore: true });
      if (!answer) return setState("unknown");
      operation.current = undefined;
      setState(undefined);
      if ("problem" in answer) setWhy(whyNotBack(answer.problem, name));
    },
  };
}

function whoDeleted({ field: { name }, by, isErased }: GoneField, people: People) {
  if (isErased) return `The field ${name} is gone for good.`;
  return `${by ? whoIs(people, by) : "Somebody"} deleted the field ${name}.`;
}
/** Says who deleted a field, in one sentence. */
export const useWhoDeleted = (gone: GoneField) => whoDeleted(gone, useSource().people);

/**
 * Says it where a menu or an editor went with its field, and nothing that somebody typed. One that
 * only closed, or whose column is hidden, needs no word.
 */
export function useToldDeleted(
  at: Pick<At, "kind" | "column">,
  /** Whether it is open when it goes, and nothing else says it. */
  isOpen: () => boolean,
) {
  const { records, people } = useSource();
  const say = useSay();
  function tell() {
    const gone = records.goneField(at);
    if (!gone) return;
    say(whoDeleted(gone, people));
    if (gone.by || gone.isErased) return;
    // Who it was is known a moment later, and then the same message says that.
    const stop = records.watch("fields", () => {
      const now = records.goneField(at);
      if (now && !now.by) return;
      stop();
      if (now) tell();
    });
  }
  const onEnd = useEffectEvent(() => isOpen() && tell());
  useEffect(() => () => void onEnd(), []);
}

/**
 * In place of an open value whose field somebody deleted. What was typed is not saved, and whoever
 * may change fields can bring this one back or take the text elsewhere.
 */
export function DeletedField({
  gone,
  text = "",
  discard,
  className,
}: {
  gone: GoneField;
  /** What they typed, in words. */
  text?: string | undefined;
  /** They do not need it any more. */
  discard?: (() => void) | undefined;
  className?: string;
}) {
  const { canEdit } = useSource();
  const { kind, field, isErased } = gone;
  const said = useWhoDeleted(gone);
  const copied = useCopied();
  const { isRestoring, why, restore } = useRestoring(kind, {
    id: field.id ?? null,
    name: field.name,
  });
  return (
    <div
      className={cn("flex min-w-0 flex-col gap-2 text-sm font-normal whitespace-normal", className)}
    >
      <p role="status" className="text-pretty wrap-anywhere text-text-2">
        {said}
        {text && " What you typed is not saved."}
      </p>
      {why && !isErased && canEdit && (
        <p role="alert" className="text-pretty wrap-anywhere text-destructive">
          {why}
        </p>
      )}
      {canEdit && (
        <div className="flex flex-wrap justify-end gap-2 empty:hidden">
          {discard && <Act act={discard} isQuiet says="Discard" />}
          {text && <Act act={() => copied(text, `${field.name} copied`)} says="Copy" />}
          {!isErased && (
            <Act
              act={() => void restore()}
              isBusy={isRestoring}
              says={isRestoring ? "Restoring…" : "Restore the field"}
            />
          )}
        </div>
      )}
    </div>
  );
}
function Act({
  says,
  act,
  isQuiet = false,
  isBusy = false,
}: {
  says: ReactNode;
  act: () => void;
  isQuiet?: boolean;
  isBusy?: boolean;
}) {
  return (
    <Button
      // It can stand in a form that it does not send.
      type="button"
      variant={isQuiet ? "ghost" : "outline"}
      size="sm"
      className="max-sm:h-11"
      aria-disabled={isBusy}
      onClick={act}
    >
      {says}
    </Button>
  );
}
