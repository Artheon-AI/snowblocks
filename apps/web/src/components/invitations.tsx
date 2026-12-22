import { Input } from "@base-ui/react/input";
import type { components } from "@snowblocks/api-client";
import { useQuery } from "@tanstack/react-query";
import {
  useEffect,
  useLayoutEffect,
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
/** What someone asked for that did not happen, as far as anyone knows. */
type Failed = { act: "create" | "replace" | "revoke" | "resend"; email: boolean; problem: Problem };
/** `mail` replaces an invitation too, and sends the new one. */
type Asking = { act: "replace" | "mail" | "revoke"; invitation: Invitation };

const day = (at: string) =>
  new Date(at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const time = (at: string) => new Date(at).toLocaleTimeString([], { timeStyle: "short" });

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
  /** The question is over because what it was about is, and its button went too. */
  const settled = useRef<"gone" | "renewed">(undefined);
  const copyButton = useRef<HTMLButtonElement>(null);

  const list = useQuery({
    queryKey: ["invitations", context],
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
    queryFn: async ({ signal }) => {
      const { response, data } = await client.POST("/api/workspaces/{workspace_id}/invitations", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        params: { path },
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

  type Answer<T> = { data?: T; error?: { error: Problem }; response: Response };
  /** Send one change, and read what is there now before saying how it went. */
  async function send<T>(
    act: Failed["act"],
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
    setFailed({ act, email: doing === "email", problem: known ?? "unknown" });
    return { problem: known ?? ("unknown" as const) };
  }
  async function invite(wanted: Role, address?: string, replaces?: string) {
    if (pending || !list.data) return;
    const { join_address } = list.data;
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
    const { data, problem } = await send<Invitation>(replaces ? "replace" : "create", doing, () =>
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
  async function sendAgain({ invitation_id, email: last }: Invitation) {
    if (pending || !last) return;
    const { email_id } = last;
    if (resending.current.email_id !== email_id)
      resending.current = { email_id, operation_id: crypto.randomUUID() };
    const { operation_id } = resending.current;
    await send("resend", "other", () =>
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
        ? await invite(invitation.role, address, invitation_id)
        : (
            await send(act, "other", () =>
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
    settled.current = act !== "revoke" && !problem ? "renewed" : "gone";
    setAsking(undefined);
  }

  const { data } = list;
  const invitations = data?.invitations ?? [];
  // What the list says now decides whether the link on screen still works.
  const fresh = made && invitations.find((i) => i.invitation_id === made.invitation.invitation_id);
  const isOpen = made && (!fresh || fresh.state === "pending");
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
              {made && isOpen ? (
                <NewLink
                  key={made.invitation.invitation_id}
                  {...made}
                  delivery={describeEmail(fresh ?? made.invitation, canSend)}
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
                        settled.current = undefined;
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
          {fresh && !isOpen && (
            <p className="border-t border-hair py-3 text-pretty wrap-anywhere text-text-2">
              {made?.invitation.email ? "Your invitation" : "Your new link"}: {describe(fresh)}
            </p>
          )}
        </div>
        <div role="alert">
          {failed && !asking && failed.problem !== "invalid_email" && (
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
              if (!settled.current) return true;
              if (settled.current === "gone") return heading.current;
              // The new link can appear in the same moment, and then takes the keyboard.
              return copyButton.current ?? false;
            }}
          >
            <Question
              {...asking}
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
  replace: { title: "Make a new link?", confirm: "Make new link", doing: "Creating…" },
  mail: { title: "Send a new invitation?", confirm: "Send email", doing: "Sending…" },
  revoke: { title: "Revoke this invitation?", confirm: "Revoke", doing: "Revoking…" },
};

/** Asks before a link that someone may already have stops working. */
function Question({
  act,
  invitation,
  pending,
  failed,
  confirm,
}: Asking & {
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
  return (
    <form noValidate className="contents" onSubmit={(event) => void submit(event)}>
      <AlertDialogTitle>{question.title}</AlertDialogTitle>
      <AlertDialogDescription>
        {act === "revoke"
          ? "Its link stops working at once. Nobody who joined loses access."
          : `The earlier link stops working. The new one also invites ${withArticle(invitation.role)} and works for 7 days.`}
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
  return email || act === "resend"
    ? "Could not confirm the email. Try again. It won’t be sent twice."
    : "Could not confirm the new link. Try again. It won’t be made twice.";
}

function describe({ state, accepted_by, invited_by, expires_at }: Invitation) {
  if (state === "accepted") return `Accepted by ${accepted_by ?? "someone"}`;
  if (state === "revoked") return "Revoked";
  if (state === "expired") return "Expired";
  if (state === "suspended")
    return `Doesn’t work, because ${invited_by} can’t invite this role now`;
  return `Works until ${day(expires_at)}`;
}

type Delivery = { text: string; trouble?: boolean };
const waits = { busy: "The mail server is busy.", unreachable: "Couldn’t reach the mail server." };
const failures = {
  address: "Not sent. The mail server refused this address.",
  refused: "Not sent. The mail server refused the message.",
  settings:
    "Not sent. The mail server refused this instance. Whoever runs it has to check its mail settings.",
  busy: "Not sent. The mail server stayed busy.",
  unreachable: "Not sent. Couldn’t reach the mail server.",
};

/** What is known about the email of an invitation that still works. */
function describeEmail({ state, email }: Invitation, canSend: boolean): Delivery | undefined {
  if (state !== "pending" || !email) return undefined;
  const { problem, next_attempt } = email;
  switch (email.state) {
    case "queued":
      if (!canSend)
        return { text: "Not sent yet. This instance doesn’t send email now.", trouble: true };
      if (next_attempt && (problem === "busy" || problem === "unreachable"))
        return { text: `${waits[problem]} Trying again at ${time(next_attempt)}.`, trouble: true };
      return { text: "Waiting to be sent" };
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
      return { text: failures[problem ?? "unreachable"], trouble: true };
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
          <p role="status" className="text-pretty text-text-2">
            {delivery && <DeliveryText {...delivery} />}
          </p>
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

/** Hand on the keyboard before the part of the page that has it goes away. */
function useHandOn(part: RefObject<HTMLElement | null>, leave: () => void) {
  const latest = useRef(leave);
  useEffect(() => {
    latest.current = leave;
  });
  useLayoutEffect(() => {
    const element = part.current;
    return () => {
      if (element?.contains(document.activeElement)) latest.current();
    };
  }, [part]);
}

/** A button of one row, which can go at any time because of what someone else did. */
function RowButton({ leave, ...props }: ComponentProps<typeof Button> & { leave: () => void }) {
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
  const { role, invited_by, created_at, state, manageable, email } = invitation;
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
  // An address that was refused stays refused, and what was accepted is not sent twice.
  const failed = email?.state === "failed" || email?.state === "unknown";
  const again = failed && email.problem !== "address" && state === "pending";
  const renews = recipient && (state === "expired" || (state === "pending" && delivery && !again));
  const settled = email?.state === "accepted" || email?.state === "failed" || state === "expired";
  return (
    <li ref={row} className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
      <div ref={text} tabIndex={-1} className="min-w-0 flex-1 basis-56 outline-none">
        <p className="wrap-anywhere">
          <span className="font-medium">{recipient ?? roleNames[role]}</span>{" "}
          <span className="text-text-2">
            {recipient && `${roleNames[role]}, `}invited by {invited_by}
          </span>
        </p>
        {delivery && (
          <p className="text-xs text-pretty wrap-anywhere text-text-2">
            <DeliveryText {...delivery} />
          </p>
        )}
        <p className="text-xs text-pretty wrap-anywhere text-text-2">{describe(invitation)}</p>
      </div>
      {manageable && (
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
          {canSend && again && (
            <RowButton {...button} aria-label={`Send again: ${label}`} onClick={sendAgain}>
              Send again
            </RowButton>
          )}
          {canSend && renews && settled && (
            <RowButton
              {...button}
              aria-label={`${email.problem === "address" ? "Change address" : "New email"}: ${label}`}
              onClick={() => ask("mail")}
            >
              {email.problem === "address" ? "Change address" : "New email"}
            </RowButton>
          )}
          <RowButton
            {...button}
            aria-label={`New link for ${label}`}
            onClick={() => ask("replace")}
          >
            New link
          </RowButton>
          {state !== "expired" && (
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
