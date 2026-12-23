import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ReactNode, type SubmitEvent } from "react";

import { privateRequest, SessionSettings } from "@/components/account";
import { LaunchFailure, useLaunch } from "@/components/desktop/outside";
import { Field, heldUp, passwordHelp, passwordHint, Whose } from "@/components/field";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { day } from "@/lib/dates";
import { host, useDesktop } from "@/lib/desktop";
import { drawSecret } from "@/lib/invitation";
import { knownRefusal } from "@/lib/refusal";
import { useOpenForm } from "@/lib/unsaved";
import { useWhileShown } from "@/lib/while-shown";

type Details = components["schemas"]["AccountDetails"];
type Problem = components["schemas"]["Failure"]["error"] | "unknown";
type Actor = components["schemas"]["AccountContext"];
type Answer = { error?: { error: Problem }; response: Response };

/** Send one change. Says nothing if it happened, and otherwise what is known about why not. */
export async function ask(request: () => Promise<Answer>, signedOut: () => void) {
  let answer: Answer;
  try {
    answer = await request();
  } catch {
    // Nobody answered. The change may have been saved.
    return "unknown" as const;
  }
  if (answer.response.ok) return undefined;
  if (answer.response.status === 401) signedOut();
  return knownRefusal(answer) ?? "unknown";
}

const happened: Record<
  components["schemas"]["Happened"],
  (by: string | null | undefined) => string
> = {
  password_changed: () => "You changed your password",
  password_reset: (by) => `A new password was set with a link from ${by ?? "an administrator"}`,
  password_recovered: () => "Your password was replaced on the computer that runs Snowblocks",
  link_made: (by) => `${by ?? "An administrator"} made a link to set a new password`,
  link_cancelled: (by) => `${by ?? "An administrator"} cancelled a link to set a new password`,
};

/** Everything someone can do about their own account. */
export function AccountSettings({
  client,
  actor,
  username,
  changed,
  refresh,
}: {
  client: SnowblocksApiClient;
  actor: Actor;
  username: string;
  /** This device was signed out. */
  changed: () => void;
  /** The session here is not what it was. */
  refresh: () => void;
}) {
  const desktop = useDesktop();
  const cache = useQueryClient();
  const whileShown = useWhileShown();
  const [asking, setAsking] = useState(false);
  /** A question stays until its answer is known. */
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<Element>(null);
  const details = useQuery<Details>({
    queryKey: ["account", actor],
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
    queryFn: async ({ signal }) => {
      const { response, data } = await client.POST("/api/account", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        body: actor,
      });
      if (response.status === 401 && !signal.aborted) whileShown(refresh);
      if (!data) throw new Error("Account unavailable");
      return data;
    },
  });
  const { data } = details;
  const signedOut = () => whileShown(refresh);
  const done = async () => {
    setNotice("Your password is changed. You are signed out everywhere else.");
    // The other sessions may be over, so the list of them is not what it was.
    await Promise.all([details.refetch(), cache.refetchQueries({ queryKey: ["sessions", actor] })]);
    setPending(false);
    setAsking(false);
  };
  return (
    <section aria-labelledby="you" className="flex flex-col gap-3">
      <h2 ref={heading} tabIndex={-1} className="type-title w-fit text-lg outline-none" id="you">
        You
      </h2>
      <div className="surface-card rounded-xl px-4">
        <div className="divide-y divide-hair">
          {desktop ? (
            <InBrowser connection={desktop.connection?.id} />
          ) : (
            <Row
              title="Password"
              text="Changing it signs you out everywhere else."
              actions={
                <Button
                  variant="outline"
                  className="max-sm:h-11 max-sm:flex-1"
                  aria-label="Change password"
                  onClick={() => {
                    opener.current = document.activeElement;
                    setNotice("");
                    setAsking(true);
                  }}
                >
                  Change
                </Button>
              }
            />
          )}
          {details.isError && (
            <div className="flex flex-wrap items-center justify-between gap-2 py-3">
              <p role="alert">
                {data
                  ? "Could not check for recent changes. This may be out of date."
                  : "Could not load recent changes."}
              </p>
              <Button
                variant="outline"
                className="max-sm:h-11"
                disabled={details.isFetching}
                focusableWhenDisabled
                onClick={() => {
                  heading.current?.focus();
                  void details.refetch();
                }}
              >
                Retry
              </Button>
            </div>
          )}
        </div>
        {/* Always there, so that a screen reader announces what appears in it. */}
        <div role="status">
          {notice && (
            <p className="border-t border-hair py-3 text-pretty wrap-anywhere">{notice}</p>
          )}
        </div>
      </div>
      <SessionSettings {...{ client, actor, changed, refresh }} />
      {data && data.events.length > 0 && (
        <section aria-labelledby="changes" className="surface-card rounded-xl px-4 pb-3">
          <h3 id="changes" className="py-3 font-medium">
            Recent changes
          </h3>
          <ul className="flex flex-col gap-2.5">
            {data.events.map(({ what, by, at, times }) => (
              <li key={what + at}>
                <p className="text-pretty wrap-anywhere">
                  {happened[what](by)}
                  {times > 1 && `, ${times} times that day`}
                </p>
                <p className="text-xs text-text-2">{day(at)}</p>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-pretty text-text-2">
            If one of these wasn’t you, change your password and ask an administrator of this
            instance.
          </p>
        </section>
      )}
      <AlertDialog
        open={!!asking}
        onOpenChange={(open) => {
          if (!open && !pending) setAsking(false);
        }}
      >
        {asking && (
          <AlertDialogContent
            finalFocus={() =>
              opener.current?.isConnected ? (opener.current as HTMLElement) : heading.current
            }
          >
            <ChangePassword
              {...{
                client,
                actor,
                username,
                signedOut,
                done,
                pending,
                setPending,
              }}
            />
          </AlertDialogContent>
        )}
      </AlertDialog>
    </section>
  );
}

function Row({ title, text, actions }: { title: string; text: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3">
      <div className="min-w-0 flex-1 basis-52">
        <h3 className="font-medium">{title}</h3>
        <div className="text-pretty wrap-anywhere text-text-2">{text}</div>
      </div>
      {actions && <div className="flex gap-2 max-sm:w-full">{actions}</div>}
    </div>
  );
}

/** Passwords belong in the system browser, so this app never shows a field for one. */
function InBrowser({ connection }: { connection: string | undefined }) {
  const { failure, launch } = useLaunch();
  return (
    <Row
      title="Password"
      text={
        <>
          Change it in your browser, under Settings and You. A new password also signs out this app,
          and changes that aren’t saved yet are lost.
          <LaunchFailure error={failure} />
        </>
      }
      actions={
        connection && (
          <Button variant="outline" onClick={() => launch(() => host.openInstance(connection))}>
            Open in browser
          </Button>
        )
      }
    />
  );
}

/** Needs the current password, so an open screen is not enough. */
function ChangePassword({
  client,
  actor,
  username,
  signedOut,
  done,
  pending,
  setPending,
}: {
  pending: boolean;
  setPending: (pending: boolean) => void;
  client: SnowblocksApiClient;
  actor: Actor;
  username: string;
  signedOut: () => void;
  done: () => Promise<void>;
}) {
  useOpenForm(true);
  const [problem, setProblem] = useState<Problem>();
  /** Drawn once for what is in the form, so that sending the same again is known as that. */
  const form = useRef<string>(undefined);
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const field = (name: string) =>
      event.currentTarget.elements.namedItem(name) as HTMLInputElement;
    const [current, next] = [field("current"), field("password")];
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
    if (!refused) return done();
    setPending(false);
    setProblem(refused);
    if (refused === "wrong_password") current.select();
    if (refused === "invalid_password") next.select();
  }
  return (
    <form
      method="post"
      noValidate
      className="contents"
      onChange={() => (form.current = undefined)}
      onSubmit={(event) => void submit(event)}
    >
      <AlertDialogTitle>Change your password</AlertDialogTitle>
      <AlertDialogDescription>
        Every other browser and app signed in as you is signed out at once. Changes that aren’t
        saved there yet are lost.
      </AlertDialogDescription>
      <Whose username={username} />
      <div className="my-1 flex flex-col gap-3">
        <Field
          label="Current password"
          name="current"
          type="password"
          autoComplete="current-password"
          readOnly={pending}
          error={problem === "wrong_password" && "This isn’t your current password."}
        />
        <Field
          label="New password"
          name="password"
          type="password"
          autoComplete="new-password"
          readOnly={pending}
          hint={passwordHint}
          error={problem === "invalid_password" && passwordHelp}
        />
      </div>
      {problem && problem !== "wrong_password" && problem !== "invalid_password" && (
        <p role="alert" className="text-pretty text-destructive">
          {heldUp[problem] ??
            "Could not confirm the change. Try again with the same passwords. It isn’t made twice."}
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
          {pending ? "Changing…" : "Change password"}
        </Button>
      </div>
    </form>
  );
}
