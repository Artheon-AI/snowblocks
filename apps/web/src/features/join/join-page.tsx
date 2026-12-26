import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { AnotherInstance } from "@/components/another-instance";
import { Page } from "@/components/landing";
import { PasteLink } from "@/components/paste-link";
import { buttonVariants } from "@/components/ui/button";
import { SignedInAs } from "@/features/account/signed-in-as";
import { invitations } from "@/lib/held-link";
import { cn } from "@/lib/utils";
import { Join, type Busy, type JoinProps } from "./join";
import { OtherLink } from "./other-link";

/** Everything about one invitation, from the link to the workspace. */
export function JoinPage(props: JoinProps) {
  const { client, person, changed } = props;
  const invitation = invitations.useHeld();
  /** One thing at a time, because each of them can change who is signed in. */
  const [busy, setBusy] = useState<Busy>();
  const who = person && (
    <SignedInAs
      {...{ client, person, actor: person.actor }}
      label="Use another account"
      changed={() => changed()}
      locked={busy === "join"}
      working={(leaving) => setBusy(leaving ? "leave" : undefined)}
    />
  );
  if (!invitation || invitation === "broken")
    return (
      <Page
        key="paste"
        title="Join a workspace"
        text={
          invitation
            ? "That invitation link is incomplete. Copy the whole link and paste it here."
            : "Paste the invitation link you were sent."
        }
        alert={!!invitation}
        footer={who}
      >
        <PasteLink page="/join" label="Invitation link" hold={invitations.hold} />
        {/* Someone signed in finds it in the workspace menu, if they may. */}
        {!person && (
          <Link to="/create" className={cn(buttonVariants({ variant: "ghost" }), "max-sm:h-11")}>
            Create a workspace
          </Link>
        )}
      </Page>
    );
  if (invitation.instance !== props.instanceId)
    return (
      <AnotherInstance
        key={invitation.id}
        page="/join"
        link={invitation}
        title="This invitation is for another Snowblocks"
        footer={who}
        other={(state) => <OtherLink {...state} />}
      />
    );
  // Another account or another link starts over.
  const key = `${String(invitation.id)} ${person?.actor.account_id ?? ""}`;
  return <Join key={key} {...{ ...props, invitation, who, busy, setBusy }} />;
}
