import type { components, SnowblocksApiClient } from "@snowblocks/api-client";
import { useRef, useState, type ReactNode, type SubmitEvent } from "react";

import { emailHelp, Field, heldUp, passwordHelp, passwordHint, Whose } from "@/components/field";
import {
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { ask, privateRequest, type Problem } from "@/lib/api";
import { drawSecret } from "@/lib/invitation";
import { useOpenForm } from "@/sync/unsaved";

type Actor = components["schemas"]["AccountContext"];

type QuestionProps = {
  client: SnowblocksApiClient;
  actor: Actor;
  username: string;
  pending: boolean;
  setPending: (pending: boolean) => void;
  signedOut: () => void;
  done: (text: string) => Promise<void>;
};

/** Needs the current password, so an open screen is not enough. */
function Question({
  title,
  text,
  username,
  pending,
  doing,
  problem,
  shown,
  children,
  onChange,
  onSubmit,
}: Pick<QuestionProps, "username" | "pending"> & {
  title: string;
  text: string;
  /** What the button says meanwhile. */
  doing: string;
  /** What went wrong, unless a field says it. */
  problem: Problem | undefined;
  shown: Problem[];
  children: ReactNode;
  onChange?: () => void;
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
}) {
  useOpenForm(true);
  return (
    <form method="post" noValidate className="contents" onChange={onChange} onSubmit={onSubmit}>
      <AlertDialogTitle>{title}</AlertDialogTitle>
      <AlertDialogDescription>{text}</AlertDialogDescription>
      <Whose username={username} />
      <div className="my-1 flex flex-col gap-3">{children}</div>
      {problem && !shown.includes(problem) && (
        <p role="alert" className="text-pretty text-destructive">
          {heldUp[problem] ??
            (problem === "too_many_today"
              ? "You tried too many addresses today. Try again tomorrow."
              : "Could not confirm the change. Try again with the same entries. It isn’t made twice.")}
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
          {pending ? doing : title.replace("your ", "")}
        </Button>
      </div>
    </form>
  );
}

function CurrentPassword({ problem, pending }: { problem: Problem | undefined; pending: boolean }) {
  return (
    <Field
      label="Current password"
      name="current"
      type="password"
      autoComplete="current-password"
      readOnly={pending}
      error={problem === "wrong_password" && "This isn’t your current password."}
    />
  );
}

const inputOf = (event: SubmitEvent<HTMLFormElement>, name: string) =>
  event.currentTarget.elements.namedItem(name) as HTMLInputElement;

export function ChangePassword(props: QuestionProps) {
  const { client, actor, signedOut, done, pending, setPending } = props;
  const [problem, setProblem] = useState<Problem>();
  /** Drawn once for what is in the form, so that sending the same again is known as that. */
  const form = useRef<string>(undefined);
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const [current, next] = [inputOf(event, "current"), inputOf(event, "password")];
    if (!current.value) return current.focus();
    form.current ??= drawSecret();
    setPending(true);
    setProblem(undefined);
    const refused = await ask(
      () =>
        client.POST("/api/account/password", {
          ...privateRequest,
          signal: AbortSignal.timeout(15000),
          body: {
            ...{ actor, current: current.value, password: next.value },
            form: form.current!,
          },
        }),
      signedOut,
    );
    if (!refused) return done("Your password is changed. You are signed out everywhere else.");
    setPending(false);
    setProblem(refused);
    if (refused === "wrong_password") current.select();
    if (refused === "invalid_password") next.select();
  }
  return (
    <Question
      {...{ ...props, problem }}
      title="Change your password"
      text="Every other browser and app signed in as you is signed out at once. Changes that aren’t saved there yet are lost."
      doing="Changing…"
      shown={["wrong_password", "invalid_password"]}
      onChange={() => (form.current = undefined)}
      onSubmit={(event) => void submit(event)}
    >
      <CurrentPassword {...{ problem, pending }} />
      <Field
        label="New password"
        name="password"
        type="password"
        autoComplete="new-password"
        readOnly={pending}
        hint={passwordHint}
        error={problem === "invalid_password" && passwordHelp}
      />
    </Question>
  );
}

export function ChangeEmail(props: QuestionProps) {
  const { client, actor, signedOut, done, pending, setPending } = props;
  const [problem, setProblem] = useState<Problem>();
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const [email, current] = [inputOf(event, "email"), inputOf(event, "current")];
    for (const field of [email, current]) if (!field.value) return field.focus();
    setPending(true);
    setProblem(undefined);
    const refused = await ask(
      () =>
        client.POST("/api/account/email", {
          ...privateRequest,
          signal: AbortSignal.timeout(15000),
          body: { actor, email: email.value, password: current.value },
        }),
      signedOut,
    );
    if (!refused) return done("Your email address is changed.");
    setPending(false);
    setProblem(refused);
    if (refused === "wrong_password") current.select();
    if (refused === "invalid_email" || refused === "email_taken") email.select();
  }
  return (
    <Question
      {...{ ...props, problem }}
      title="Change your email address"
      text="You can sign in with the new one, and no longer with the old one."
      doing="Changing…"
      shown={["wrong_password", "invalid_email", "email_taken"]}
      onSubmit={(event) => void submit(event)}
    >
      <Field
        label="New email address"
        name="email"
        type="email"
        autoComplete="email"
        readOnly={pending}
        error={
          (problem === "invalid_email" && emailHelp) ||
          (problem === "email_taken" && "Someone here has this email address. Use another.")
        }
      />
      <CurrentPassword {...{ problem, pending }} />
    </Question>
  );
}
