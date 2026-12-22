import { Input } from "@base-ui/react/input";
import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useState, type ReactNode, type SubmitEvent } from "react";

import { acceptsSecureCookies, cookieHelp } from "@/lib/session-cookie";
import { heldUp } from "@/components/field";
import { Button } from "@/components/ui/button";

type Failure = components["schemas"]["ClaimError"]["error"];

/** What an account needs, wherever it is made. */
export const accountFields = [
  {
    name: "username",
    label: "Username",
    type: "text",
    autoComplete: "username",
    hint: "",
    error: "Use 1–64 letters (A–Z), digits, dots, hyphens or underscores.",
  },
  {
    name: "password",
    label: "Password",
    type: "password",
    autoComplete: "new-password",
    hint: "Use 15 to 256 characters.",
    error: "Use 15 to 256 characters. Avoid common passwords, your username and repeated patterns.",
  },
] as const;

const fields = [
  {
    name: "code",
    label: "Setup code",
    type: "password",
    autoComplete: "one-time-code",
    hint: (
      <>
        Run <code>just setup-code</code> on the server. The code lasts 10 minutes.
      </>
    ),
    error: "This code is invalid or expired. Use the latest code or request a new one.",
  },
  ...accountFields,
  {
    name: "email",
    label: "Email (optional)",
    type: "email",
    autoComplete: "email",
    hint: "",
    error: "Enter a valid email address or leave it blank.",
  },
] as const;

export function AccountFields({
  fields,
  failure,
  pending,
}: {
  fields: readonly {
    name: string;
    label: string;
    type: string;
    autoComplete: string;
    hint: ReactNode;
    error: string;
  }[];
  failure: string | undefined;
  pending: boolean;
}) {
  return fields.map(({ name, label, type, autoComplete, hint, error }) => {
    const invalid = failure === `invalid_${name}`;
    const help = invalid ? error : hint;
    return (
      <div className="flex flex-col gap-1.5" key={name}>
        <label htmlFor={name} className="font-medium">
          {label}
        </label>
        <Input
          id={name}
          name={name}
          type={type}
          autoComplete={autoComplete}
          required={name !== "email"}
          spellCheck={false}
          autoCapitalize="none"
          readOnly={pending}
          aria-invalid={invalid}
          aria-describedby={help ? name + "-help" : undefined}
          className="surface-field h-11 min-w-0 rounded-lg px-2.5 outline-offset-1 focus-visible:outline-2 aria-invalid:border-destructive sm:h-9"
        />
        {help && (
          <p
            id={name + "-help"}
            role={invalid ? "alert" : undefined}
            className={invalid ? "text-destructive" : "text-text-2"}
          >
            {help}
          </p>
        )}
      </div>
    );
  });
}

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
          password: value("password"),
          email: value("email"),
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
