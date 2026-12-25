import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";

import { Page } from "@/components/landing";
import { Button, buttonVariants } from "@/components/ui/button";
import { BrowserSignIn } from "@/features/account/browser-sign-in";
import { SignedInAs } from "@/features/account/signed-in-as";
import { describeConnection, hostOf, useDesktop, useInstanceHost } from "@/lib/desktop";
import { useHeldInvitation, type Invitation } from "@/lib/invitation";
import { cn } from "@/lib/utils";
import { useWhileShown } from "@/lib/while-shown";
import { Join, type Busy, type JoinProps } from "./join";
import { OtherLink } from "./other-link";
import { PasteLink } from "./paste-link";

/** Everything about one invitation, from the link to the workspace. */
export function JoinPage(props: JoinProps) {
  const { client, person, changed } = props;
  const invitation = useHeldInvitation();
  const desktop = useDesktop();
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
        <PasteLink />
        {/* Someone signed in finds it in the workspace menu, if they may. */}
        {!person && (
          <Link to="/create" className={cn(buttonVariants({ variant: "ghost" }), "max-sm:h-11")}>
            Create a workspace
          </Link>
        )}
      </Page>
    );
  if (invitation.instance !== props.instanceId)
    return <Elsewhere key={invitation.id} {...{ invitation, who }} />;
  if (desktop && !person)
    return (
      <Page
        key="sign-in"
        title="Sign in to see your invitation"
        text="No account yet? Open the invitation link in your browser and create one there."
        footer={who}
      >
        <BrowserSignIn
          changed={() => changed("The app didn’t keep you signed in. Try again.")}
          refresh={props.refresh}
        />
      </Page>
    );
  // Another account or another link starts over.
  const key = `${String(invitation.id)} ${person?.actor.account_id ?? ""}`;
  return <Join key={key} {...{ ...props, invitation, who, busy, setBusy }} />;
}

/** A link that leads somewhere else. The page knows that by itself, and has sent nothing. */
function Elsewhere({ invitation, who }: { invitation: Invitation; who: ReactNode }) {
  const { address } = invitation;
  const instanceHost = useInstanceHost();
  const desktop = useDesktop();
  const whileShown = useWhileShown();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  // The app may know that instance already, wherever the link says it is.
  const known = desktop?.connections.find((c) => c.instance === invitation.instance);
  const host = known ? hostOf(known) : address && new URL(address).host;
  // Where the link leads is here, but the Snowblocks that made it is gone.
  const replaced = !known && host === instanceHost;
  async function connect() {
    if (pending || !desktop) return;
    setPending(true);
    setFailure("");
    try {
      whileShown(await desktop.join(invitation));
    } catch (error) {
      setFailure(describeConnection(error, true));
      setPending(false);
    }
  }
  return (
    <Page
      alert
      title="This invitation is for another Snowblocks"
      text={
        replaced
          ? `The Snowblocks at ${instanceHost} was set up again since, so ask for a new link. Nothing was sent.`
          : host
            ? `It is for ${host}, and you are at ${instanceHost}. ${desktop ? "Use it there." : "Open the link itself in your browser to use it."} Nothing was sent.`
            : `It isn’t for ${instanceHost}. Paste the whole link, with the address at its start. Nothing was sent.`
      }
      footer={who}
    >
      {failure && (
        <p role="alert" className="text-pretty text-destructive">
          {failure}
        </p>
      )}
      {desktop && host && !replaced && (
        <Button
          className="max-sm:h-11"
          disabled={pending}
          focusableWhenDisabled
          onClick={() => void connect()}
        >
          <span className="truncate">
            {pending ? "Connecting…" : known ? `Go to ${host}` : `Connect to ${host}`}
          </span>
        </Button>
      )}
      <OtherLink main={!desktop || !host || replaced} busy={pending} />
      {desktop && !(host && !replaced) && (
        <Button variant="outline" className="max-sm:h-11" onClick={desktop.manage}>
          Connections
        </Button>
      )}
    </Page>
  );
}
