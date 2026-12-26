import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useRef, useState, type SubmitEvent } from "react";

import { AnotherInstance } from "@/components/another-instance";
import { Field, heldUp, passwordHelp, passwordHint, Whose } from "@/components/field";
import { focusField, Page } from "@/components/landing";
import { PasteLink } from "@/components/paste-link";
import { called } from "@/components/person";
import { Button } from "@/components/ui/button";
import { privateRequest } from "@/lib/api";
import { desktopPlatform } from "@/lib/desktop";
import { resets } from "@/lib/held-link";
import { drawSecret, type Invitation } from "@/lib/invitation";
import { notKept } from "@/lib/session-cookie";
import { useWhileShown } from "@/lib/while-shown";
import { Losing } from "@/sync/losing";
import { refusals, resetKey, useReset, type Known } from "./reset-queries";
import { SignIn } from "./sign-in";

type Problem = components["schemas"]["Failure"]["error"];
type ResetProps = {
  client: SnowblocksApiClient;
  instanceId: string;
  /** The username of whoever is signed in here. */
  person: string | undefined;
  /** The account on this device may have changed. With a message if a session was issued. */
  changed: (message?: string) => void;
};
const askAgain = (
  <Button className="max-sm:h-11" onClick={() => resets.hold(undefined)}>
    Ask for a new link
  </Button>
);

/** Everything about a forgotten password, from whom to ask to signing in again. */
export function ResetPage(props: ResetProps) {
  const link = resets.useHeld();
  if (!link) return <Ask />;
  if (link === "done") return <Done {...props} />;
  if (link === "broken")
    return (
      <Page
        key="broken"
        alert
        title="This link is incomplete"
        text="Open the whole link again, or ask for a new one."
      >
        {askAgain}
      </Page>
    );
  if (link.instance !== props.instanceId)
    return (
      <AnotherInstance
        key="elsewhere"
        page="/reset"
        link={link}
        title="This link is for another Snowblocks"
        other={({ main, busy }) => (
          <Button
            variant={main ? "default" : "outline"}
            className="max-sm:h-11"
            disabled={busy}
            onClick={() => resets.hold(undefined)}
          >
            Ask for a new link
          </Button>
        )}
      />
    );
  return <SetPassword key={link.id} {...props} link={link} />;
}

/** Says the same to everyone, so it tells nobody whether an account exists. */
function Ask() {
  return (
    <Page
      key="ask"
      title="Forgot your password?"
      text={
        <>
          Ask an administrator for a link to set a new one. If you’re the only one, run{" "}
          <code className="font-mono text-xs">snowblocks server recover</code> on the machine that
          runs Snowblocks.
        </>
      }
    >
      {/* A link opens in the browser, so the app has to be given it. */}
      {desktopPlatform() && (
        <PasteLink page="/reset" label="Link for a new password" hold={resets.hold} />
      )}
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
          ? `You’re logged out everywhere else. This ${desktopPlatform() ? "app" : "browser"} is still signed in as ${person}, which is another account.`
          : "You’re logged out everywhere, so sign in with the new one."
      }
    >
      {!person && (
        <SignIn
          client={client}
          instanceId={instanceId}
          changed={(issued) => {
            void navigate({ to: "/", replace: true });
            changed(issued ? notKept() : undefined);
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
  const queryKey = resetKey(id);
  // While the outcome is open the form stays, because sending it again settles that.
  const preview = useReset(client, instanceId, { id, secret }, failure !== "unknown" && !pending);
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
        whileShown(() => resets.hold("done"));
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
      <Page key="checking" title="Set a new password">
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
        text={limited ? "Wait a minute and try again." : "Check your connection and try again."}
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
      <Page key={data.refused} alert {...refusals[data.refused]!}>
        {askAgain}
      </Page>
    );
  const { username } = data;
  return (
    <Page
      key="open"
      title="Set a new password"
      text={
        <>
          For <strong className="text-foreground">{called(data)}</strong>
        </>
      }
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
          This logs you out everywhere, and changes that aren’t saved yet are lost.
        </p>
        {person === username && <Losing cache={cache} />}
        {failure && failure !== "invalid_password" && (
          <p role="alert" className="text-pretty text-destructive">
            {heldUp[failure] ??
              "Could not confirm the new password. Try again. It isn’t set twice."}
          </p>
        )}
        <Button type="submit" className="max-sm:h-11" disabled={pending} focusableWhenDisabled>
          {pending ? "Saving…" : "Set password"}
        </Button>
      </form>
    </Page>
  );
}
