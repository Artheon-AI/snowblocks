// PROTOTYPE ONLY. Shared invite fields used by the invite dialog and onboarding.
import { useId } from "react";

import type { Instance } from "../data";
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { Pick } from "./settings-parts";

export const INVITE_ROLES = [
  { value: "admin", label: "Admin" },
  { value: "member", label: "Member" },
];

/** Who to invite and as what. One address in setup, several in the invite dialog. */
export function InviteFields({
  emails,
  onEmails,
  role,
  onRole,
  instance,
  workspaceName,
  several = false,
  invalid = false,
}: {
  emails: string;
  onEmails: (value: string) => void;
  role: string;
  onRole: (value: string) => void;
  instance: Instance;
  workspaceName: string;
  several?: boolean;
  invalid?: boolean;
}) {
  const id = useId();
  return (
    <FieldGroup>
      <Field {...(invalid ? { "data-invalid": true } : {})}>
        <FieldLabel htmlFor={`${id}-emails`}>{several ? "Email addresses" : "Email"}</FieldLabel>
        {several ? (
          <Textarea
            id={`${id}-emails`}
            rows={3}
            placeholder={"jonas@tidewater.example, priya@tidewater.example"}
            value={emails}
            onChange={(event) => onEmails(event.target.value)}
            aria-invalid={invalid}
          />
        ) : (
          <Input
            id={`${id}-emails`}
            type="email"
            placeholder="jonas@tidewater.example"
            autoComplete="off"
            value={emails}
            onChange={(event) => onEmails(event.target.value)}
            aria-invalid={invalid}
          />
        )}
        <FieldDescription>
          {invalid
            ? "Add at least one email address."
            : several
              ? "Separate addresses with commas or new lines."
              : `They get a user account on ${instance.host} and join ${workspaceName || "the workspace"}.`}
        </FieldDescription>
      </Field>
      <Field orientation="horizontal" className="gap-4">
        <FieldContent>
          <FieldLabel htmlFor={`${id}-role`}>Role</FieldLabel>
          <FieldDescription>
            {role === "admin"
              ? "Admins manage members, blocks and connections."
              : "Members work in the blocks. They cannot change the workspace."}
          </FieldDescription>
        </FieldContent>
        <Pick id={`${id}-role`} value={role} onChange={onRole} options={INVITE_ROLES} />
      </Field>
    </FieldGroup>
  );
}
