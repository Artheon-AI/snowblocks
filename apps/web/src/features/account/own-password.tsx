import { useState, type ReactNode, type SubmitEvent } from "react";

import { Field, heldUp, Whose } from "@/components/field";
import {
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { Problem } from "@/lib/api";
import { useOpenForm } from "@/sync/unsaved";

/** What an administrator confirms with their own password. It stays until its answer is known. */
export function OwnPassword({
  title,
  children,
  username,
  action,
  doing,
  problems,
  unknown,
  pending,
  setPending,
  send,
}: {
  title: string;
  children: ReactNode;
  /** Of the administrator. */
  username: string;
  action: string;
  /** The same while it is under way. */
  doing: string;
  /** What to say when the instance refuses it. */
  problems: Partial<Record<Problem, string>>;
  /** What to say when nobody knows whether it happened. */
  unknown: string;
  pending: boolean;
  setPending: (pending: boolean) => void;
  /** Says what went wrong. Otherwise the question is over. */
  send: (password: string) => Promise<Problem | undefined>;
}) {
  useOpenForm(true);
  const [problem, setProblem] = useState<Problem>();
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const field = event.currentTarget.elements.namedItem("current") as HTMLInputElement;
    if (!field.value) return field.focus();
    setPending(true);
    setProblem(undefined);
    const refused = await send(field.value);
    setPending(false);
    if (!refused) return;
    setProblem(refused);
    if (refused === "wrong_password") field.select();
  }
  return (
    <form method="post" noValidate className="contents" onSubmit={(event) => void submit(event)}>
      <AlertDialogTitle className="wrap-anywhere">{title}</AlertDialogTitle>
      <AlertDialogDescription className="wrap-anywhere">{children}</AlertDialogDescription>
      <Whose username={username} />
      <div className="my-1">
        <Field
          label="Your own password"
          name="current"
          type="password"
          autoComplete="current-password"
          readOnly={pending}
          error={problem === "wrong_password" && "This isn’t your current password."}
        />
      </div>
      {problem && problem !== "wrong_password" && (
        <p role="alert" className="text-pretty text-destructive">
          {heldUp[problem] ?? problems[problem] ?? unknown}
        </p>
      )}
      <div className="mt-2 flex justify-end gap-2">
        <AlertDialogCancel
          disabled={pending}
          render={<Button variant="outline" className="max-sm:h-11 max-sm:flex-1" />}
        >
          Cancel
        </AlertDialogCancel>
        <Button
          type="submit"
          className="max-sm:h-11 max-sm:flex-1"
          disabled={pending}
          focusableWhenDisabled
        >
          {pending ? doing : action}
        </Button>
      </div>
    </form>
  );
}
