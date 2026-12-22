import { Input } from "@base-ui/react/input";
import type { components } from "@snowblocks/api-client";
import { useQuery } from "@tanstack/react-query";
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type RefObject,
  type SubmitEvent,
} from "react";

import { privateRequest } from "@/components/account";
import type { TeamProps } from "@/components/team-settings";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { onlyThisComputer } from "@/lib/address";
import { continueHere, useHandOn } from "@/lib/focus";
import { drawSecret, linkTo } from "@/lib/invitation";
import { roleNames, withArticle } from "@/lib/roles";
import { useWhileShown } from "@/lib/while-shown";

type Invitation = components["schemas"]["Invitation"];
type Role = components["schemas"]["Role"];
type Problem = components["schemas"]["Failure"]["error"] | "unknown";
/**
 * One link someone asked for. Until its outcome is known, trying again repeats it with
 * the same secret, so there is one invitation and the link on screen is the one that works.
 */
type Attempt = {
  operation_id: string;
  secret: string;
  role: Role;
  /** Where the instance sends a link of its own. */
  email?: string;
  replaces?: string;
};
/** An invitation as this page knows it now. The list leaves out those that were replaced. */
type Latest = Omit<Invitation, "state"> & { state: Invitation["state"] | "replaced" };
/** What someone can do with one. `mail` replaces it like `replace`, and sends the new one. */
type Act = "again" | "mail" | "replace" | "revoke";
/** What someone asked for that did not happen, as far as anyone knows. */
type Failed = {
  act: Act | "create";
  /** The invitation as it was then. */
  about?: Invitation | undefined;
  email: boolean;
  problem: Problem;
};
type Asking = { act: Exclude<Act, "again">; invitation: Invitation };

const day = (at: string) =>
  new Date(at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const time = (at: string) => new Date(at).toLocaleTimeString([], { timeStyle: "short" });

/** What can be done with an invitation now. Every control and message goes by this. */
function offers({ state, manageable, email }: Latest, canSend: boolean): Record<Act, boolean> {
  const open = manageable && state !== "replaced";
  const pending = state === "pending";
  const unsent = email?.state === "failed" || email?.state === "unknown";
  // While the server still tries an address, only one that made trouble may be wrong.
  const correctable = unsent || email?.state === "accepted" || !!email?.problem;
  return {
    // An address that was refused stays refused, and what was accepted is not sent twice.
    again: open && canSend && pending && unsent && email.problem !== "address",
    mail:
      open && canSend && !!email?.recipient && (state === "expired" || (pending && correctable)),
    replace: open,
    revoke: open && state !== "expired",
  };
}

/** The invitations of a workspace. Whoever shows them twice reads them once. */
export function useInvitations(
  { client, actor, workspace, signedOut, recheck }: Omit<TeamProps, "operates">,
  enabled = true,
) {
  const whileShown = useWhileShown();
  const { workspace_id, membership_id } = workspace;
  const context = { actor, workspace_id, membership_id };
  return useQuery({
    enabled,
    queryKey: ["invitations", context],
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
    queryFn: async ({ signal }) => {
      const { response, data } = await client.POST("/api/workspaces/{workspace_id}/invitations", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        params: { path: { workspace_id } },
        body: context,
      });
      if (response.status === 401 && !signal.aborted) whileShown(signedOut);
      if (response.status === 403) {
        if (!signal.aborted) whileShown(recheck);
        return null;
      }
      if (!data) throw new Error("Invitations unavailable");
      return data;
    },
  });
}

export function Invitations({ client, actor, workspace, operates, signedOut, recheck }: TeamProps) {
  const whileShown = useWhileShown();
  const { workspace_id, membership_id } = workspace;
  const context = { actor, workspace_id, membership_id };
  const path = { workspace_id };
  const heading = useRef<HTMLHeadingElement>(null);
  const [role, setRole] = useState<Role>("editor");
  const [email, setEmail] = useState("");
  const emailField = useRef<HTMLInputElement>(null);
  /** What is being done, so that only its own button says so. */
  const [pending, setPending] = useState<"link" | "email" | "other">();
  const [failed, setFailed] = useState<Failed>();
  const [asking, setAsking] = useState<Asking>();
  /** The link that was just made. It is nowhere else, and gone with this window. */
  const [made, setMade] = useState<{ invitation: Invitation; link: string }>();
  const unanswered = useRef<Attempt>(undefined);
  /** One operation for each email that failed, however often someone presses. */
  const resending = useRef({ email_id: "", operation_id: "" });
  /** What asked the question. It can be gone when the question is. */
  const opener = useRef<Element>(null);
  /** The question ended with a new link, which takes the keyboard. */
  const renewed = useRef(false);
  const copyButton = useRef<HTMLButtonElement>(null);

  const list = useInvitations({ client, actor, workspace, signedOut, recheck });

  type Answer<T> = { data?: T; error?: { error: Problem }; response: Response };
  /** Send one change, and read what is there now before saying how it went. */
  async function send<T>(
    act: Failed["act"],
    about: Invitation | undefined,
    doing: NonNullable<typeof pending>,
    request: () => Promise<Answer<T>>,
  ) {
    setPending(doing);
    setFailed(undefined);
    let answer: Answer<T> | undefined;
    try {
      answer = await request();
    } catch {
      // Nobody answered. The change may have been saved.
    }
    if (answer?.response.status === 401) whileShown(signedOut);
    if (answer?.response.status === 403) whileShown(recheck);
    await list.refetch();
    setPending(undefined);
    if (answer?.response.ok) return { data: answer.data };
    // Only the instance gives a reason. Something in front of it may have answered.
    const known = answer && answer.response.status < 500 ? answer.error?.error : undefined;
    setFailed({ act, about, email: doing === "email", problem: known ?? "unknown" });
    return { problem: known ?? ("unknown" as const) };
  }
  async function invite(wanted: Role, address?: string, earlier?: Invitation) {
    if (pending || !list.data) return;
    const { join_address } = list.data;
    const replaces = earlier?.invitation_id;
    const last = unanswered.current;
    // A repeated question has the same answer. Another question is a new one.
    if (last?.role !== wanted || last.replaces !== replaces || last.email !== address)
      unanswered.current = {
        ...{ operation_id: crypto.randomUUID(), secret: drawSecret(), role: wanted },
        ...(replaces && { replaces }),
        ...(address !== undefined && { email: address }),
      };
    const attempt = unanswered.current!;
    const { operation_id, secret } = attempt;
    const body = { workspace: context, operation_id, secret, email: address ?? null };
    const options = {
      ...privateRequest,
      signal: AbortSignal.timeout(15000),
      params: { path },
    };
    const doing = address === undefined ? "link" : "email";
    const act = !earlier ? "create" : address === undefined ? "replace" : "mail";
    const { data, problem } = await send<Invitation>(act, earlier, doing, () =>
      replaces
        ? client.POST("/api/workspaces/{workspace_id}/invitations/replace", {
            ...options,
            body: { ...body, invitation_id: replaces },
          })
        : client.POST("/api/workspaces/{workspace_id}/invitations/create", {
            ...options,
            body: { ...body, role: wanted },
          }),
    );
    if (problem !== "unknown") unanswered.current = undefined;
    if (data) {
      setMade({ invitation: data, link: linkTo(join_address, actor.instance_id, secret) });
      if (address !== undefined) setEmail("");
    }
    return problem;
  }
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if ((await invite(chosen, email.trim())) === "invalid_email") emailField.current?.focus();
  }
  async function sendAgain(invitation: Invitation) {
    const { invitation_id, email: last } = invitation;
    if (pending || !last) return;
    const { email_id } = last;
    if (resending.current.email_id !== email_id)
      resending.current = { email_id, operation_id: crypto.randomUUID() };
    const { operation_id } = resending.current;
    await send("again", invitation, "other", () =>
      client.POST("/api/workspaces/{workspace_id}/invitations/resend", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        params: { path },
        body: { workspace: context, operation_id, invitation_id, email_id },
      }),
    );
  }
  async function confirm(address?: string) {
    if (!asking || pending) return;
    const { act, invitation } = asking;
    const { invitation_id } = invitation;
    const problem =
      act !== "revoke"
        ? await invite(invitation.role, address, invitation)
        : (
            await send(act, invitation, "other", () =>
              client.POST("/api/workspaces/{workspace_id}/invitations/revoke", {
                ...privateRequest,
                signal: AbortSignal.timeout(15000),
                params: { path },
                body: { workspace: context, invitation_id },
              }),
            )
          ).problem;
    // They can ask again in the same place, or correct what they typed there.
    if (problem === "unknown" || problem === "invalid_email") return problem;
    renewed.current = act !== "revoke" && !problem;
    setAsking(undefined);
  }

  const { data } = list;
  const invitations = data?.invitations ?? [];
  /** What is known now about an invitation that something here still shows. */
  function latest(shown: Invitation): Latest {
    const { invitation_id: id } = shown;
    const listed = invitations.find((one) => one.invitation_id === id);
    // One in neither list was made just now, and the list could not be read since.
    return listed ?? (data?.replaced.includes(id) ? { ...shown, state: "replaced" } : shown);
  }
  /** Whether an open outcome is still open. What the list says since then settles it. */
  function stands({ act, about, problem }: Failed) {
    if (problem !== "unknown" || act === "create" || !about) return true;
    const now = latest(about);
    return offers(now, canSend)[act] && now.email?.email_id === about.email?.email_id;
  }
  const fresh = made && latest(made.invitation);
  const local = data && onlyThisComputer(data.join_address);
  const canSend = data?.email === "on";
  const roles = data?.roles ?? [];
  const chosen = roles.includes(role) ? role : "editor";
  return (
    <section aria-labelledby="invitations" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2
          ref={heading}
          id="invitations"
          tabIndex={-1}
          className="type-title w-fit text-lg outline-none"
        >
          Invitations
        </h2>
        <p className="text-pretty text-text-2">
          Whoever has a link can use it, once and within 7 days. Send it only to the person you
          mean. {canSend && "Sending it by email doesn’t limit it to that address."}
        </p>
      </div>
      <div className="surface-card rounded-xl px-4">
        {list.isPending ? (
          <div className="flex min-h-14 items-center">
            <p role="status" className="sr-only">
              Loading invitations…
            </p>
            <span aria-hidden className="skeleton h-3 w-40 rounded-xs" />
          </div>
        ) : (
          data && (
            <>
              {local && (
                <p className="flex gap-2.5 border-b border-hair py-3 text-pretty text-text-2">
                  <span
                    aria-hidden
                    className="mt-1.5 size-1.5 shrink-0 rounded-full bg-mark-amber"
                  />
                  <span className="wrap-anywhere">
                    Only this computer can open links to {new URL(data.join_address).host}
                    {canSend && ", also those sent by email"}. To invite people on other devices,
                    the instance first needs an HTTPS address they can reach.
                  </span>
                </p>
              )}
              {made && fresh?.state === "pending" ? (
                <NewLink
                  key={made.invitation.invitation_id}
                  {...made}
                  delivery={describeEmail(fresh, canSend)}
                  copyButton={copyButton}
                  leave={() => heading.current?.focus()}
                  done={() => setMade(undefined)}
                />
              ) : (
                <form
                  noValidate
                  aria-label="Invite someone"
                  className="flex flex-col gap-2 py-3"
                  onSubmit={(event) => {
                    if (canSend) void submit(event);
                    else {
                      event.preventDefault();
                      void invite(chosen);
                    }
                  }}
                >
                  {canSend && (
                    <EmailField
                      ref={emailField}
                      value={email}
                      readOnly={!!pending}
                      onValueChange={setEmail}
                      failed={asking ? undefined : failed}
                    />
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="mr-auto max-sm:w-full">Invite someone as</span>
                    <Select
                      items={roleNames}
                      value={chosen}
                      readOnly={!!pending}
                      onValueChange={(next) => {
                        if (next) setRole(next);
                      }}
                    >
                      <SelectTrigger
                        aria-label="Role for the invitation"
                        className={canSend ? "max-sm:w-full" : "max-sm:flex-1"}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          {roles.map((option) => (
                            <SelectItem key={option} value={option}>
                              {roleNames[option]}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                    <Button
                      type={canSend ? "button" : "submit"}
                      variant={canSend ? "outline" : "default"}
                      size="sm"
                      className="max-sm:h-11 max-sm:flex-1"
                      disabled={!!pending}
                      focusableWhenDisabled
                      onClick={canSend ? () => void invite(chosen) : undefined}
                    >
                      {pending === "link" && !asking ? "Creating…" : "Create link"}
                    </Button>
                    {canSend && (
                      <Button
                        type="submit"
                        size="sm"
                        className="max-sm:h-11 max-sm:flex-1"
                        disabled={!!pending}
                        focusableWhenDisabled
                      >
                        {pending === "email" && !asking ? "Sending…" : "Send email"}
                      </Button>
                    )}
                  </div>
                </form>
              )}
              {!canSend && (operates || workspace.role === "owner") && (
                <EmailHelp wrong={data.email === "wrong"} />
              )}
              {invitations.length > 0 && (
                <ul aria-label="Invitations" className="divide-y divide-hair border-t border-hair">
                  {invitations.map((invitation) => (
                    <Row
                      key={invitation.invitation_id}
                      invitation={invitation}
                      canSend={canSend}
                      locked={!!pending}
                      leave={() => heading.current?.focus()}
                      sendAgain={() => void sendAgain(invitation)}
                      ask={(act) => {
                        opener.current = document.activeElement;
                        renewed.current = false;
                        setFailed(undefined);
                        setAsking({ act, invitation });
                      }}
                    />
                  ))}
                </ul>
              )}
            </>
          )
        )}
        {!list.isPending && !data && !list.isError && (
          <p role="status" className="py-4 text-text-2">
            Checking your access…
          </p>
        )}
        {list.isError && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-hair py-3 not-first:border-t">
            <p role="alert">
              {data
                ? "Could not check the invitations. This list may be out of date."
                : "Could not load the invitations."}
            </p>
            <Button
              className="max-sm:h-11"
              variant="outline"
              disabled={list.isFetching}
              focusableWhenDisabled
              onClick={() => {
                // Loading removes this button, so hand on its focus first.
                heading.current?.focus();
                void list.refetch();
              }}
            >
              Retry
            </Button>
          </div>
        )}
        <div role="status">
          {fresh && fresh.state !== "pending" && (
            <p className="border-t border-hair py-3 text-pretty wrap-anywhere text-text-2">
              {made.invitation.email ? "Your invitation" : "Your new link"}: {describe(fresh)}
            </p>
          )}
        </div>
        <div role="alert">
          {failed && !asking && failed.problem !== "invalid_email" && stands(failed) && (
            <p className="border-t border-hair py-3 text-pretty text-destructive">
              {refusal(failed)}
            </p>
          )}
        </div>
      </div>
      <AlertDialog
        open={!!asking}
        onOpenChange={(open) => {
          if (!open && !pending) setAsking(undefined);
        }}
      >
        {asking && (
          <AlertDialogContent
            finalFocus={() => {
              // The new link can appear in the same moment, and then takes the keyboard.
              if (renewed.current) return copyButton.current ?? false;
              return opener.current?.isConnected
                ? (opener.current as HTMLElement)
                : heading.current;
            }}
          >
            <Question
              {...asking}
              now={latest(asking.invitation)}
              canSend={canSend}
              pending={!!pending}
              failed={failed}
              confirm={confirm}
              key={asking.act + asking.invitation.invitation_id}
            />
          </AlertDialogContent>
        )}
      </AlertDialog>
    </section>
  );
}

const questions = {
  replace: {
    ...{ title: "Make a new link?", confirm: "Make new link", doing: "Creating…" },
    over: "You can’t make a new link from this one",
  },
  mail: {
    ...{ title: "Send a new invitation?", confirm: "Send email", doing: "Sending…" },
    over: "You can’t send this one anew",
  },
  revoke: {
    ...{ title: "Revoke this invitation?", confirm: "Revoke", doing: "Revoking…" },
    over: "There is nothing left to revoke",
  },
};

/** What someone loses who has a link of this invitation already. */
function ends({ state, email }: Latest) {
  if (state === "expired") return "The earlier link has expired.";
  if (!email?.recipient) return "The earlier link stops working at once.";
  const { recipient, state: last, earlier } = email;
  if (earlier === "unknown" || last === "unknown" || last === "sending")
    return `An email to ${recipient} may have arrived. Its link stops working at once, like any you copied.`;
  if (earlier || last === "accepted")
    return `The mail server accepted an email to ${recipient}. Its link stops working at once, like any you copied.`;
  if (last === "queued")
    return `The email to ${recipient} won’t be sent, and a link you copied stops working at once.`;
  return `No email was sent to ${recipient}. A link you copied stops working at once.`;
}

/** Why a question has no answer any more. */
function over(now: Latest, canSend: boolean) {
  if (now.state !== "pending") return `${describe(now)}.`;
  if (!now.manageable) return "Your access changed.";
  if (!canSend)
    return "This instance doesn’t send email now. Make a new link and send it yourself.";
  return "Its email changed since you asked. Check the list.";
}

/** Asks before a link that someone may already have stops working. */
function Question({
  act,
  invitation,
  now,
  canSend,
  pending,
  failed,
  confirm,
}: Asking & {
  now: Latest;
  canSend: boolean;
  pending: boolean;
  failed: Failed | undefined;
  confirm: (address?: string) => Promise<Problem | undefined>;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [address, setAddress] = useState(invitation.email?.recipient ?? "");
  const question = questions[act];
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = await confirm(act === "mail" ? address.trim() : undefined);
    if (problem === "invalid_email") field.current?.focus();
  }
  // Whoever made a new one without hearing of it repeats that here, and gets its link.
  const repeats = failed?.problem === "unknown" && act !== "revoke";
  if (!pending && !repeats && !offers(now, canSend)[act])
    return (
      <>
        <AlertDialogTitle>{question.over}</AlertDialogTitle>
        <AlertDialogDescription role="alert">{over(now, canSend)}</AlertDialogDescription>
        <AlertDialogCancel
          ref={continueHere}
          render={<Button variant="outline" className="mt-2 self-end max-sm:h-11 max-sm:w-full" />}
        >
          Close
        </AlertDialogCancel>
      </>
    );
  return (
    <form noValidate className="contents" onSubmit={(event) => void submit(event)}>
      <AlertDialogTitle>{question.title}</AlertDialogTitle>
      <AlertDialogDescription className="wrap-anywhere">
        {ends(now)}{" "}
        {act === "revoke"
          ? "Nobody who joined loses access."
          : `The new link also invites ${withArticle(invitation.role)} and works for 7 days.`}
      </AlertDialogDescription>
      {act === "mail" && (
        <EmailField
          ref={field}
          value={address}
          readOnly={pending}
          onValueChange={setAddress}
          failed={failed}
        />
      )}
      {failed && failed.problem !== "invalid_email" && (
        <p role="alert" className="text-pretty text-destructive">
          {refusal(failed)}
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
          variant={act === "revoke" ? "destructive" : "default"}
          className="max-sm:h-11 max-sm:flex-1"
          disabled={pending}
          focusableWhenDisabled
        >
          {pending ? question.doing : question.confirm}
        </Button>
      </div>
    </form>
  );
}

function EmailField({
  failed,
  ...props
}: Pick<ComponentProps<typeof Input>, "ref" | "value" | "readOnly" | "onValueChange"> & {
  failed: Failed | undefined;
}) {
  const wrong = failed?.problem === "invalid_email";
  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex flex-col gap-1.5 font-medium">
        Email address
        <Input
          {...props}
          type="email"
          // It is someone else’s address, so the browser has nothing to suggest.
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={wrong || undefined}
          aria-describedby={wrong ? "email-problem" : undefined}
          className="surface-field h-11 min-w-0 rounded-lg px-2.5 font-normal outline-offset-1 focus-visible:outline-2 sm:h-9"
        />
      </label>
      {wrong && (
        <p id="email-problem" role="alert" className="text-pretty text-destructive">
          Enter one email address, such as name@example.com.
        </p>
      )}
    </div>
  );
}

/** For whoever can change it, or can ask the person who runs the instance. */
function EmailHelp({ wrong }: { wrong: boolean }) {
  return (
    <p className="border-t border-hair py-3 text-pretty wrap-anywhere text-text-2">
      {wrong ? (
        "Email is set up wrong on this instance, so it can’t send invitations. Its log says what to fix. Links work as before."
      ) : (
        <>
          This instance doesn’t send email. Whoever runs it can turn that on with{" "}
          <code className="font-mono text-xs">SNOWBLOCKS_SMTP_HOST</code> and{" "}
          <code className="font-mono text-xs">SNOWBLOCKS_SMTP_FROM</code>. The README explains how.
        </>
      )}
    </p>
  );
}

function refusal({ act, email, problem }: Failed) {
  if (problem === "invitation_limit")
    return "This workspace has 50 open invitations. Revoke one you no longer need, then try again.";
  if (problem === "email_limit")
    return "This workspace asked for 50 emails in the last 24 hours. Create a link and send it yourself, or try again later.";
  if (problem === "email_off")
    return "This instance doesn’t send email now. Create a link and send it yourself.";
  if (problem === "forbidden" || problem === "unauthorized")
    return "You can no longer do this. Your access changed.";
  if (problem === "access_changed")
    return "This invitation was used or changed since you saw it. Check the list.";
  if (act === "revoke") return "Could not confirm that the invitation was revoked. Try again.";
  return email || act === "again"
    ? "Could not confirm the email. Try again. It won’t be sent twice."
    : "Could not confirm the new link. Try again. It won’t be made twice.";
}

function describe({ state, accepted_by, invited_by, expires_at }: Latest) {
  if (state === "accepted") return `Accepted by ${accepted_by ?? "someone"}`;
  if (state === "revoked") return "Revoked";
  if (state === "replaced") return "Replaced by a newer invitation";
  if (state === "expired") return "Expired";
  if (state === "suspended")
    return `Doesn’t work, because ${invited_by} can’t invite this role now`;
  return `Works until ${day(expires_at)}`;
}

type Delivery = { text: string; trouble?: boolean };
const waits = { busy: "The mail server is busy.", unreachable: "Couldn’t reach the mail server." };
const failures = {
  address: "The mail server refused this address.",
  refused: "The mail server refused the message.",
  settings:
    "The mail server refused this instance. Whoever runs it has to check its mail settings.",
  busy: "The mail server stayed busy.",
  unreachable: "Couldn’t reach the mail server.",
};
const earlierOnes = {
  accepted: "The mail server accepted an earlier one, and its link works.",
  unknown: "An earlier one may have arrived, and its link works.",
};

/** What is known about the emails of an invitation that still works, the last one first. */
function describeEmail(invitation: Latest, canSend: boolean): Delivery | undefined {
  const last = describeLast(invitation, canSend);
  const earlier = invitation.email?.earlier;
  if (!last || !earlier) return last;
  return { ...last, text: `${last.text} ${earlierOnes[earlier]}` };
}

function describeLast({ state, email }: Latest, canSend: boolean): Delivery | undefined {
  if (state !== "pending" || !email) return undefined;
  const { problem, next_attempt } = email;
  switch (email.state) {
    case "queued":
      if (!canSend)
        return { text: "Not sent yet. This instance doesn’t send email now.", trouble: true };
      if (next_attempt && (problem === "busy" || problem === "unreachable"))
        return { text: `${waits[problem]} Trying again at ${time(next_attempt)}.`, trouble: true };
      return { text: "Waiting to be sent." };
    case "sending":
      return { text: "Sending…" };
    case "accepted":
      return { text: "Accepted by the mail server. That doesn’t mean it arrived." };
    case "unknown":
      return {
        text:
          "The connection broke while sending, so it may or may not arrive." +
          (canSend ? " If you send it again and both arrive, either one works." : ""),
        trouble: true,
      };
    case "failed":
      return {
        text: `${email.earlier ? "The last email wasn’t sent." : "Not sent."} ${failures[problem ?? "unreachable"]}`,
        trouble: true,
      };
    case "dropped":
      return undefined;
  }
}

function DeliveryText({ text, trouble }: Delivery) {
  return (
    <>
      {trouble && (
        <span
          aria-hidden
          className="mr-1.5 inline-block size-1.5 rounded-full bg-mark-amber align-middle"
        />
      )}
      {text}
    </>
  );
}

/** The only moment in which anyone sees the link. */
function NewLink({
  invitation,
  link,
  delivery,
  copyButton,
  leave,
  done,
}: {
  invitation: Invitation;
  link: string;
  delivery: Delivery | undefined;
  /** What gets the keyboard first. */
  copyButton: RefObject<HTMLButtonElement | null>;
  leave: () => void;
  done: () => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useHandOn(panel, leave);
  const [copied, setCopied] = useState<boolean>();
  // It replaces the control that asked for it.
  useEffect(() => copyButton.current?.focus(), [copyButton]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Without HTTPS or the permission a browser may still copy what is selected.
      field.current?.select();
      let done = false;
      try {
        done = document.execCommand("copy");
      } catch {
        // The person copies it themselves.
      }
      setCopied(done);
    }
  }
  const { role, email } = invitation;
  const copyFirst = !email;
  const copies = (
    <Button
      ref={copyFirst ? copyButton : undefined}
      size="sm"
      variant={copyFirst ? "default" : "outline"}
      className="max-sm:h-11 max-sm:flex-1"
      onClick={() => void copy()}
    >
      Copy link
    </Button>
  );
  const closes = (
    <Button
      ref={copyFirst ? undefined : copyButton}
      size="sm"
      variant={copyFirst ? "ghost" : "default"}
      className="max-sm:h-11 max-sm:flex-1"
      onClick={done}
    >
      Done
    </Button>
  );
  return (
    <div ref={panel} className="flex flex-col gap-2 py-3">
      {email && (
        <div>
          <p className="font-medium wrap-anywhere">
            Invitation for {email.recipient ?? withArticle(role)}
          </p>
          {/* The row below announces it. */}
          <p className="text-pretty text-text-2">{delivery && <DeliveryText {...delivery} />}</p>
        </div>
      )}
      <label className="flex flex-col gap-1.5 font-medium">
        {email ? "Link to send yourself" : `New link for ${withArticle(role)}`}
        <Input
          ref={field}
          readOnly
          value={link}
          spellCheck={false}
          onFocus={(event) => event.currentTarget.select()}
          className="surface-field h-11 min-w-0 rounded-lg px-2.5 font-mono text-xs font-normal outline-offset-1 focus-visible:outline-2 sm:h-9"
        />
      </label>
      <p role="status" className="text-pretty text-text-2">
        {copied
          ? "Copied. Send it to the person you’re inviting."
          : copied === false
            ? "Your browser didn’t allow copying. The link is selected, so copy it from the field."
            : email
              ? "You don’t need it if the email arrives. It isn’t shown again after you close this."
              : "Copy it now. It isn’t shown again after you close this."}
      </p>
      <div className="flex gap-2">
        {copyFirst ? copies : closes}
        {copyFirst ? closes : copies}
      </div>
    </div>
  );
}

/** A button of one row, which can go at any time because of what someone else did. */
export function RowButton({
  leave,
  ...props
}: ComponentProps<typeof Button> & { leave: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useHandOn(button, leave);
  return (
    <Button
      ref={button}
      variant="outline"
      size="sm"
      className="max-sm:h-11 max-sm:flex-1"
      focusableWhenDisabled
      {...props}
    />
  );
}

function Row({
  invitation,
  canSend,
  locked,
  leave,
  sendAgain,
  ask,
}: {
  invitation: Invitation;
  canSend: boolean;
  locked: boolean;
  leave: () => void;
  sendAgain: () => void;
  ask: (act: Asking["act"]) => void;
}) {
  const { role, invited_by, created_at, state, email } = invitation;
  const recipient = email?.recipient;
  const label = `${roleNames[role]} invitation ${recipient ? `for ${recipient} ` : ""}by ${invited_by} from ${day(created_at)}`;
  const row = useRef<HTMLLIElement>(null);
  const text = useRef<HTMLDivElement>(null);
  useHandOn(row, leave);
  const delivery = describeEmail(invitation, canSend);
  const button = {
    disabled: locked,
    leave: () => text.current?.focus(),
  };
  const can = offers(invitation, canSend);
  const mail = state === "expired" || email?.state === "accepted" ? "New email" : "Change address";
  return (
    <li ref={row} className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
      <div ref={text} tabIndex={-1} className="min-w-0 flex-1 basis-56 outline-none">
        <p className="wrap-anywhere">
          <span className="font-medium">{recipient ?? roleNames[role]}</span>{" "}
          <span className="text-text-2">
            {recipient && `${roleNames[role]}, `}invited by {invited_by}
          </span>
        </p>
        {email && (
          // It stays while the text changes, so that each change is announced, with its name.
          <p role="status" className="text-xs text-pretty wrap-anywhere text-text-2">
            {delivery && (
              <>
                <span className="sr-only">Email to {recipient}: </span>
                <DeliveryText {...delivery} />
              </>
            )}
          </p>
        )}
        <p className="text-xs text-pretty wrap-anywhere text-text-2">{describe(invitation)}</p>
      </div>
      {can.replace && (
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          {can.again && (
            <RowButton {...button} aria-label={`Send again: ${label}`} onClick={sendAgain}>
              Send again
            </RowButton>
          )}
          {can.mail && (
            <RowButton {...button} aria-label={`${mail}: ${label}`} onClick={() => ask("mail")}>
              {mail}
            </RowButton>
          )}
          <RowButton
            {...button}
            aria-label={`New link for ${label}`}
            onClick={() => ask("replace")}
          >
            New link
          </RowButton>
          {can.revoke && (
            <RowButton
              {...button}
              variant="ghost"
              aria-label={`Revoke ${label}`}
              onClick={() => ask("revoke")}
            >
              Revoke
            </RowButton>
          )}
        </div>
      )}
    </li>
  );
}
