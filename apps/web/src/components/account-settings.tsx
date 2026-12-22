import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ReactNode, type SubmitEvent } from "react";

import { privateRequest, SessionSettings } from "@/components/account";
import { LaunchFailure, useLaunch } from "@/components/desktop/outside";
import { Field, heldUp, passwordHelp, passwordHint, Whose } from "@/components/field";
import { DeliveryText, failures, waits } from "@/components/invitations";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { day, time } from "@/lib/dates";
import { host, useDesktop } from "@/lib/desktop";
import { useHandOn } from "@/lib/focus";
import { drawSecret } from "@/lib/invitation";
import { useOpenForm } from "@/lib/unsaved";
import { useWhileShown } from "@/lib/while-shown";

type Details = components["schemas"]["AccountDetails"];
type Waiting = components["schemas"]["WaitingAddress"];
type Problem = components["schemas"]["Failure"]["error"] | "unknown";
type Actor = components["schemas"]["AccountContext"];
type Answer = { error?: { error: Problem }; response: Response };
type Asking = "password" | "address" | "remove";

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
  // Only the instance gives a reason. Something in front of it may have answered.
  return answer.response.status < 500 ? (answer.error?.error ?? "unknown") : "unknown";
}

const happened: Record<
  components["schemas"]["Happened"],
  (by: string | null | undefined) => string
> = {
  password_changed: () => "You changed your password",
  password_reset: (by) => `A new password was set with a link${by ? ` from ${by}` : ""}`,
  password_recovered: () => "Your password was replaced on the computer that runs Snowblocks",
  link_sent: () => "Someone asked for a link by email to set a new password",
  link_made: (by) => `${by ?? "An administrator"} made a link to set a new password`,
  link_cancelled: (by) => `${by ?? "An administrator"} cancelled a link to set a new password`,
  email_confirmed: () => "You confirmed an email address",
  email_removed: () => "Your email address was removed",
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
  const [asking, setAsking] = useState<Asking>();
  /** A question stays until its answer is known. */
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  /** The last code they typed is worth nothing any more, and its form is gone. */
  const [codeOver, setCodeOver] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<Element>(null);
  const details = useQuery<Details>({
    queryKey: ["account", actor],
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: true,
    refetchInterval: ({ state: { data } }) =>
      data?.waiting && ["queued", "sending"].includes(data.waiting.state) ? 2000 : 30000,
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
  const open = (what: Asking) => {
    opener.current = document.activeElement;
    setNotice("");
    setCodeOver(false);
    setAsking(what);
  };
  const done = async (text: string) => {
    setNotice(text);
    // The other sessions may be over, so the list of them is not what it was.
    await Promise.all([details.refetch(), cache.refetchQueries({ queryKey: ["sessions", actor] })]);
    setPending(false);
    setAsking(undefined);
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
                  onClick={() => open("password")}
                >
                  Change
                </Button>
              }
            />
          )}
          {data ? (
            <Email
              {...{ client, actor, open, signedOut, setNotice, setCodeOver }}
              details={data}
              here={!desktop}
              leave={() => heading.current?.focus()}
              reload={() => details.refetch()}
            />
          ) : details.isPending ? (
            <div className="flex min-h-14 items-center">
              <p role="status" className="sr-only">
                Loading your account…
              </p>
              <span aria-hidden className="skeleton h-3 w-40 rounded-xs" />
            </div>
          ) : null}
          {details.isError && (
            <div className="flex flex-wrap items-center justify-between gap-2 py-3">
              <p role="alert">
                {data
                  ? "Could not check your account. This may be out of date."
                  : "Could not load your account."}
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
          {codeOver && data && !data.waiting && (
            <p className="border-t border-hair py-3 text-pretty">
              <DeliveryText text={codeProblem("code_expired")} trouble />
            </p>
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
          if (!open && !pending) setAsking(undefined);
        }}
      >
        {asking && (
          <AlertDialogContent
            finalFocus={() =>
              opener.current?.isConnected ? (opener.current as HTMLElement) : heading.current
            }
          >
            <Question
              key={asking}
              {...{
                client,
                actor,
                username,
                signedOut,
                done,
                pending,
                setPending,
              }}
              act={asking}
              address={data?.waiting?.address ?? data?.email ?? ""}
              confirmed={!!data?.email && data.email_confirmed}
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
      title="Password and email"
      text={
        <>
          Change them in your browser, under Settings and You. A new password also signs out this
          app, and changes that aren’t saved yet are lost.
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

/** What happens with the code, in the words that invitations use. */
function sent({ state, problem, address, next_attempt }: Waiting, canSend: boolean) {
  if (state === "failed" || state === "dropped")
    return {
      text: `No code was sent. ${failures[problem ?? "unreachable"]}`,
      trouble: true,
    };
  if (state === "accepted")
    return {
      text: `Enter the code from the email to ${address}. It works for 30 minutes.`,
    };
  if (state === "unknown")
    return {
      text: "The connection broke while sending, so the code may or may not arrive.",
      trouble: true,
    };
  if (!canSend)
    return { text: "Not sent yet. This instance doesn’t send email now.", trouble: true };
  if (state === "queued" && (problem === "busy" || problem === "unreachable"))
    return {
      text: next_attempt
        ? `${waits[problem]} Trying again at ${time(next_attempt)}.`
        : `No code was sent. ${failures[problem]}`,
      trouble: true,
    };
  return { text: `Sending a code to ${address}…` };
}

function Email({
  client,
  actor,
  details,
  here,
  open,
  signedOut,
  setNotice,
  setCodeOver,
  leave,
  reload,
}: {
  client: SnowblocksApiClient;
  actor: Actor;
  details: Details;
  setCodeOver: (over: boolean) => void;
  /** Whether they can change it here. */
  here: boolean;
  open: (what: Asking) => void;
  signedOut: () => void;
  setNotice: (text: string) => void;
  leave: () => void;
  reload: () => Promise<unknown>;
}) {
  const { email, email_confirmed: confirmed, waiting, sending } = details;
  const without =
    "Without a confirmed address, you need an administrator if you forget your password. If you are one, you need the computer that runs Snowblocks.";
  const text = email ? (
    <>
      <p className="text-foreground">{email}</p>
      <p>
        {confirmed
          ? "Confirmed. If you forget your password, we send a link here."
          : `Not confirmed yet, so no link goes here. ${without}`}
      </p>
    </>
  ) : (
    <p>{`None. ${without}`}</p>
  );
  const button = "max-sm:h-11 max-sm:flex-1";
  return (
    <>
      <Row
        title="Email"
        text={
          <>
            {text}
            {sending !== "on" && (
              <p>
                {sending === "wrong"
                  ? "Email is set up wrong on this instance, so it can’t send a link or a code now."
                  : "This instance doesn’t send email, so it can’t send a link or a code."}
              </p>
            )}
          </>
        }
        actions={
          here && (
            <>
              {sending === "on" && !waiting && (
                <Button
                  variant="outline"
                  className={button}
                  aria-label={
                    !email
                      ? "Add email address"
                      : confirmed
                        ? "Change email address"
                        : "Confirm email address"
                  }
                  onClick={() => open("address")}
                >
                  {!email ? "Add" : confirmed ? "Change" : "Confirm"}
                </Button>
              )}
              {email && (
                <Button
                  variant="ghost"
                  className={button}
                  aria-label="Remove email address"
                  onClick={() => open("remove")}
                >
                  Remove
                </Button>
              )}
            </>
          )
        }
      />
      {here && waiting && (
        <Code
          key={waiting.code_id}
          {...{ client, actor, waiting, signedOut, leave, setNotice, setCodeOver, reload }}
          again={sending === "on" ? () => open("address") : undefined}
        />
      )}
    </>
  );
}

function Code({
  client,
  actor,
  waiting,
  again,
  signedOut,
  leave,
  setNotice,
  setCodeOver,
  reload,
}: {
  client: SnowblocksApiClient;
  actor: Actor;
  waiting: Waiting;
  setCodeOver: (over: boolean) => void;
  again: (() => void) | undefined;
  signedOut: () => void;
  leave: () => void;
  setNotice: (text: string) => void;
  reload: () => Promise<unknown>;
}) {
  const part = useRef<HTMLFormElement>(null);
  useHandOn(part, leave);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const field = event.currentTarget.elements.namedItem("code") as HTMLInputElement;
    const code = field.value.replace(/\D/g, "");
    if (!code) return field.focus();
    setPending(true);
    setProblem(undefined);
    const refused = await ask(
      () =>
        client.POST("/api/account/email/confirm", {
          ...privateRequest,
          signal: AbortSignal.timeout(15000),
          body: { actor, code },
        }),
      signedOut,
    );
    if (!refused) setNotice(`${waiting.address} is confirmed.`);
    else field.select();
    setCodeOver(refused === "code_expired");
    setProblem(refused);
    await reload();
    setPending(false);
  }
  const { text, trouble = false } = sent(waiting, !!again);
  return (
    <form
      ref={part}
      noValidate
      aria-label="Confirm email address"
      className="flex flex-col gap-2 py-3"
      onSubmit={(event) => void submit(event)}
    >
      <p role="status" className="text-pretty wrap-anywhere">
        <DeliveryText {...{ text, trouble }} />
      </p>
      <Field
        label={`Code for ${waiting.address}`}
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        readOnly={pending}
        error={problem && codeProblem(problem)}
      />
      <div className="flex gap-2">
        <Button
          type="submit"
          className="max-sm:h-11 max-sm:flex-1"
          disabled={pending}
          focusableWhenDisabled
        >
          {pending ? "Checking…" : "Confirm"}
        </Button>
        {again && (
          <Button
            variant="outline"
            className="max-sm:h-11 max-sm:flex-1"
            disabled={pending}
            focusableWhenDisabled
            onClick={again}
          >
            New code
          </Button>
        )}
      </div>
    </form>
  );
}
function codeProblem(problem: Problem) {
  if (problem === "invalid_code") return "This isn’t the code. Use the one from the latest email.";
  if (problem === "code_expired") return "This code expired or was tried too often. Get a new one.";
  return heldUp[problem] ?? "Could not confirm the address. Try again.";
}

const questions = {
  password: {
    title: "Change your password",
    text: "Every other browser and app signed in as you is signed out at once. Changes that aren’t saved there yet are lost.",
    ...{ confirm: "Change password", doing: "Changing…" },
    done: () => "Your password is changed. You are signed out everywhere else.",
  },
  address: {
    title: "Your email address",
    text: "We send a code there. The address counts once you enter it here.",
    ...{ confirm: "Send code", doing: "Sending…" },
    done: () => "",
  },
  remove: {
    title: "Remove your email address?",
    text: "If you forget your password then, you need an administrator. If you are one, you need the computer that runs Snowblocks.",
    ...{ confirm: "Remove", doing: "Removing…" },
    done: () => "Your email address is removed.",
  },
};

/** Each of these needs the current password, so an open screen is not enough. */
function Question({
  client,
  actor,
  username,
  act,
  address,
  confirmed,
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
  act: Asking;
  /** The address that they have or asked for. */
  address: string;
  confirmed: boolean;
  signedOut: () => void;
  done: (text: string) => Promise<void>;
}) {
  useOpenForm(true);
  const { title, text, confirm, doing, done: after } = questions[act];
  const [problem, setProblem] = useState<Problem>();
  /** Drawn once for what is in the form, so that sending the same again is known as that. */
  const form = useRef<string>(undefined);
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const field = (name: string) =>
      event.currentTarget.elements.namedItem(name) as HTMLInputElement | null;
    const [current, next, email] = [field("current")!, field("password"), field("email")];
    if (!current.value) return current.focus();
    form.current ??= drawSecret();
    setPending(true);
    setProblem(undefined);
    const options = { ...privateRequest, signal: AbortSignal.timeout(15000) };
    const refused = await ask(
      () =>
        next
          ? client.POST("/api/account/password", {
              ...options,
              body: {
                ...{ actor, current: current.value, password: next.value },
                form: form.current!,
              },
            })
          : client.POST("/api/account/email", {
              ...options,
              body: {
                actor,
                password: current.value,
                email: email?.value.trim() ?? null,
              },
            }),
      signedOut,
    );
    if (!refused) return done(after());
    setPending(false);
    setProblem(refused);
    if (refused === "wrong_password") current.select();
    if (refused === "invalid_password") next?.select();
    if (refused === "invalid_email") email?.select();
  }
  const known = ["wrong_password", "invalid_password", "invalid_email"];
  return (
    <form
      method="post"
      noValidate
      className="contents"
      onChange={() => (form.current = undefined)}
      onSubmit={(event) => void submit(event)}
    >
      <AlertDialogTitle>{title}</AlertDialogTitle>
      <AlertDialogDescription>{text}</AlertDialogDescription>
      <Whose username={username} />
      <div className="my-1 flex flex-col gap-3">
        {act === "address" && (
          <Field
            label="Email address"
            name="email"
            type="email"
            autoComplete="email"
            defaultValue={address}
            readOnly={pending}
            hint={
              confirmed && "The address you have now stays until then. It gets a message about it."
            }
            error={
              problem === "invalid_email" && "Enter one email address, such as name@example.com."
            }
          />
        )}
        <Field
          label="Current password"
          name="current"
          type="password"
          autoComplete="current-password"
          readOnly={pending}
          error={problem === "wrong_password" && "This isn’t your current password."}
        />
        {act === "password" && (
          <Field
            label="New password"
            name="password"
            type="password"
            autoComplete="new-password"
            readOnly={pending}
            hint={passwordHint}
            error={problem === "invalid_password" && passwordHelp}
          />
        )}
      </div>
      {problem && !known.includes(problem) && (
        <p role="alert" className="text-pretty text-destructive">
          {refusal(act, problem)}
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
          variant={act === "remove" ? "destructive" : "default"}
          className="max-sm:h-11 max-sm:flex-1"
          disabled={pending}
          focusableWhenDisabled
        >
          {pending ? doing : confirm}
        </Button>
      </div>
    </form>
  );
}
function refusal(act: Asking, problem: Problem) {
  if (heldUp[problem]) return heldUp[problem];
  if (problem === "email_limit") return "You asked for too many codes. Wait a while and try again.";
  if (problem === "email_off") return "This instance doesn’t send email now.";
  if (act === "password")
    return "Could not confirm the change. Try again with the same passwords. It isn’t made twice.";
  return act === "address"
    ? "Could not confirm that a code is on its way. Try again."
    : "Could not confirm that the address was removed. Try again.";
}
