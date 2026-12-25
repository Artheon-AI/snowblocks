import { Input } from "@base-ui/react/input";
import type { SnowblocksApiClient } from "@snowblocks/api-client";
import { Link } from "@tanstack/react-router";
import { useState, type SubmitEvent } from "react";

import { heldUp } from "@/components/field";
import { choice } from "@/components/landing";
import { Button } from "@/components/ui/button";
import { privateRequest } from "@/lib/api";
import { describeSend, desktopPlatform } from "@/lib/desktop";
import { acceptsSecureCookies, cookieHelp } from "@/lib/session-cookie";
import { changeSession } from "./session";

export function SignIn({
  client,
  instanceId,
  changed,
  beside = false,
}: {
  /** Whether this page has to stay while someone sets a new password. The app has only one. */
  beside?: boolean;
  client: SnowblocksApiClient;
  instanceId: string;
  changed: (issued: boolean) => void;
}) {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");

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
          "That didn’t match. Check your username or email and your password. After several tries, wait a minute.",
        );
        const input = form.elements.namedItem("password");
        if (input instanceof HTMLInputElement) input.select();
      } else if (error && heldUp[error.error]) {
        setFailure(heldUp[error.error]!);
      } else throw new Error();
    } catch (error) {
      setFailure(describeSend(error) ?? "Could not confirm that you signed in. Try again.");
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
      <Link
        to="/reset"
        {...(beside && !desktopPlatform() && { target: "_blank", rel: "noopener" })}
        className={`${choice} -my-2.5 self-start text-text-2`}
      >
        Forgot your password?
      </Link>
      {failure && (
        <p role="alert" className="text-pretty text-destructive">
          {failure}
        </p>
      )}
      <Button className="max-sm:h-11" type="submit" disabled={pending} focusableWhenDisabled>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}

function focusUsername(input: HTMLInputElement | null) {
  input?.focus();
}
