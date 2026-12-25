import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useRef, useState, type ReactNode, type SubmitEvent } from "react";

import { heldUp } from "@/components/field";
import { Page } from "@/components/landing";
import { called, PersonName, type Person } from "@/components/person";
import { StatusPanel } from "@/components/status-panel";
import { Button } from "@/components/ui/button";
import { accountFields, AccountFields } from "@/features/account/account-fields";
import { changeSession } from "@/features/account/session";
import { SignIn } from "@/features/account/sign-in";
import { privateRequest } from "@/lib/api";
import { describeSend } from "@/lib/desktop";
import { drawSecret, type Invitation } from "@/lib/invitation";
import { withArticle } from "@/lib/roles";
import { acceptsSecureCookies, cookieHelp, notKept } from "@/lib/session-cookie";
import { useWhileShown } from "@/lib/while-shown";
import { OtherLink } from "./other-link";
import { previewKey, refusals, usePreview, type Known } from "./queries";

type Problem = components["schemas"]["Failure"]["error"];
type Workspace = components["schemas"]["Workspace"];
const noMoreToday =
  "This link was tried too often today. Ask for a new one, or try again tomorrow.";

export type JoinProps = {
  client: SnowblocksApiClient;
  instanceId: string;
  /** Whoever is signed in here. */
  person?: (Person & { actor: components["schemas"]["AccountContext"] }) | undefined;
  /** The account on this device changed. With a message if a session was issued. */
  changed: (message?: string) => void;
  /** The session here is not what it was. */
  refresh: () => void;
};

export type Busy = "join" | "leave" | undefined;
export type Working = { busy: Busy; setBusy: (busy: Busy) => void };

export function Join({
  client,
  instanceId,
  person,
  changed,
  refresh,
  invitation,
  who,
  busy,
  setBusy,
}: JoinProps & Working & { invitation: Invitation; who: ReactNode }) {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const whileShown = useWhileShown();
  const [failure, setFailure] = useState<string>();
  /** The instance may have done what was asked, and nobody heard. */
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  /** Drawn once for what is in the form, so that sending the same again is known as that. */
  const form = useRef<string>(undefined);
  const queryKey = previewKey(invitation, person?.actor);
  const preview = usePreview({
    client,
    instanceId,
    invitation,
    actor: person?.actor,
    // While the outcome is open the form stays, because sending it again settles that.
    follow: !unconfirmed && !busy,
    signedOut: () => whileShown(refresh),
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
      setFailure("Could not confirm that you joined. Try again. You won’t join twice.");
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
    } catch (error) {
      await settle(undefined);
      // Sending it again signs them in, because the instance knows this form by now.
      const why = describeSend(error);
      if (why) setFailure(why);
    } finally {
      setBusy(undefined);
    }
  }
  const signIn = (
    <SignIn
      beside
      client={client}
      instanceId={instanceId}
      changed={(issued) => changed(issued ? notKept() : undefined)}
    />
  );

  if (preview.isPending)
    return (
      <StatusPanel>
        <p role="status" className="text-center text-text-2">
          Checking the invitation…
        </p>
        {who}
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
        text="Check your connection and try again."
        footer={who}
      >
        {retry}
        <OtherLink />
      </Page>
    );
  if (data.status === "refused") {
    const { title, text, signedIn = text } = refusals[data.error]!;
    return (
      <Page key={data.error} alert title={title} text={person ? signedIn : text} footer={who}>
        {data.error === "rate_limited" && retry}
        {data.error === "invitation_used" && !person && signIn}
        <OtherLink
          main={data.error !== "rate_limited" && !(data.error === "invitation_used" && !person)}
          busy={!!busy}
        />
      </Page>
    );
  }
  if (data.status === "member") {
    const { name, role } = data.workspace;
    return (
      <Page
        key="member"
        title={`You’re already in ${name}`}
        text={`You’re ${withArticle(role)} there, so you don’t need this link.`}
        footer={who}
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
          <strong className="text-foreground">{called(data.invited_by)}</strong> invited you as{" "}
          {withArticle(data.role)}.
        </>
      }
      footer={who}
    >
      {person ? (
        <>
          {alert}
          <Button
            className="max-sm:h-11"
            disabled={!!busy}
            focusableWhenDisabled
            onClick={() => void accept()}
          >
            {busy === "join" ? (
              "Joining…"
            ) : (
              <span className="flex min-w-0 gap-[0.3em]">
                Join as <PersonName person={person} />
              </span>
            )}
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
