import { Input } from "@base-ui/react/input";
import { useState, type RefObject } from "react";

import { field } from "@/components/form-window";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import { isOver } from "@/sync/records/acts";
import { useActs, useOf } from "@/sync/records/use-records";
import { useSource } from "./source";

/** Capitals, accents and spaces are no reason to type a name again. */
const plain = (name: string) =>
  name.normalize("NFKD").replace(/\p{M}/gu, "").trim().replace(/\s+/g, " ").toLowerCase();

/** Asks whether to erase a record, and wants its name typed, because nothing brings it back. */
export function EraseQuestion({
  kind,
  id,
  stays,
  isOpen,
  close,
  opener,
  erased,
}: {
  kind: RecordKind;
  id: string;
  /** What does not go with it. */
  stays: string | undefined;
  isOpen: boolean;
  close: () => void;
  /** Has the keyboard after a "Cancel". */
  opener: RefObject<HTMLElement | null>;
  /** Leads away from a page that will be gone. */
  erased?: (() => void) | undefined;
}) {
  return (
    <AlertDialog open={isOpen} onOpenChange={(open) => !open && close()}>
      <AlertDialogContent finalFocus={opener}>
        <Question {...{ kind, id, stays, close, erased }} />
      </AlertDialogContent>
    </AlertDialog>
  );
}

function Question({
  kind,
  id,
  stays,
  close,
  erased,
}: Omit<Parameters<typeof EraseQuestion>[0], "isOpen" | "opener">) {
  const { records } = useSource();
  const name = useOf(records, id, () => records.called(id)) ?? "";
  const [typed, setTyped] = useState("");
  const isRight = !!name && plain(typed) === plain(name);
  return (
    <form
      noValidate
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        if (!isRight) return;
        close();
        records.erase({ kind, id }, name);
        erased?.();
      }}
    >
      <AlertDialogTitle>Erase {name} now?</AlertDialogTitle>
      <AlertDialogDescription>
        {kind === "contact"
          ? "They go from everywhere, with their history."
          : "It goes from everywhere, with its history."}{" "}
        {stays && `${stays} `}This cannot be undone.
      </AlertDialogDescription>
      <label className="mt-1 flex flex-col gap-(--space-1-5) font-medium">
        <span className="wrap-anywhere">Type {name} to confirm</span>
        <Input
          value={typed}
          onValueChange={setTyped}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className={field}
        />
      </label>
      <div className="mt-2 flex justify-end gap-2">
        <AlertDialogCancel
          render={<Button variant="outline" className="max-sm:h-11 max-sm:flex-1" />}
        >
          Cancel
        </AlertDialogCancel>
        <Button
          type="submit"
          variant="destructive"
          className="max-sm:h-11 max-sm:flex-1"
          disabled={!isRight}
          focusableWhenDisabled
        >
          Erase now
        </Button>
      </div>
    </form>
  );
}

/** Brings a record back from the trash. */
export function RestoreButton({
  kind,
  id,
  className,
  name,
}: {
  kind: RecordKind;
  id: string;
  className?: string;
  /** For whoever cannot see beside whom it stands. */
  name?: string | undefined;
}) {
  const { records } = useSource();
  const isUnderWay = useActs(records).some(
    (act) => act.does === "restore" && "id" in act.what && act.what.id === id && !isOver(act),
  );
  return (
    <Button
      variant="outline"
      size="sm"
      className={cn("max-sm:h-11", className)}
      aria-label={name && `Restore ${name}`}
      aria-disabled={isUnderWay}
      onClick={() => {
        if (!isUnderWay) records.restore({ kind, id });
      }}
    >
      {isUnderWay ? "Restoring…" : "Restore"}
    </Button>
  );
}
