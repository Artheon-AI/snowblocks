import type { components } from "@snowblocks/api-client";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import type { Departing } from "@/features/team/ownership-parts";
import { continueHere } from "@/lib/focus";

type Workspace = components["schemas"]["Workspace"];

/** What this person does to their own access. It can end before the instance says why. */
export type Departure = {
  act: Departing;
  name: string;
  /** "unknown" once nobody answered twice. It is probably done. */
  state: "asking" | "unknown" | "done";
};

/**
 * Names no workspace this account has lost, except one that this person just left or
 * deleted here. A new membership is listed like any other.
 */
export function AccessEnded({
  departure,
  asking,
  ask,
  workspaces,
  open,
  children,
}: {
  departure: Departure | undefined;
  /** Ask once more about a departure that nobody confirmed. */
  asking: boolean;
  ask: () => void;
  workspaces: Workspace[];
  open: (workspace: Workspace) => void;
  /** What someone without any workspace can do. */
  children: ReactNode;
}) {
  const leaving = departure?.act === "leave";
  const [title, text] = !departure
    ? [
        "Your access to this workspace ended",
        "You are no longer a member, or the workspace was deleted.",
      ]
    : departure.state === "asking"
      ? [`${leaving ? "Leaving" : "Deleting"} ${departure.name}…`, "Waiting for confirmation."]
      : departure.state === "unknown"
        ? [
            `Could not confirm that ${leaving ? `you left ${departure.name}` : `${departure.name} was deleted`}`,
            "Your access to it ended, but the answer to your request got lost. This page asks again now and then.",
          ]
        : leaving
          ? [`You left ${departure.name}`, "To come back, you need a new invitation."]
          : [`${departure.name} was deleted`, "Nobody can open it any more."];
  const next = workspaces.length
    ? " Your account still works. Open one of your workspaces to continue."
    : departure
      ? " Your account still works."
      : " Your account still works. Ask the Owner or an Admin if you need this workspace again.";
  return (
    <section className="flex flex-col gap-3">
      <div role="alert" className="flex flex-col gap-1">
        <h2
          // Another one for each title, so that it takes over from a button that goes away.
          key={title}
          ref={continueHere}
          tabIndex={-1}
          className="type-title text-lg wrap-anywhere outline-none"
        >
          {title}
        </h2>
        <p className="text-pretty text-text-2">
          {text}
          {departure?.state !== "asking" && next}
        </p>
      </div>
      {departure?.state === "unknown" && (
        <Button
          variant="outline"
          className="self-start max-sm:h-11"
          disabled={asking}
          focusableWhenDisabled
          onClick={ask}
        >
          {asking ? "Asking…" : "Ask again"}
        </Button>
      )}
      {workspaces.map((workspace) => (
        <Button
          key={workspace.workspace_id}
          variant="outline"
          className="justify-start max-sm:h-11"
          onClick={() => open(workspace)}
        >
          <span className="truncate">Open {workspace.name}</span>
          <span className="ml-auto font-normal text-text-2 capitalize">{workspace.role}</span>
        </Button>
      ))}
      {!workspaces.length && children}
    </section>
  );
}
