import { Input } from "@base-ui/react/input";
import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState, type SubmitEvent } from "react";

import { acceptsSecureCookies, cookieHelp } from "@/lib/session-cookie";
import { heldUp } from "@/components/field";
import { Button } from "@/components/ui/button";
import { useLosing } from "@/lib/unsaved";
import { useWhileShown } from "@/lib/while-shown";

type Session = components["schemas"]["Session"];
type AccountProps = { client: SnowblocksApiClient; changed: () => void };

export const privateRequest = {
  cache: "no-store",
  redirect: "error",
  mode: "same-origin",
} as const;

// A shared cookie can change in another tab. Never queue a second sign-in
// or sign-out behind an operation from an earlier account. Another instance has
// accounts of its own.
export function changeSession<T>(instance: string, run: () => Promise<T>) {
  return navigator.locks.request(
    "snowblocks:account:" + instance,
    { ifAvailable: true },
    async (lock) => {
      if (!lock) throw new Error("Another tab is changing accounts.");
      return run();
    },
  );
}

/** End the session of this browser or app, so that someone can use another account. */
export function signOutHere(
  client: SnowblocksApiClient,
  actor: components["schemas"]["AccountContext"],
) {
  return changeSession(actor.instance_id, async () => {
    const options = { ...privateRequest, signal: AbortSignal.timeout(15000) };
    const { data, response } = await client.POST("/api/sessions", {
      ...options,
      body: actor,
    });
    if (response.status === 401) return;
    const session = data?.find((s) => s.current);
    if (!session) throw new Error("Sessions unavailable");
    const ended = await client.POST("/api/sessions/revoke", {
      ...options,
      body: { actor, session_id: session.id },
    });
    if (![204, 401].includes(ended.response.status)) throw new Error("Could not sign out");
  });
}

export function SignIn({
  client,
  instanceId,
  changed,
  start = false,
  beside = false,
}: {
  /** Whether the person has already chosen to sign in. */
  start?: boolean;
  /** Whether this page has to stay while someone sets a new password. */
  beside?: boolean;
  client: SnowblocksApiClient;
  instanceId: string;
  changed: (issued: boolean) => void;
}) {
  const [open, setOpen] = useState(start);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  if (!open)
    return (
      <Button className="max-sm:h-11" onClick={() => setOpen(true)}>
        Sign in
      </Button>
    );

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!acceptsSecureCookies()) {
      setFailure(cookieHelp);
      return;
    }
    const form = event.currentTarget;
    const values = new FormData(form);
    const username = values.get("username");
    const password = values.get("password");
    if (typeof username !== "string" || typeof password !== "string") return;
    setPending(true);
    setFailure("");
    try {
      const { response, error } = await changeSession(instanceId, () =>
        client.POST("/api/sign-in", {
          ...privateRequest,
          signal: AbortSignal.timeout(15000),
          body: { instance_id: instanceId, username: username.trim(), password },
        }),
      );
      if (response.status === 204 || response.status === 409) {
        form.reset();
        changed(response.status === 204);
      } else if (response.status === 401) {
        // It cannot say more, because that would tell strangers who has an account.
        setFailure(
          "Check your username or email and your password. After several tries, wait a minute.",
        );
        const input = form.elements.namedItem("password");
        if (input instanceof HTMLInputElement) input.select();
      } else if (error && heldUp[error.error]) {
        setFailure(heldUp[error.error]!);
      } else throw new Error();
    } catch {
      setFailure("Could not confirm that you signed in. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className="surface-card flex flex-col gap-4 rounded-xl p-4"
      method="post"
      onSubmit={(event) => void submit(event)}
    >
      {(["username", "password"] as const).map((name) => (
        <label key={name} className="flex flex-col gap-1.5 font-medium">
          {name === "username" ? "Username or email" : "Password"}
          <Input
            name={name}
            type={name === "username" ? "text" : "password"}
            ref={name === "username" ? focusUsername : undefined}
            autoComplete={name === "username" ? "username" : "current-password"}
            autoCapitalize="none"
            spellCheck={false}
            required
            readOnly={pending}
            className="surface-field h-11 min-w-0 rounded-lg px-2.5 font-normal outline-offset-1 focus-visible:outline-2 sm:h-9"
          />
        </label>
      ))}
      {failure && (
        <p role="alert" className="text-destructive">
          {failure}
        </p>
      )}
      <Button className="max-sm:h-11" type="submit" disabled={pending} focusableWhenDisabled>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
      <Link
        to="/reset"
        {...(beside && { target: "_blank", rel: "noopener" })}
        className="inline-flex min-h-11 items-center self-center text-text-2 underline sm:min-h-0"
      >
        Forgot your password?
      </Link>
    </form>
  );
}

function focusUsername(input: HTMLInputElement | null) {
  input?.focus();
}

export function SessionSettings({
  client,
  actor,
  changed,
  refresh,
}: AccountProps & {
  actor: components["schemas"]["AccountContext"];
  refresh: () => void;
}) {
  const whileShown = useWhileShown();
  const lost = useLosing(useQueryClient());
  const [pending, setPending] = useState("");
  const [failed, setFailed] = useState(false);
  const sessions = useQuery({
    queryKey: ["sessions", actor],
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
    queryFn: async ({ signal }) => {
      const { response, data } = await client.POST("/api/sessions", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        body: actor,
      });
      if (response.status === 401 && !signal.aborted) refresh();
      if (!data) throw new Error("Sessions unavailable");
      return data;
    },
  });

  async function revoke(session: Session) {
    if (pending) return;
    setPending(session.id);
    setFailed(false);
    try {
      const { response } = await changeSession(actor.instance_id, () =>
        client.POST("/api/sessions/revoke", {
          ...privateRequest,
          signal: AbortSignal.timeout(15000),
          body: { actor, session_id: session.id },
        }),
      );
      if (response.status === 401) whileShown(refresh);
      else if (response.status !== 204) setFailed(true);
      else if (session.current) changed();
      else await sessions.refetch();
    } catch {
      setFailed(true);
    } finally {
      setPending("");
    }
  }

  return (
    <section aria-labelledby="sessions" className="surface-card rounded-xl px-4">
      <h3 id="sessions" className="py-3 font-medium">
        Active sessions
      </h3>
      {sessions.isPending ? (
        <p role="status" className="pb-3">
          Checking devices…
        </p>
      ) : sessions.isError ? (
        <p role="alert" className="pb-3">
          Could not check sessions.
        </p>
      ) : (
        <ul>
          {sessions.data.map((session) => {
            const date = session.created_at ? new Date(session.created_at).toLocaleString() : null;
            const label = session.current
              ? "Sign out this device"
              : `Sign out ${session.device}, ${date ?? "earlier session"}`;
            return (
              <li
                key={session.id}
                className="flex items-center justify-between gap-2 border-t border-hair py-3"
              >
                <div className="min-w-0">
                  <p className="font-medium">{session.current ? "This device" : session.device}</p>
                  <p className="text-xs text-text-2">{date ?? "Earlier session"}</p>
                  {session.current && lost && (
                    <p id="lost-here" className="mt-1 text-pretty">
                      {lost}
                    </p>
                  )}
                </div>
                <Button
                  className="max-sm:h-11"
                  variant="outline"
                  aria-label={label}
                  aria-describedby={session.current && lost ? "lost-here" : undefined}
                  disabled={!!pending}
                  focusableWhenDisabled
                  onClick={() => void revoke(session)}
                >
                  {pending === session.id ? "Signing out…" : "Sign out"}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {failed && (
        <p role="alert" className="pb-3 text-destructive">
          Could not confirm sign-out.
        </p>
      )}
      {(sessions.isError || failed) && (
        <Button
          className="mb-3 max-sm:h-11"
          variant="outline"
          disabled={sessions.isFetching}
          onClick={() => {
            setFailed(false);
            void sessions.refetch();
          }}
        >
          Retry
        </Button>
      )}
    </section>
  );
}
