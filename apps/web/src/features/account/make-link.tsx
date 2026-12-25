import type { components, SnowblocksApiClient } from "@snowblocks/api-client";
import { useRef, useState, type SubmitEvent } from "react";

import { Field, heldUp, Whose } from "@/components/field";
import { More } from "@/components/more";
import { called } from "@/components/person";
import {
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { ask, privateRequest, type Problem } from "@/lib/api";
import { useHandOn } from "@/lib/focus";
import { drawSecret } from "@/lib/invitation";
import { useOpenForm } from "@/sync/unsaved";

type Account = components["schemas"]["Account"];
export type AccountsProps = {
  client: SnowblocksApiClient;
  actor: components["schemas"]["AccountContext"];
  /** Of the administrator who looks at this. */
  username: string;
  /** The session ended. */
  signedOut: () => void;
  /** This person's own access may have changed. */
  recheck: () => void;
  /** On the first page, for an administrator without a workspace and so without Settings. */
  landing?: boolean;
};

/** Goes away once there is nothing to cancel, so it hands on the keyboard. */
export function CancelLink({
  account,
  busy,
  cancel,
  leave,
}: {
  account: Account;
  busy: boolean;
  cancel: () => void;
  leave: () => void;
}) {
  const part = useRef<HTMLSpanElement>(null);
  useHandOn(part, leave);
  return (
    <span ref={part} className="contents">
      <Button
        size="sm"
        variant="ghost"
        className="max-sm:h-11 max-sm:flex-1"
        aria-label={`Cancel link for ${called(account)}`}
        disabled={busy}
        focusableWhenDisabled
        onClick={cancel}
      >
        Cancel link
      </Button>
    </span>
  );
}

export function MakeLink({
  client,
  actor,
  username,
  account,
  replaces,
  signedOut,
  recheck,
  made,
  pending,
  setPending,
}: Pick<AccountsProps, "client" | "actor" | "username" | "signedOut" | "recheck"> & {
  account: Account;
  replaces: boolean;
  pending: boolean;
  setPending: (pending: boolean) => void;
  made: (secret: string, id: string) => Promise<void>;
}) {
  useOpenForm(true);
  const [problem, setProblem] = useState<Problem>();
  /** Asking again after a lost answer gets the same link. */
  const secret = useRef(drawSecret());
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const field = event.currentTarget.elements.namedItem("current") as HTMLInputElement;
    if (!field.value) return field.focus();
    setPending(true);
    setProblem(undefined);
    let id: string | undefined;
    const refused = await ask(async () => {
      const answer = await client.POST("/api/accounts/reset", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        body: {
          ...{ actor, account_id: account.account_id },
          ...{ password: field.value, secret: secret.current },
        },
      });
      id = answer.data?.link_id;
      return answer;
    }, signedOut);
    if (!refused && id) return made(secret.current, id);
    if (refused === "forbidden") recheck();
    // Something ended that link meanwhile, so the next one is another.
    if (refused === "access_changed") secret.current = drawSecret();
    setPending(false);
    setProblem(refused ?? "unknown");
    if (refused === "wrong_password") field.select();
  }
  return (
    <form method="post" noValidate className="contents" onSubmit={(event) => void submit(event)}>
      <AlertDialogTitle>Make a link for {called(account)}?</AlertDialogTitle>
      <AlertDialogDescription className="wrap-anywhere">
        They can set a new password with it within 24 hours.
        {replaces && " The earlier link stops working at once."}{" "}
        <More label="Who sees this">
          They see that you made the link. Once it’s used, the Owner and Admins of their workspaces
          see that too.
        </More>
      </AlertDialogDescription>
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
          {heldUp[problem] ??
            (problem === "forbidden"
              ? "You can no longer make a link for this account."
              : problem === "access_changed"
                ? "Something changed meanwhile. Try again."
                : "Could not confirm the link. Try again. It isn’t made twice.")}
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
          {pending ? "Making…" : "Make link"}
        </Button>
      </div>
    </form>
  );
}
