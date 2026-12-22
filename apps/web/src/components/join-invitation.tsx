import { Input } from "@base-ui/react/input";
import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode, type SubmitEvent } from "react";

import { changeSession, privateRequest, SignIn, signOutHere } from "@/components/account";
import { AccountFields, accountFields } from "@/components/claim-form";
import { StatusPanel } from "@/components/status-panel";
import { Button } from "@/components/ui/button";
import { BrowserSignIn } from "@/components/desktop/sign-in";
import { useDesktop, useInstanceHost } from "@/lib/desktop";
import { continueHere } from "@/lib/focus";
import { hold, readLink, useHeldInvitation, type Invitation } from "@/lib/invitation";
import { roleNames, withArticle } from "@/lib/roles";
import { acceptsSecureCookies, cookieHelp } from "@/lib/session-cookie";
import { useWhileShown } from "@/lib/while-shown";

type Problem = components["schemas"]["Failure"]["error"];
type Workspace = components["schemas"]["Workspace"];
type Preview = components["schemas"]["InvitationPreview"];

/** Why a link does not work, and what to do about it. No reason names a workspace. */
const refusals: Partial<Record<Problem, { title: string; text: string }>> = {
  invitation_unknown: {
    title: "This invitation link isn’t valid",
    text: "Part of it may be missing. Copy the whole link again, or ask whoever sent it for a new one.",
  },
  invitation_used: {
    title: "This invitation was already used",
    text: "Each link works once. If you used it yourself, sign in with that account. Otherwise ask for a new link.",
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
    text: "Wait a minute, then open the link again.",
  },
};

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

/** Everything about one invitation, from the link to the workspace. */
export function JoinPage(props: JoinProps) {
  const invitation = useHeldInvitation();
  const instanceHost = useInstanceHost();
  const desktop = useDesktop();
  if (!invitation || invitation === "broken")
    return (
      <Page
        title="Join a workspace"
        text={
          invitation
            ? "That invitation link is incomplete. Copy the whole link and paste it here."
            : "Paste the invitation link you were sent."
        }
        alert={!!invitation}
      >
        <PasteLink />
        <Leave>Back to Snowblocks</Leave>
      </Page>
    );
  if (invitation.instance !== props.instanceId)
    return (
      <Page
        alert
        title="This invitation is for another Snowblocks"
        text={
          <>
            It doesn’t belong to the instance at {instanceHost}, so nothing was sent.{" "}
            {desktop
              ? "To use it here, choose Use another address and connect to the address in the link. You can also open the link in your browser."
              : "Check that you opened the link exactly as you got it. If the address is right, its Snowblocks was set up again since, and you need a new link."}
          </>
        }
      >
        {desktop && (
          <Button variant="outline" className="max-sm:h-11" onClick={desktop.change}>
            Use another address
          </Button>
        )}
        <Leave>Back to Snowblocks</Leave>
      </Page>
    );
  // Another account or another link starts over.
  const key = `${String(invitation.id)} ${props.person?.actor.account_id ?? ""}`;
  if (desktop && !props.person)
    return (
      <Page
        title="Sign in to see your invitation"
        text="Use your account on this instance. If you don’t have one yet, open the invitation link in your browser and create it there."
      >
        <BrowserSignIn
          instanceId={props.instanceId}
          changed={() => props.changed("The app didn’t keep your session. Sign in again.")}
          refresh={props.refresh}
        />
        <Leave>Not now</Leave>
      </Page>
    );
  return <Join key={key} {...props} invitation={invitation} />;
}

function Page({
  title,
  text,
  alert = false,
  children,
}: {
  title: ReactNode;
  text?: ReactNode;
  alert?: boolean;
  children?: ReactNode;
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
    </StatusPanel>
  );
}

/** Give up this link and go where this instance would have started. */
function Leave({ children }: { children: ReactNode }) {
  return (
    <Link
      to="/"
      onClick={() => hold(undefined)}
      className="inline-flex min-h-11 items-center self-start underline sm:min-h-8"
    >
      {children}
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
          className="surface-field h-11 min-w-0 rounded-lg px-2.5 text-base font-normal outline-offset-1 focus-visible:outline-2 aria-invalid:border-destructive sm:h-9 sm:text-sm"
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
function focusField(field: HTMLInputElement | null) {
  field?.focus();
}

function Join({
  client,
  instanceId,
  person,
  changed,
  refresh,
  invitation,
}: JoinProps & { invitation: Invitation }) {
  const navigate = useNavigate();
  const whileShown = useWhileShown();
  const instanceHost = useInstanceHost();
  const [pending, setPending] = useState<"join" | "leave">();
  const [failure, setFailure] = useState<string>();
  /** The instance may have done what was asked, and nobody heard. */
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const preview = useQuery({
    queryKey: ["invitation", invitation.id, person?.actor.account_id ?? null],
    gcTime: 0,
    networkMode: "always",
    // While the outcome is open the form stays, because sending it again settles that.
    refetchOnWindowFocus: !unconfirmed,
    queryFn: async ({ signal }): Promise<Preview | { status: "refused"; error: Problem }> => {
      const { data, error, response } = await client.POST("/api/invitations/preview", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        body: { instance_id: instanceId, secret: invitation.secret, actor: person?.actor ?? null },
      });
      if (response.status === 401 && !signal.aborted) whileShown(refresh);
      if (data) return data;
      if (error && refusals[error.error]) return { status: "refused", error: error.error };
      throw new Error("Cannot check the invitation");
    },
  });

  function enter(workspace: Workspace) {
    void navigate({
      to: "/instances/$instanceId/workspaces/$workspaceId",
      params: { instanceId, workspaceId: workspace.workspace_id },
      // Going back must not return to a link that is spent.
      replace: true,
    }).then(() => hold(undefined));
  }
  /** What someone hears when a request ended without joining them. */
  async function settle(error: Problem | undefined) {
    if (error && refusals[error]) {
      setUnconfirmed(false);
      await preview.refetch();
    } else {
      setUnconfirmed(true);
      setFailure("Could not confirm that you joined. Try again. You can’t join twice.");
    }
  }
  async function accept() {
    if (pending || !person) return;
    setPending("join");
    setFailure(undefined);
    try {
      const { data, error, response } = await client.POST("/api/invitations/accept", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        body: { actor: person.actor, secret: invitation.secret },
      });
      // Someone who was a member already is told so, and opens the workspace from there.
      if (data?.joined) whileShown(() => enter(data.workspace));
      else if (data) await preview.refetch();
      else if (response.status === 401) whileShown(refresh);
      else await settle(error?.error);
    } catch {
      await settle(undefined);
    } finally {
      setPending(undefined);
    }
  }
  async function create(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!acceptsSecureCookies()) return setFailure(cookieHelp);
    const form = event.currentTarget;
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    const [username, password] = [field("username"), field("password")];
    setPending("join");
    setFailure(undefined);
    try {
      const { data, error, response } = await changeSession(() =>
        client.POST("/api/invitations/join", {
          ...privateRequest,
          signal: AbortSignal.timeout(15000),
          body: {
            ...{ instance_id: instanceId, secret: invitation.secret },
            ...{ username: username.value, password: password.value },
          },
        }),
      );
      const problem = error?.error;
      if (data) {
        form.reset();
        whileShown(() => {
          enter(data.workspace);
          changed();
        });
      } else if (problem === "access_changed") whileShown(refresh);
      else if (problem === "invalid_username" || problem === "username_taken") {
        setFailure(problem);
        username.select();
      } else if (problem === "invalid_password") {
        setFailure(problem);
        password.select();
      } else if (response.status === 429)
        setFailure("Too many attempts. Wait a minute and try again.");
      else await settle(problem);
    } catch {
      await settle(undefined);
    } finally {
      setPending(undefined);
    }
  }
  async function switchAccount() {
    if (pending || !person) return;
    setPending("leave");
    setFailure(undefined);
    try {
      await signOutHere(client, person.actor);
      changed();
    } catch {
      setFailure("Could not confirm sign-out. Try again.");
      setPending(undefined);
    }
  }
  const signIn = (
    <SignIn
      start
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
      </StatusPanel>
    );
  const { data } = preview;
  if (!data)
    return (
      <Page
        alert
        title="Could not check the invitation"
        text="Check your connection and try again. Nothing was used."
      >
        <Button
          className="max-sm:h-11"
          disabled={preview.isFetching}
          focusableWhenDisabled
          onClick={() => void preview.refetch()}
        >
          Retry
        </Button>
      </Page>
    );
  if (data.status === "refused") {
    const { title, text } = refusals[data.error]!;
    return (
      <Page key={data.error} alert title={title} text={text}>
        {data.error === "invitation_used" && !person ? signIn : null}
        <Leave>Back to Snowblocks</Leave>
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
      >
        <Button className="max-sm:h-11" onClick={() => enter(data.workspace)}>
          <span className="truncate">Open {name}</span>
        </Button>
      </Page>
    );
  }
  const problem = failure === "username_taken" ? "invalid_username" : failure;
  const fieldProblem = problem === "invalid_username" || problem === "invalid_password";
  const fields = accountFields.map((field) =>
    failure === "username_taken" && field.name === "username"
      ? {
          ...field,
          error: "Someone here has this username. Choose another, or sign in if it’s yours.",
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
      title={`Join ${data.workspace_name}`}
      text={
        <>
          <strong>{data.invited_by}</strong> invites you to this workspace.
        </>
      }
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
          <p className="wrap-anywhere text-text-2">
            Signed in as <strong className="text-foreground">{person.username}</strong>
          </p>
          {alert}
          <Button
            className="max-sm:h-11"
            disabled={!!pending}
            focusableWhenDisabled
            onClick={() => void accept()}
          >
            <span className="truncate">
              {pending === "join" ? "Joining…" : `Join as ${person.username}`}
            </span>
          </Button>
          <Button
            variant="ghost"
            className="max-sm:h-11"
            disabled={!!pending}
            focusableWhenDisabled
            onClick={() => void switchAccount()}
          >
            {pending === "leave" ? "Signing out…" : "Sign out and use another account"}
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
            onSubmit={(event) => void create(event)}
            className="surface-card flex flex-col gap-4 rounded-xl p-4"
          >
            <h2 className="type-title text-lg">Create your account</h2>
            <AccountFields {...{ fields, failure: problem }} pending={!!pending} />
            {alert}
            <Button
              type="submit"
              className="max-sm:h-11"
              disabled={!!pending}
              focusableWhenDisabled
            >
              {pending ? "Joining…" : "Create account and join"}
            </Button>
          </form>
          <Button
            variant="ghost"
            className="max-sm:h-11"
            disabled={!!pending}
            onClick={() => setSigningIn(true)}
          >
            I already have an account
          </Button>
        </>
      )}
    </Page>
  );
}
