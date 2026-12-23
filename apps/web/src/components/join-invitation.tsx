import { Input } from "@base-ui/react/input";
import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useRef, useState, type ReactNode, type SubmitEvent } from "react";

import { changeSession, privateRequest, SignIn, signOutHere } from "@/components/account";
import { AccountFields, accountFields } from "@/components/claim-form";
import { heldUp } from "@/components/field";
import { Losing } from "@/components/losing";
import { StatusPanel } from "@/components/status-panel";
import { Button } from "@/components/ui/button";
import { BrowserSignIn } from "@/components/desktop/sign-in";
import { describeConnection, hostOf, useDesktop, useInstanceHost } from "@/lib/desktop";
import { continueHere } from "@/lib/focus";
import { drawSecret, hold, readLink, useHeldInvitation, type Invitation } from "@/lib/invitation";
import { roleNames, withArticle } from "@/lib/roles";
import { acceptsSecureCookies, cookieHelp } from "@/lib/session-cookie";
import { useWhileShown } from "@/lib/while-shown";

type Problem = components["schemas"]["Failure"]["error"];
type Workspace = components["schemas"]["Workspace"];
type Preview = components["schemas"]["InvitationPreview"];

/** Why a link does not work, and what to do about it. No reason names a workspace. */
const refusals: Partial<Record<Problem, { title: string; text: string; signedIn?: string }>> = {
  invitation_unknown: {
    title: "This invitation link isn’t valid",
    text: "Part of it may be missing. Copy the whole link and select Use another link, or ask whoever sent it for a new one.",
  },
  invitation_used: {
    title: "This invitation was already used",
    text: "Each link works once. If you used it yourself, sign in with that account. Otherwise ask for a new link.",
    signedIn:
      "Each link works once. If you used it with another account, sign out and use that one. Otherwise ask for a new link.",
  },
  invitation_revoked: {
    title: "This invitation was withdrawn",
    text: "Ask whoever sent it for a new link if you still need access.",
  },
  invitation_replaced: {
    title: "This invitation was replaced by a newer one",
    text: "Use the latest link you were sent, or ask for it again.",
  },
  invitation_expired: {
    title: "This invitation has expired",
    text: "Ask whoever sent it for a new link.",
  },
  rate_limited: {
    title: "Too many attempts",
    text: "Wait a minute, then select Retry.",
  },
};
const noMoreToday =
  "This link was tried too often today. Ask whoever invited you for a new link, which works at once, or try again tomorrow.";
/** What the instance said about the link. A refusal is an answer too. */
type Known = Preview | { status: "refused"; error: Problem };

type JoinProps = {
  client: SnowblocksApiClient;
  instanceId: string;
  /** Whoever is signed in here. */
  person?: { actor: components["schemas"]["AccountContext"]; username: string } | undefined;
  /** The account on this device changed. With a message if a session was issued. */
  changed: (message?: string) => void;
  /** The session here is not what it was. */
  refresh: () => void;
};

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

export function Page({
  title,
  text,
  alert = false,
  children,
  choices,
}: {
  title: ReactNode;
  text?: ReactNode;
  alert?: boolean;
  children?: ReactNode;
  choices: ReactNode;
}) {
  return (
    <StatusPanel
      header={
        <header role={alert ? "alert" : undefined} className="flex flex-col gap-1">
          <h1
            id="status-title"
            ref={continueHere}
            tabIndex={-1}
            className="type-title text-xl text-balance wrap-anywhere outline-none"
          >
            {title}
          </h1>
          {text && <p className="text-pretty wrap-anywhere text-text-2">{text}</p>}
        </header>
      }
    >
      {children}
      {choices}
    </StatusPanel>
  );
}

type Busy = "join" | "leave" | undefined;
type Working = { busy: Busy; setBusy: (busy: Busy) => void };
export const choice = "inline-flex min-h-11 items-center text-left underline sm:min-h-8";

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

/** Give up this link and go where this instance would have started. */
export function Leave() {
  return (
    <Link to="/" className={`${choice} self-start`}>
      Back to Snowblocks
    </Link>
  );
}

/** Open a link that someone has in a message, also where links do not open this app. */
function PasteLink() {
  const [invalid, setInvalid] = useState(false);
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const field = event.currentTarget.elements.namedItem("link");
    if (!(field instanceof HTMLInputElement)) return;
    const invitation = readLink(field.value);
    if (invitation) hold(invitation);
    else {
      setInvalid(true);
      field.select();
    }
  }
  return (
    <form noValidate onSubmit={submit} className="surface-card flex flex-col gap-4 rounded-xl p-4">
      <label className="flex flex-col gap-1.5 font-medium">
        Invitation link
        <Input
          name="link"
          ref={focusField}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          inputMode="url"
          placeholder="https://…/join#…"
          aria-invalid={invalid}
          aria-describedby={invalid ? "link-help" : undefined}
          onChange={() => setInvalid(false)}
          className="surface-field h-11 min-w-0 rounded-lg px-2.5 font-normal outline-offset-1 focus-visible:outline-2 aria-invalid:border-destructive sm:h-9"
        />
      </label>
      {invalid && (
        <p id="link-help" role="alert" className="-mt-2 text-destructive">
          This isn’t a whole invitation link. It ends with /join# and a long code.
        </p>
      )}
      <Button type="submit" className="max-sm:h-11">
        Continue
      </Button>
    </form>
  );
}
export function focusField(field: HTMLInputElement | null) {
  field?.focus();
}

function Join({
  client,
  instanceId,
  person,
  changed,
  refresh,
  invitation,
  choices,
  busy,
  setBusy,
}: JoinProps & Working & { invitation: Invitation; choices: ReactNode }) {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const whileShown = useWhileShown();
  const instanceHost = useInstanceHost();
  const [failure, setFailure] = useState<string>();
  /** The instance may have done what was asked, and nobody heard. */
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  /** Drawn once for what is in the form, so that sending the same again is known as that. */
  const form = useRef<string>(undefined);
  const queryKey = ["invitation", invitation.id, person?.actor.account_id ?? null];
  const preview = useQuery({
    queryKey,
    gcTime: 0,
    networkMode: "always",
    // While the outcome is open the form stays, because sending it again settles that.
    refetchOnWindowFocus: !unconfirmed,
    queryFn: async ({ signal }): Promise<Known> => {
      const { data, error, response } = await client.POST("/api/invitations/preview", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        body: {
          instance_id: instanceId,
          secret: invitation.secret,
          actor: person?.actor ?? null,
        },
      });
      if (response.status === 401 && !signal.aborted) whileShown(refresh);
      if (data) return data;
      if (error && refusals[error.error]) return { status: "refused", error: error.error };
      throw new Error("Cannot check the invitation");
    },
  });

  function enter(workspace: Workspace, joined: boolean) {
    void navigate({
      to: "/instances/$instanceId/workspaces/$workspaceId",
      params: { instanceId, workspaceId: workspace.workspace_id },
      // Going back must not return to a link that is spent.
      replace: true,
      ...(joined && { state: { arrived: true } }),
    });
  }
  /** Asking again could fail, so what this answer says is on the page already. */
  async function know(known: Known) {
    await cache.cancelQueries({ queryKey });
    whileShown(() => {
      setUnconfirmed(false);
      cache.setQueryData<Known>(queryKey, known);
    });
  }
  /** What someone hears when a request ended without joining them. */
  async function settle(error: Problem | undefined) {
    if (error && heldUp[error]) setFailure(heldUp[error]);
    else if (error === "too_many_today") setFailure(noMoreToday);
    else if (error && refusals[error]) await know({ status: "refused", error });
    else {
      setUnconfirmed(true);
      setFailure("Could not confirm that you joined. Try again. You can’t join twice.");
    }
  }
  async function accept() {
    if (busy || !person) return;
    setBusy("join");
    setFailure(undefined);
    try {
      const { data, error, response } = await client.POST("/api/invitations/accept", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        body: { actor: person.actor, secret: invitation.secret },
      });
      // Someone who was a member already is told so, and opens the workspace from there.
      if (data?.joined) whileShown(() => enter(data.workspace, true));
      else if (data) await know({ status: "member", workspace: data.workspace });
      else if (response.status === 401) whileShown(refresh);
      else await settle(error?.error);
    } catch {
      await settle(undefined);
    } finally {
      setBusy(undefined);
    }
  }
  async function create(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!acceptsSecureCookies()) return setFailure(cookieHelp);
    const fields = event.currentTarget;
    const field = (name: string) => fields.elements.namedItem(name) as HTMLInputElement;
    const [username, email, password] = [field("username"), field("email"), field("password")];
    form.current ??= drawSecret();
    setBusy("join");
    setFailure(undefined);
    try {
      const { data, error } = await changeSession(instanceId, () =>
        client.POST("/api/invitations/join", {
          ...privateRequest,
          signal: AbortSignal.timeout(15000),
          body: {
            ...{
              instance_id: instanceId,
              secret: invitation.secret,
              form: form.current!,
            },
            ...{ username: username.value, email: email.value, password: password.value },
          },
        }),
      );
      const problem = error?.error;
      if (data) {
        fields.reset();
        whileShown(() => enter(data.workspace, true));
        // They are signed in, also if they went elsewhere meanwhile.
        changed();
      } else if (problem === "access_changed") whileShown(refresh);
      else if (problem === "invalid_username" || problem === "username_taken") {
        setFailure(problem);
        username.select();
      } else if (problem === "invalid_email" || problem === "email_taken") {
        setFailure(problem);
        email.select();
      } else if (problem === "invalid_password") {
        setFailure(problem);
        password.select();
      } else await settle(problem);
    } catch {
      await settle(undefined);
    } finally {
      setBusy(undefined);
    }
  }
  const signIn = (
    <SignIn
      start
      beside
      client={client}
      instanceId={instanceId}
      changed={(issued) =>
        changed(issued ? `The browser didn’t keep your session. ${cookieHelp}` : undefined)
      }
    />
  );

  if (preview.isPending)
    return (
      <StatusPanel>
        <p role="status" className="text-center text-text-2">
          Checking the invitation…
        </p>
        {choices}
      </StatusPanel>
    );
  const { data } = preview;
  const retry = (
    <Button
      className="max-sm:h-11"
      disabled={preview.isFetching}
      focusableWhenDisabled
      onClick={() => void preview.refetch()}
    >
      Retry
    </Button>
  );
  if (!data)
    return (
      <Page
        key="unchecked"
        alert
        title="Could not check the invitation"
        text="Check your connection, then select Retry."
        choices={choices}
      >
        {retry}
      </Page>
    );
  if (data.status === "refused") {
    const { title, text, signedIn = text } = refusals[data.error]!;
    return (
      <Page key={data.error} alert title={title} text={person ? signedIn : text} choices={choices}>
        {data.error === "rate_limited" && retry}
        {data.error === "invitation_used" && !person && signIn}
      </Page>
    );
  }
  if (data.status === "member") {
    const { name, role } = data.workspace;
    return (
      <Page
        key="member"
        title={`You’re already in ${name}`}
        text={`You are ${withArticle(role)} there, and this link changes nothing about that.`}
        choices={choices}
      >
        <Button className="max-sm:h-11" onClick={() => enter(data.workspace, false)}>
          <span className="truncate">Open {name}</span>
        </Button>
      </Page>
    );
  }
  const taken = accountFields.find(({ name }) => failure === `${name}_taken`);
  const problem = taken ? `invalid_${taken.name}` : failure;
  const fieldProblem = accountFields.some(({ name }) => problem === `invalid_${name}`);
  const fields = accountFields.map((field) =>
    field === taken
      ? {
          ...field,
          error: `Someone here has this ${field.label.toLowerCase()}. Use another, or sign in if it’s yours.`,
        }
      : field,
  );
  const alert = failure && !fieldProblem && (
    <p role="alert" className="text-pretty text-destructive">
      {failure}
    </p>
  );
  return (
    <Page
      key="open"
      title={`Join ${data.workspace_name}`}
      text={
        <>
          <strong>{data.invited_by}</strong> invites you to this workspace.
        </>
      }
      choices={choices}
    >
      <dl className="surface-card divide-y divide-hair rounded-xl px-4">
        {[
          ["Your role", roleNames[data.role]],
          ["Snowblocks at", instanceHost],
          [
            "Works until",
            new Date(data.expires_at).toLocaleString([], {
              dateStyle: "medium",
              timeStyle: "short",
            }),
          ],
        ].map(([term, value]) => (
          <div key={term} className="flex justify-between gap-4 py-2.5">
            <dt className="shrink-0 text-text-2">{term}</dt>
            <dd className="min-w-0 text-right font-medium wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
      {person ? (
        <>
          {alert}
          <Button
            className="max-sm:h-11"
            disabled={!!busy}
            focusableWhenDisabled
            onClick={() => void accept()}
          >
            <span className="truncate">
              {busy === "join" ? "Joining…" : `Join as ${person.username}`}
            </span>
          </Button>
        </>
      ) : signingIn ? (
        <>
          {signIn}
          <Button variant="ghost" className="max-sm:h-11" onClick={() => setSigningIn(false)}>
            Create an account instead
          </Button>
        </>
      ) : (
        <>
          <form
            method="post"
            noValidate
            onChange={() => (form.current = undefined)}
            onSubmit={(event) => void create(event)}
            className="surface-card flex flex-col gap-4 rounded-xl p-4"
          >
            <h2 className="type-title text-lg">Create your account</h2>
            <AccountFields {...{ fields, failure: problem }} pending={!!busy} />
            {alert}
            <Button type="submit" className="max-sm:h-11" disabled={!!busy} focusableWhenDisabled>
              {busy ? "Joining…" : "Create account and join"}
            </Button>
          </form>
          <Button
            variant="ghost"
            className="max-sm:h-11"
            disabled={!!busy}
            onClick={() => setSigningIn(true)}
          >
            I already have an account
          </Button>
        </>
      )}
    </Page>
  );
}
