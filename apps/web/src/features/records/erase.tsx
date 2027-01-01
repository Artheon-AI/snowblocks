import { Input } from "@base-ui/react/input";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

import { field } from "@/components/form-window";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { isOver } from "@/sync/records/act";
import { useActs, useOf } from "@/sync/records/use-records";
import { GoesAlong, useGoing } from "./mentions";
import { useSource } from "./source";

/** Capitals, accents and spaces are no reason to type a name again. */
const plain = (name: string) =>
  name.normalize("NFKD").replace(/\p{M}/gu, "").trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Asks whether to erase a record, because nothing brings it back. Where more goes with it, this
 * says what, and they type its name.
 */
export function EraseQuestion({
  kind,
  id,
  goes,
  stays,
  isOpen,
  close,
  opener,
  erased,
  leave,
}: {
  kind: string;
  id: string;
  /** What goes with it, in a sentence. Without that it is only this one. */
  goes: string | undefined;
  /** What does not go with it. */
  stays: string | undefined;
  isOpen: boolean;
  close: () => void;
  /** Has the keyboard after a "Cancel". */
  opener: RefObject<HTMLElement | null>;
  /** Leads away from a page that will be gone. */
  erased?: (() => void) | undefined;
  /** Closes the window that this stands over, when they go to a text that names them. */
  leave?: (() => void) | undefined;
}) {
  const { records } = useSource();
  const name = useOf(records, id, () => records.called(id)) ?? "";
  const act = useErasing(id);
  /** Something else would go by now than they were shown. */
  const [isOld, setOld] = useState(false);
  /** Whether they still see the question, and the page that it is on. */
  const isAsking = useRef(false);
  const isHere = useRef(false);
  useEffect(() => void (isAsking.current = isOpen), [isOpen]);
  useEffect(() => {
    isHere.current = true;
    return () => void (isHere.current = false);
  }, []);
  // The message says it from here on, and has the "Try again".
  const isLost = act?.state === "unknown";
  useEffect(() => {
    if (isLost && isAsking.current) close();
  }, [isLost, close]);

  function erase(saw: string | undefined, again: () => void) {
    setOld(false);
    records.erase(
      { kind, id },
      {
        ...{ called: name, saw },
        erased() {
          if (!isHere.current) return;
          close();
          erased?.();
        },
        refused(why) {
          const isRead = why === "changed" && isHere.current && isAsking.current;
          if (isRead) {
            setOld(true);
            again();
          } else if (isHere.current) close();
          return isRead;
        },
      },
    );
  }
  const props = { ...{ kind, id, name, stays, close, leave, isOld, erase }, isErasing: !!act };
  return (
    <AlertDialog
      open={isOpen}
      onOpenChange={(open) => {
        if (open) return;
        setOld(false);
        close();
      }}
    >
      <AlertDialogContent finalFocus={opener}>
        {goes ? <WithOthers {...props} goes={goes} /> : <Question {...props} />}
      </AlertDialogContent>
    </AlertDialog>
  );
}

type QuestionProps = {
  kind: string;
  id: string;
  name: string;
  stays: string | undefined;
  close: () => void;
  leave: (() => void) | undefined;
  isErasing: boolean;
  isOld: boolean;
  erase: (saw: string | undefined, again: () => void) => void;
};

/** The same for one that takes others along. Nobody confirms a list that did not load. */
function WithOthers({ goes, ...props }: QuestionProps & { goes: string }) {
  const { kind, id, name, close, leave, isOld } = props;
  const going = useGoing(id);
  const [typed, setTyped] = useState("");
  return (
    <Question
      {...props}
      goes={goes}
      again={going.again}
      saw={going.isLoading ? undefined : going.found?.goes}
      isRight={!!name && plain(typed) === plain(name)}
    >
      {isOld && (
        <p role="alert" className="text-pretty text-destructive">
          Something was added or taken away meanwhile, so nothing was erased. Look again.
        </p>
      )}
      <GoesAlong
        {...{ kind, going }}
        leave={() => {
          close();
          leave?.();
        }}
      />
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
    </Question>
  );
}

function Question({
  name,
  goes,
  stays,
  isErasing,
  erase,
  again = () => {},
  saw,
  isRight = true,
  children,
}: QuestionProps & {
  goes?: string;
  again?: () => void;
  saw?: string | undefined;
  isRight?: boolean;
  children?: ReactNode;
}) {
  const canErase = !isErasing && isRight && (!goes || saw !== undefined);
  return (
    <form
      noValidate
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        if (canErase) erase(saw, again);
      }}
    >
      <AlertDialogTitle>Erase {name} now?</AlertDialogTitle>
      <AlertDialogDescription>
        {goes && `${goes} `}
        {stays && `${stays} `}This cannot be undone.
      </AlertDialogDescription>
      {children}
      <div className="mt-2 flex justify-end gap-2">
        <AlertDialogCancel
          render={<Button variant="outline" className="max-sm:h-11 max-sm:flex-1" />}
        >
          {isErasing ? "Close" : "Cancel"}
        </AlertDialogCancel>
        <Button
          type="submit"
          variant="destructive"
          className="max-sm:h-11 max-sm:flex-1"
          disabled={!canErase}
          focusableWhenDisabled
        >
          {isErasing ? "Erasing…" : "Erase now"}
        </Button>
      </div>
    </form>
  );
}

/** What this person does to a record in the trash and is not done yet. */
function useUnderWay(id: string, does: "erase" | "restore") {
  const { records } = useSource();
  return useActs(records).find(
    (act) => act.does === does && "id" in act.what && act.what.id === id && !isOver(act),
  );
}
export const useErasing = (id: string) => useUnderWay(id, "erase");

/** Brings a record back from the trash. */
export function RestoreButton({
  kind,
  id,
  className,
  name,
}: {
  kind: string;
  id: string;
  className?: string;
  /** For whoever cannot see beside whom it stands. */
  name?: string | undefined;
}) {
  const { records } = useSource();
  const isUnderWay = !!useUnderWay(id, "restore");
  const isErasing = !!useErasing(id);
  return (
    <Button
      variant="outline"
      size="sm"
      className={cn("max-sm:h-11", className)}
      aria-label={name && `Restore ${name}`}
      aria-disabled={isUnderWay || isErasing}
      onClick={() => {
        if (!isUnderWay && !isErasing) records.restore({ kind, id });
      }}
    >
      {isUnderWay ? "Restoring…" : "Restore"}
    </Button>
  );
}
