import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useRef, useState, type SubmitEvent } from "react";

import { privateRequest, SignIn } from "@/components/account";
import { Field, heldUp, passwordHelp, passwordHint, Whose } from "@/components/field";
import { focusField, Leave, Page } from "@/components/join-invitation";
import { Losing } from "@/components/losing";
import { Button } from "@/components/ui/button";
import { day } from "@/lib/dates";
import { useInstanceHost } from "@/lib/desktop";
import { drawSecret, type Invitation } from "@/lib/invitation";
import { holdReset, useHeldReset } from "@/lib/reset-link";
import { cookieHelp } from "@/lib/session-cookie";
import { useWhileShown } from "@/lib/while-shown";

type Problem = components["schemas"]["Failure"]["error"];
type Known = components["schemas"]["ResetPreview"] | { refused: Problem };
type ResetProps = {
  client: SnowblocksApiClient;
  instanceId: string;
  /** The username of whoever is signed in here. */
  person: string | undefined;
  /** The account on this device may have changed. With a message if a session was issued. */
  changed: (message?: string) => void;
};

/** Why a link does not work. No reason says whose it was. */
const refusals: Partial<Record<Problem, { title: string; text: string }>> = {
  reset_unknown: {
    title: "This link isn’t valid",
    text: "Part of it may be missing. Open the whole link again, or ask for a new one.",
  },
  reset_used: {
    title: "This link was already used",
    text: "Each link works once. If you set a password with it, sign in with that one. If someone else used it, ask for a new link now.",
  },
  reset_replaced: {
    title: "This link no longer works",
    text: "A newer link was made, this one was cancelled, or the password changed since. Use the latest link, or ask for a new one.",
  },
  reset_expired: {
    title: "This link has expired",
    text: "Ask for a new one.",
  },
};
const choices = (
  <div className="flex flex-col items-start border-t border-hair pt-3 text-text-2">
    <Leave />
  </div>
);
const askAgain = (
  <Button className="max-sm:h-11" onClick={() => holdReset(undefined)}>
    Ask for a new link
  </Button>
);

/** Everything about a forgotten password, from asking for a link to signing in again. */
export function ResetPage(props: ResetProps) {
  const link = useHeldReset();
  if (!link) return <Ask {...props} />;
  if (link === "done") return <Done {...props} />;
  if (link === "broken")
    return (
      <Page
        key="broken"
        alert
        title="This link is incomplete"
        text="Open the whole link again, or ask for a new one."
        choices={choices}
      >
        {askAgain}
      </Page>
    );
  if (link.instance !== props.instanceId)
    return (
      <Page
        key="elsewhere"
        alert
        title="This link is for another Snowblocks"
        text="Nothing was sent. Open the link itself in your browser, or ask for a new one here."
        choices={choices}
      >
        {askAgain}
      </Page>
    );
  return <SetPassword key={link.id} {...props} link={link} />;
}

function Ask({ client, instanceId }: ResetProps) {
  const instanceHost = useInstanceHost();
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<"asked" | "off" | Problem | "unknown">();
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const field = event.currentTarget.elements.namedItem("username") as HTMLInputElement;
    const username = field.value.trim();
    if (!username) return field.focus();
    setPending(true);
    setState(undefined);
    try {
      const { response, error } = await client.POST("/api/password/forgot", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        body: { instance_id: instanceId, username },
      });
      if (response.status === 204) setState("asked");
      else if (error?.error === "email_off") setState("off");
      else {
        setState(error?.error ?? "unknown");
        if (error?.error === "invalid_username") field.select();
      }
    } catch {
      setState("unknown");
    } finally {
      setPending(false);
    }
  }
  const others = (
    <ul className="flex list-disc flex-col gap-1.5 pl-4 text-pretty text-text-2">
      <li>An administrator of this instance can make a link for you to set a new password.</li>
      <li>
        If you are the administrator, run{" "}
        <code className="font-mono text-xs">just recover-admin</code> on the computer that runs
        Snowblocks.
      </li>
    </ul>
  );
  if (state === "asked")
    return (
      <Page
        key="asked"
        title="Check your email"
        text={`If this account has a confirmed email address, a link is on its way there. It works once, for an hour. You can ask for another in five minutes.`}
        choices={choices}
      >
        <section className="surface-card flex flex-col gap-2 rounded-xl p-4">
          <h2 className="font-medium">No email?</h2>
          {others}
        </section>
        <Button variant="outline" className="max-sm:h-11" onClick={() => setState(undefined)}>
          Try another username
        </Button>
      </Page>
    );
  if (state === "off")
    return (
      <Page
        key="off"
        title="Ask for a link"
        text={`The Snowblocks at ${instanceHost} doesn’t send email.`}
        choices={choices}
      >
        <section aria-label="Ways to a new password" className="surface-card rounded-xl p-4">
          {others}
        </section>
      </Page>
    );
  return (
    <Page
      key="ask"
      title="Forgot your password?"
      text="Enter your username. We send a link to the email address you confirmed."
      choices={choices}
    >
      <form
        method="post"
        noValidate
        onSubmit={(event) => void submit(event)}
        className="surface-card flex flex-col gap-4 rounded-xl p-4"
      >
        <Field
          label="Username"
          name="username"
          ref={focusField}
          autoComplete="username"
          readOnly={pending}
          error={
            state === "invalid_username" &&
            "Enter your username, not an email address. It has only letters, digits, dots, hyphens and underscores."
          }
        />
        {state && state !== "invalid_username" && (
          <p role="alert" className="text-pretty text-destructive">
            {heldUp[state] ?? "Could not send your request. Try again."}
          </p>
        )}
        <Button type="submit" className="max-sm:h-11" disabled={pending} focusableWhenDisabled>
          {pending ? "Sending…" : "Send link"}
        </Button>
      </form>
    </Page>
  );
}

/** Signs nobody in, so that whoever only has the link has to know the new password too. */
function Done({ client, instanceId, person, changed }: ResetProps) {
  const navigate = useNavigate();
  return (
    <Page
      key="done"
      title="Your new password is set"
      text={
        person
          ? `Every browser and app that used the old one is signed out. You’re still signed in here as ${person}, which is another account.`
          : "Every browser and app that used the old one is signed out. Sign in with the new one."
      }
      choices={choices}
    >
      {!person && (
        <SignIn
          start
          client={client}
          instanceId={instanceId}
          changed={(issued) => {
            void navigate({ to: "/", replace: true });
            changed(issued ? `The browser didn’t keep your session. ${cookieHelp}` : undefined);
          }}
        />
      )}
    </Page>
  );
}

function SetPassword({
  client,
  instanceId,
  person,
  changed,
  link: { id, secret },
}: ResetProps & { link: Invitation }) {
  const cache = useQueryClient();
  const whileShown = useWhileShown();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<Problem | "unknown">();
  /** Drawn once for what is in the form, so that sending the same again is known as that. */
  const form = useRef<string>(undefined);
  const queryKey = ["reset", id];
  const preview = useQuery({
    queryKey,
    gcTime: 0,
    networkMode: "always",
    // While the outcome is open the form stays, because sending it again settles that.
    refetchOnWindowFocus: failure !== "unknown" && !pending,
    queryFn: async ({ signal }): Promise<Known> => {
      const { data, error } = await client.POST("/api/password/link", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        body: { instance_id: instanceId, secret },
      });
      if (data) return data;
      if (error && (refusals[error.error] || error.error === "rate_limited"))
        return { refused: error.error };
      throw new Error("Cannot check the link");
    },
  });
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = event.currentTarget;
    const field = fields.elements.namedItem("password") as HTMLInputElement;
    form.current ??= drawSecret();
    setPending(true);
    setFailure(undefined);
    let problem: Problem | undefined;
    try {
      const { response, error } = await client.POST("/api/password/reset", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        body: {
          instance_id: instanceId,
          secret,
          form: form.current,
          password: field.value,
        },
      });
      if (response.status === 204) {
        fields.reset();
        whileShown(() => holdReset("done"));
        // The session here is over if it was theirs, also if they went elsewhere meanwhile.
        return changed();
      }
      problem = error?.error;
    } catch {
      // It may have been saved.
    } finally {
      setPending(false);
    }
    if (problem === "invalid_password") {
      setFailure(problem);
      field.select();
    } else if (problem && heldUp[problem]) setFailure(problem);
    else if (problem && refusals[problem]) {
      // Asking again could fail, so what this answer says is on the page already.
      await cache.cancelQueries({ queryKey });
      whileShown(() => cache.setQueryData<Known>(queryKey, { refused: problem }));
    } else setFailure("unknown");
  }
  const { data } = preview;
  if (preview.isPending)
    return (
      <Page key="checking" title="Set a new password" choices={choices}>
        <p role="status" className="text-text-2">
          Checking the link…
        </p>
      </Page>
    );
  const limited = data && "refused" in data && data.refused === "rate_limited";
  if (!data || limited)
    return (
      <Page
        key="unchecked"
        alert
        title={limited ? "Too many attempts" : "Could not check the link"}
        text={
          limited
            ? "Wait a minute, then select Retry."
            : "Check your connection, then select Retry."
        }
        choices={choices}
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
  if ("refused" in data)
    return (
      <Page key={data.refused} alert {...refusals[data.refused]!} choices={choices}>
        {askAgain}
      </Page>
    );
  const { username, expires_at } = data;
  return (
    <Page
      key="open"
      title="Set a new password"
      text={
        <>
          For <strong className="text-foreground">{username}</strong>. Works until {day(expires_at)}
          .
        </>
      }
      choices={choices}
    >
      <form
        method="post"
        noValidate
        onChange={() => (form.current = undefined)}
        onSubmit={(event) => void submit(event)}
        className="surface-card flex flex-col gap-4 rounded-xl p-4"
      >
        <Whose username={username} />
        <Field
          label="New password"
          name="password"
          type="password"
          ref={focusField}
          autoComplete="new-password"
          readOnly={pending}
          hint={passwordHint}
          error={failure === "invalid_password" && passwordHelp}
        />
        <p className="text-pretty text-text-2">
          Every browser and app signed in as {username} is signed out. Changes that aren’t saved
          there yet are lost.
        </p>
        {person === username && <Losing cache={cache} />}
        {failure && failure !== "invalid_password" && (
          <p role="alert" className="text-pretty text-destructive">
            {heldUp[failure] ??
              "Could not confirm the new password. Try again. You can’t do it twice."}
          </p>
        )}
        <Button type="submit" className="max-sm:h-11" disabled={pending} focusableWhenDisabled>
          {pending ? "Saving…" : "Set password"}
        </Button>
      </form>
    </Page>
  );
}
