import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useState, type SubmitEvent } from "react";

import { heldUp } from "@/components/field";
import { Button } from "@/components/ui/button";
import { accountFields, AccountFields, fields } from "@/features/account/account-fields";
import { acceptsCookies, cookieHelp } from "@/lib/session-cookie";

type Failure = components["schemas"]["ClaimError"]["error"];

export function ClaimForm({
  client,
  instanceId,
  code,
  renew,
  refresh,
}: {
  client: SnowblocksApiClient;
  instanceId: string;
  /** From the setup link that brought them here. */
  code?: string | undefined;
  /** Gets another code without asking anybody, where the app can. */
  renew?: (() => Promise<string | undefined>) | undefined;
  refresh: (issued: boolean) => void;
}) {
  const [failure, setFailure] = useState<Failure | "cookies" | "rate_limited">();
  const [pending, setPending] = useState(false);
  /** The code of a link that does not work, so they need another one. */
  const [spent, setSpent] = useState<string>();
  const linked = code !== spent && code;

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!acceptsCookies()) {
      setFailure("cookies");
      return;
    }
    const form = event.currentTarget;
    const values = new FormData(form);
    function value(name: string) {
      const field = values.get(name);
      return typeof field === "string" ? field : "";
    }
    setPending(true);
    setFailure(undefined);
    try {
      const claim = (code: string) =>
        client.POST("/api/claim", {
          cache: "no-store",
          redirect: "error",
          mode: "same-origin",
          signal: AbortSignal.timeout(15000),
          body: {
            instance_id: instanceId,
            code,
            username: value("username"),
            email: value("email"),
            password: value("password"),
          },
        });
      let { response, error } = await claim(linked || value("code"));
      if (linked && error?.error === "invalid_code") {
        // It works for half an hour, and they may have taken longer.
        const another = await renew?.();
        if (another) ({ response, error } = await claim(another));
      }
      if (response.status === 204 || response.status === 409) {
        form.reset();
        refresh(response.status === 204);
        return;
      }
      if (linked && error?.error === "invalid_code") {
        setSpent(linked);
        setFailure(error.error);
        return;
      }
      const invalid = fields.find((field) => error?.error === `invalid_${field.name}`);
      if (invalid) {
        setFailure(error?.error);
        const input = form.elements.namedItem(invalid.name);
        if (input instanceof HTMLInputElement) input.select();
      } else {
        // A proxy in front of the instance may be the one that limits attempts.
        const why: string | undefined = error?.error;
        setFailure(why === "busy" || why === "rate_limited" ? why : "unavailable");
      }
    } catch (error) {
      // The account is there. Whoever typed the password can sign in with it.
      if (error === "storage") return refresh(true);
      setFailure("unavailable");
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => void submit(event)}
      className="surface-card flex flex-col gap-4 rounded-xl p-4"
    >
      <AccountFields {...{ fields: linked ? accountFields : fields, failure, pending }} />
      {failure === "cookies" && (
        <p role="alert" className="text-destructive">
          Your setup code wasn’t sent. {cookieHelp}
        </p>
      )}
      {(failure === "busy" || failure === "rate_limited") && (
        <p role="alert" className="text-destructive">
          {heldUp[failure]}
        </p>
      )}
      {failure === "unavailable" && (
        <p role="alert" className="text-destructive">
          Could not confirm the setup. Check your connection and try again.
        </p>
      )}
      <Button type="submit" className="max-sm:h-11" disabled={pending} focusableWhenDisabled>
        {pending ? "Creating…" : "Create account"}
      </Button>
    </form>
  );
}
