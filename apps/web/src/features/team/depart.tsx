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
          ? "You lose access at once, in every window and on every device. To come back, you need a new invitation."
          : "This is for everyone and can’t be undone."}
      </AlertDialogDescription>
      {leaving ? (
        <Points
          title="What happens"
          points={[
            "Your own rail, with its order and folders, is deleted.",
            "Blocks you added stay for the others.",
            managesTeam(role) &&
              "Open invitations you made stop working until someone replaces them.",
            "Your account and other workspaces stay as they are.",
          ]}
        />
      ) : (
        <>
          <Points
            title="Deleted"
            points={[
              "All blocks, and everyone’s own rail",
              `Everyone’s access${members ? ` (${String(members)} ${members > 1 ? "members" : "member"})` : ""}`,
              "Open invitations",
            ]}
          />
          <Points
            title="Not deleted"
            points={[
              "Accounts and other workspaces",
              "The apps that blocks open, and what is in them",
            ]}
          />
          <label className="mt-1 flex flex-col gap-1.5 font-medium">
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
              className="surface-field h-11 min-w-0 rounded-lg px-2.5 font-normal outline-offset-1 focus-visible:outline-2 sm:h-9"
            />
          </label>
          {problem === "name" && (
            <Problem id="name-problem">This isn’t the name of the workspace.</Problem>
          )}
        </>
      )}
      {problem === "unknown" && (
        <Problem>
          Could not confirm that {leaving ? "you left" : "it was deleted"}. Try again. Trying twice
          does no harm.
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

function Points({ title, points }: { title: string; points: (string | false)[] }) {
  return (
    <div>
      <p className="font-medium">{title}</p>
      <ul className="list-disc pl-4 text-pretty text-text-2 marker:text-text-3">
        {points.map((point) => point && <li key={point}>{point}</li>)}
      </ul>
    </div>
  );
}
