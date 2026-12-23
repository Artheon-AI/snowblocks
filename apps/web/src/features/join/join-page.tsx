import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { choice, Leave, Page } from "@/components/landing";
import { Button } from "@/components/ui/button";
import { BrowserSignIn } from "@/features/account/browser-sign-in";
import { signOutHere } from "@/features/account/session";
import { describeConnection, hostOf, useDesktop, useInstanceHost } from "@/lib/desktop";
import { hold, useHeldInvitation, type Invitation } from "@/lib/invitation";
import { useWhileShown } from "@/lib/while-shown";
import { Losing } from "@/sync/losing";
import { Join, type Busy, type JoinProps, type Working } from "./join";
import { PasteLink } from "./paste-link";

/**
 * Everything about one invitation, from the link to the workspace. Whatever is known about
 * it, `Choices` below says who is signed in and offers the same ways on.
 */
export function JoinPage(props: JoinProps) {
  const { client, person, changed } = props;
  const invitation = useHeldInvitation();
  const desktop = useDesktop();
  /** One thing at a time, because each of them can change who is signed in. */
  const [busy, setBusy] = useState<Busy>();
  const choices = <Choices {...{ client, person, changed, busy, setBusy }} link={!!invitation} />;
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
        choices={choices}
      >
        <PasteLink />
      </Page>
    );
  if (invitation.instance !== props.instanceId)
    return <Elsewhere key={invitation.id} {...{ invitation, choices }} />;
  if (desktop && !person)
    return (
      <Page
        key="sign-in"
        title="Sign in to see your invitation"
        text="Use your account on this instance. If you don’t have one yet, open the invitation link in your browser and create it there."
        choices={choices}
      >
        <BrowserSignIn
          changed={() => changed("The app didn’t keep your session. Sign in again.")}
          refresh={props.refresh}
        />
      </Page>
    );
  // Another account or another link starts over.
  const key = `${String(invitation.id)} ${person?.actor.account_id ?? ""}`;
  return <Join key={key} {...{ ...props, invitation, choices, busy, setBusy }} />;
}

/** A link that leads somewhere else. The page knows that by itself, and has sent nothing. */
function Elsewhere({ invitation, choices }: { invitation: Invitation; choices: ReactNode }) {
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
          ? `The Snowblocks at ${instanceHost} was set up again since this link was made. Nothing was sent. Ask for a new link.`
          : host
            ? `It is for ${host}, and you are at ${instanceHost}. Nothing was sent. ${known ? "Go there to use it." : desktop ? "Connect there to use it." : "To use it, open the link itself in your browser."}`
            : `It doesn’t belong to the instance at ${instanceHost}. Nothing was sent. Use the whole link, with the address at its start.`
      }
      choices={choices}
    >
      {failure && (
        <p role="alert" className="text-pretty text-destructive">
          {failure}
        </p>
      )}
      {desktop &&
        (host && !replaced ? (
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
        ) : (
          <Button variant="outline" className="max-sm:h-11" onClick={desktop.manage}>
            Connections
          </Button>
        ))}
    </Page>
  );
}

/** Who is signed in, and what someone can do besides what the page is about. */
function Choices({
  client,
  person,
  changed,
  busy,
  setBusy,
  link,
}: Pick<JoinProps, "client" | "person" | "changed"> & Working & { link: boolean }) {
  const cache = useQueryClient();
  const [failed, setFailed] = useState(false);
  async function switchAccount() {
    if (busy || !person) return;
    setBusy("leave");
    setFailed(false);
    try {
      await signOutHere(client, person.actor);
      changed();
    } catch {
      setFailed(true);
      setBusy(undefined);
    }
  }
  return (
    <div className="flex flex-col items-start border-t border-hair pt-3 text-text-2">
      {person && (
        <>
          <p className="wrap-anywhere">
            Signed in as <strong className="text-foreground">{person.username}</strong>
          </p>
          {failed && (
            <p role="alert" className="text-pretty text-destructive">
              Could not confirm sign-out. Try again.
            </p>
          )}
          <Losing cache={cache} />
          <button
            type="button"
            className={choice}
            aria-disabled={!!busy}
            onClick={() => void switchAccount()}
          >
            {busy === "leave" ? "Signing out…" : "Sign out and use another account"}
          </button>
        </>
      )}
      {link && (
        <button
          type="button"
          className={choice}
          aria-disabled={!!busy}
          onClick={() => {
            if (!busy) hold(undefined);
          }}
        >
          Use another link
        </button>
      )}
      <Leave />
    </div>
  );
}
