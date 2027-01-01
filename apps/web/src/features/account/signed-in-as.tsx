import type { components, SnowblocksApiClient } from "@snowblocks/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { choice } from "@/components/landing";
import { called, type Person } from "@/components/person";
import { useWhileShown } from "@/lib/while-shown";
import { Losing } from "@/sync/losing";
import { signOutHere } from "./session";
import { useSigningOut } from "./signing-out";

/** Who is signed in, and beside that the way to be someone else. For pages without a workspace. */
export function SignedInAs({
  client,
  actor,
  person,
  label = "Log out",
  changed,
  locked = false,
  working,
  children,
}: {
  client: SnowblocksApiClient;
  actor: components["schemas"]["AccountContext"];
  person: Person;
  label?: string;
  /** The session here is over. */
  changed: () => void;
  /** Something else on the page can still change who is signed in. */
  locked?: boolean;
  working?: (busy: boolean) => void;
  /** What else there is about this account. */
  children?: ReactNode;
}) {
  const whileShown = useWhileShown();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  function set(busy: boolean) {
    setPending(busy);
    working?.(busy);
  }
  async function leave() {
    if (pending || locked) return;
    set(true);
    setFailed(false);
    try {
      await signOutHere(client, actor);
      changed();
    } catch {
      whileShown(() => {
        setFailed(true);
        set(false);
      });
    }
  }
  const signingOut = useSigningOut(actor, () => void leave());
  return (
    <footer className="flex flex-col gap-1 px-1 text-text-2">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <p className="wrap-anywhere">
          Signed in as <strong className="text-foreground">{called(person)}</strong>
        </p>
        <div className="flex flex-wrap items-center gap-x-4">
          {children}
          <button
            type="button"
            className={choice}
            aria-disabled={pending || locked}
            onClick={() => {
              if (!pending && !locked) signingOut.ask();
            }}
          >
            {pending ? "Logging out…" : label}
          </button>
        </div>
      </div>
      {failed && (
        <p role="alert" className="text-pretty text-destructive">
          Could not confirm that you’re logged out. Try again.
        </p>
      )}
      <Losing cache={useQueryClient()} />
      {signingOut.question}
    </footer>
  );
}
