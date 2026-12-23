import { Input } from "@base-ui/react/input";
import type { ReactNode } from "react";

import { emailHelp } from "@/components/field";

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
    hint: "Use 15 to 256 characters.",
    error: "Use 15 to 256 characters. Avoid common passwords, your username and repeated patterns.",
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
        Run <code>just setup-code</code> on the server. The code lasts 10 minutes.
      </>
    ),
    error: "This code is invalid or expired. Use the latest code or request a new one.",
  },
  ...accountFields,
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
          required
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
