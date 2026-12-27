import { Input } from "@base-ui/react/input";
import { useRef, useState, type SubmitEvent } from "react";

import { AlertDialogDescription, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { managesTeam } from "@/lib/roles";
import {
  Buttons,
  Problem,
  type Departing,
  type OwnershipProps,
  type Shared,
} from "./ownership-parts";

/** Spaces and capitals are no reason to type a name again. */
const plain = (name: string) => name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

export function Depart({
  act,
  workspace: { name, role },
  members,
  depart,
  pending,
  setPending,
}: Shared & { act: Departing; members: number | undefined; depart: OwnershipProps["depart"] }) {
  const field = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<"name" | "refused" | "unknown">();
  const leaving = act === "leave";
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!leaving && plain(typed) !== plain(name)) {
      setProblem("name");
      field.current?.focus();
      return;
    }
    setPending(true);
    setProblem(undefined);
    const answer = await depart(act);
    // The page moves on to where this person can work.
    if (answer === "done") return;
    setPending(false);
    if (answer !== "signed_out") setProblem(answer);
  }
  return (
    <form noValidate className="contents" onSubmit={(event) => void submit(event)}>
      <AlertDialogTitle>
        {leaving ? "Leave" : "Delete"} {name}?
      </AlertDialogTitle>
      <AlertDialogDescription>
        {leaving
          ? "You lose access at once, and need a new invitation to come back. Your rail and your personal blocks are deleted. Blocks you added for everyone stay."
          : `This deletes all its blocks, records and open invitations, and ${members && members > 1 ? `none of its ${String(members)} members` : "nobody"} can open it any more. It can’t be undone. The apps themselves and everyone’s accounts stay.`}
      </AlertDialogDescription>
      {leaving ? (
        managesTeam(role) && (
          <p className="text-pretty text-text-2">
            Open invitations you made stop working until someone replaces them.
          </p>
        )
      ) : (
        <>
          <label className="mt-1 flex flex-col gap-(--space-1-5) font-medium">
            <span className="wrap-anywhere">Type “{name}” to confirm</span>
            <Input
              ref={field}
              value={typed}
              readOnly={pending}
              onValueChange={(next) => {
                setTyped(next);
                if (problem === "name") setProblem(undefined);
              }}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={problem === "name" || undefined}
              aria-describedby={problem === "name" ? "name-problem" : undefined}
              className="surface-field h-11 min-w-0 rounded-lg px-2.5 font-normal outline-offset-1 focus-visible:outline-2 sm:h-(--ctl-lg)"
            />
          </label>
          {problem === "name" && (
            <Problem id="name-problem">This isn’t the name of the workspace.</Problem>
          )}
        </>
      )}
      {problem === "unknown" && (
        <Problem>
          Could not confirm that {leaving ? "you left" : "it was deleted"}. Try again. Twice does no
          harm.
        </Problem>
      )}
      {problem === "refused" && <Problem>Your access changed. Check it and try again.</Problem>}
      <Buttons
        {...{ pending }}
        destructive
        label={leaving ? "Leave" : "Delete workspace"}
        doing={leaving ? "Leaving…" : "Deleting…"}
      />
    </form>
  );
}
