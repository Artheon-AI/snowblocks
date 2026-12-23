import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useState, type SubmitEvent } from "react";

import { heldUp } from "@/components/field";
import { Button } from "@/components/ui/button";
import { AccountFields, fields } from "@/features/account/account-fields";
import { acceptsSecureCookies, cookieHelp } from "@/lib/session-cookie";

type Failure = components["schemas"]["ClaimError"]["error"];

export function ClaimForm({
  client,
  instanceId,
  refresh,
}: {
  client: SnowblocksApiClient;
  instanceId: string;
  refresh: (issued: boolean) => void;
}) {
  const [failure, setFailure] = useState<Failure | "cookies" | "rate_limited">();
  const [pending, setPending] = useState(false);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!acceptsSecureCookies()) {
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
      const { response, error } = await client.POST("/api/claim", {
        cache: "no-store",
        redirect: "error",
        mode: "same-origin",
        signal: AbortSignal.timeout(15000),
        body: {
          instance_id: instanceId,
          code: value("code"),
          username: value("username"),
          email: value("email"),
          password: value("password"),
        },
      });
      if (response.status === 204 || response.status === 409) {
        form.reset();
        refresh(response.status === 204);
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
    } catch {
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
      <div className="flex flex-col gap-1">
        <h2 className="type-title text-lg">Create an administrator</h2>
        <p className="text-text-2">Your account will manage this instance.</p>
      </div>
      <AccountFields {...{ fields, failure, pending }} />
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
          Could not confirm setup. Check your connection and select Retry to check the instance.
        </p>
      )}
      <Button type="submit" className="max-sm:h-11" disabled={pending} focusableWhenDisabled>
        {pending ? "Creating administrator…" : "Create administrator"}
      </Button>
    </form>
  );
}
