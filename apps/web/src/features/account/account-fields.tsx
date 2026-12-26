import { Input } from "@base-ui/react/input";
import type { ReactNode } from "react";

import { emailHelp, passwordHelp, passwordHint } from "@/components/field";
import { focusField } from "@/components/landing";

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
    name: "email",
    label: "Email address",
    type: "email",
    autoComplete: "email",
    hint: "",
    error: emailHelp,
  },
  {
    name: "password",
    label: "Password",
    type: "password",
    autoComplete: "new-password",
    hint: passwordHint,
    error: passwordHelp,
  },
] as const;

export const fields = [
  {
    name: "code",
    label: "Setup code",
    type: "password",
    autoComplete: "one-time-code",
    hint: (
      <>
        Run <code>snowblocks server setup-code</code> on the machine that runs Snowblocks to get
        one.
      </>
    ),
    error:
      "This code is wrong, or older than 30 minutes. Get a new one with “snowblocks server setup-code”.",
  },
  ...accountFields,
] as const;

/** The fields of a page of its own, which begins at the first one. */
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
  return fields.map(({ name, label, type, autoComplete, hint, error }, index) => {
    const invalid = failure === `invalid_${name}`;
    const help = invalid ? error : hint;
    return (
      <div className="flex flex-col gap-(--space-1-5)" key={name}>
        <label htmlFor={name} className="font-medium">
          {label}
        </label>
        <Input
          id={name}
          name={name}
          ref={index ? undefined : focusField}
          type={type}
          autoComplete={autoComplete}
          required
          spellCheck={false}
          autoCapitalize="none"
          readOnly={pending}
          aria-invalid={invalid}
          aria-describedby={help ? name + "-help" : undefined}
          className="surface-field h-11 min-w-0 rounded-lg px-2.5 outline-offset-1 focus-visible:outline-2 aria-invalid:border-destructive sm:h-(--ctl-lg)"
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
