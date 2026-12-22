import { Input } from "@base-ui/react/input";
import type { components } from "@snowblocks/api-client";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type RefObject } from "react";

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
type Attempt = { operation_id: string; secret: string; role: Role; replaces?: string };
/** What someone asked for that did not happen, as far as anyone knows. */
type Failed = { act: "create" | "replace" | "revoke"; problem: Problem };

const day = (at: string) =>
  new Date(at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

export function Invitations({ client, actor, workspace, signedOut, recheck }: TeamProps) {
  const whileShown = useWhileShown();
  const { workspace_id, membership_id } = workspace;
  const context = { actor, workspace_id, membership_id };
  const path = { workspace_id };
  const heading = useRef<HTMLHeadingElement>(null);
  const [role, setRole] = useState<Role>("editor");
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState<Failed>();
  const [asking, setAsking] = useState<{ act: "replace" | "revoke"; invitation: Invitation }>();
  /** The link that was just made. It is nowhere else, and gone with this window. */
  const [made, setMade] = useState<{ invitation: Invitation; link: string }>();
  const unanswered = useRef<Attempt>(undefined);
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
  async function send<T>(act: Failed["act"], request: () => Promise<Answer<T>>) {
    setPending(true);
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
    setPending(false);
    if (answer?.response.ok) return { data: answer.data };
    // Only the instance gives a reason. Something in front of it may have answered.
    const known = answer && answer.response.status < 500 ? answer.error?.error : undefined;
    setFailed({ act, problem: known ?? "unknown" });
    return { problem: known ?? ("unknown" as const) };
  }
  async function invite(wanted: Role, replaces?: string) {
    if (pending || !list.data) return;
    const { join_address } = list.data;
    const last = unanswered.current;
    // A repeated question has the same answer. Another question is a new one.
    if (last?.role !== wanted || last.replaces !== replaces)
      unanswered.current = {
        ...{ operation_id: crypto.randomUUID(), secret: drawSecret(), role: wanted },
        ...(replaces && { replaces }),
      };
    const attempt = unanswered.current!;
    const { operation_id, secret } = attempt;
    const body = { workspace: context, operation_id, secret };
    const options = {
      ...privateRequest,
      signal: AbortSignal.timeout(15000),
      params: { path },
    };
    const { data, problem } = await send<Invitation>(replaces ? "replace" : "create", () =>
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
    if (data) setMade({ invitation: data, link: linkTo(join_address, actor.instance_id, secret) });
    return problem;
  }
  async function confirm() {
    if (!asking) return;
    const { act, invitation } = asking;
    const { invitation_id } = invitation;
    const problem =
      act === "replace"
        ? await invite(invitation.role, invitation_id)
        : (
            await send(act, () =>
              client.POST("/api/workspaces/{workspace_id}/invitations/revoke", {
                ...privateRequest,
                signal: AbortSignal.timeout(15000),
                params: { path },
                body: { workspace: context, invitation_id },
              }),
            )
          ).problem;
    // They can ask again in the same place.
    if (problem === "unknown") return;
    settled.current = act === "replace" && !problem ? "renewed" : "gone";
    setAsking(undefined);
  }

  const { data } = list;
  const invitations = data?.invitations ?? [];
  // What the list says now decides whether the link on screen still works.
  const fresh = made && invitations.find((i) => i.invitation_id === made.invitation.invitation_id);
  const isOpen = made && (!fresh || fresh.state === "pending");
  const local = data && onlyThisComputer(data.join_address);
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
          mean.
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
                    Only this computer can open links to {new URL(data.join_address).host}. To
                    invite people on other devices, the instance first needs an HTTPS address they
                    can reach.
                  </span>
                </p>
              )}
              {made && isOpen ? (
                <NewLink
                  key={made.invitation.invitation_id}
                  {...made}
                  copyButton={copyButton}
                  done={() => {
                    heading.current?.focus();
                    setMade(undefined);
                  }}
                />
              ) : (
                <div className="flex flex-wrap items-center gap-2 py-3">
                  <span className="mr-auto max-sm:w-full">Invite someone as</span>
                  <Select
                    items={roleNames}
                    value={chosen}
                    readOnly={pending}
                    onValueChange={(next) => {
                      if (next) setRole(next);
                    }}
                  >
                    <SelectTrigger aria-label="Role for the invitation" className="max-sm:flex-1">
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
                    size="sm"
                    className="max-sm:h-11 max-sm:flex-1"
                    disabled={pending}
                    focusableWhenDisabled
                    onClick={() => void invite(chosen)}
                  >
                    {pending && !asking ? "Creating…" : "Create link"}
                  </Button>
                </div>
              )}
              {invitations.length > 0 && (
                <ul aria-label="Invitations" className="divide-y divide-hair border-t border-hair">
                  {invitations.map((invitation) => (
                    <Row
                      key={invitation.invitation_id}
                      invitation={invitation}
                      locked={pending}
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
              Your new link: {describe(fresh)}
            </p>
          )}
        </div>
        <div role="alert">
          {failed && !asking && (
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
            <AlertDialogTitle>
              {asking.act === "replace" ? "Make a new link?" : "Revoke this invitation?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {asking.act === "replace"
                ? `The earlier link stops working. The new one also invites ${withArticle(asking.invitation.role)} and works for 7 days.`
                : "Its link stops working at once. Nobody who joined loses access."}
            </AlertDialogDescription>
            {failed && (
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
                variant={asking.act === "replace" ? "default" : "destructive"}
                className="max-sm:h-11 max-sm:flex-1"
                disabled={pending}
                focusableWhenDisabled
                onClick={() => void confirm()}
              >
                {asking.act === "replace"
                  ? pending
                    ? "Creating…"
                    : "Make new link"
                  : pending
                    ? "Revoking…"
                    : "Revoke"}
              </Button>
            </div>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </section>
  );
}

function refusal({ act, problem }: Failed) {
  if (problem === "invitation_limit")
    return "This workspace has 50 open invitations. Revoke one you no longer need, then try again.";
  if (problem === "forbidden" || problem === "unauthorized")
    return "You can no longer do this. Your access changed.";
  if (problem === "access_changed")
    return "This invitation was used or changed since you saw it. Check the list.";
  return act === "revoke"
    ? "Could not confirm that the invitation was revoked. Try again."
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

/** The only moment in which anyone sees the link. */
function NewLink({
  invitation,
  link,
  copyButton,
  done,
}: {
  invitation: Invitation;
  link: string;
  copyButton: RefObject<HTMLButtonElement | null>;
  done: () => void;
}) {
  const field = useRef<HTMLInputElement>(null);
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
  return (
    <div className="flex flex-col gap-2 py-3">
      <label className="flex flex-col gap-1.5 font-medium">
        New link for {withArticle(invitation.role)}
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
            : "Copy it now. It isn’t shown again after you close this."}
      </p>
      <div className="flex gap-2">
        <Button
          ref={copyButton}
          size="sm"
          className="max-sm:h-11 max-sm:flex-1"
          onClick={() => void copy()}
        >
          Copy link
        </Button>
        <Button size="sm" variant="ghost" className="max-sm:h-11 max-sm:flex-1" onClick={done}>
          Done
        </Button>
      </div>
    </div>
  );
}

function Row({
  invitation,
  locked,
  ask,
}: {
  invitation: Invitation;
  locked: boolean;
  ask: (act: "replace" | "revoke") => void;
}) {
  const { role, invited_by, created_at, state, manageable } = invitation;
  const label = `${roleNames[role]} invitation by ${invited_by} from ${day(created_at)}`;
  return (
    <li className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="wrap-anywhere">
          <span className="font-medium">{roleNames[role]}</span>{" "}
          <span className="text-text-2">invited by {invited_by}</span>
        </p>
        <p className="text-xs text-pretty wrap-anywhere text-text-2">{describe(invitation)}</p>
      </div>
      {manageable && (
        <div className="flex items-center gap-2 max-sm:w-full">
          <Button
            variant="outline"
            size="sm"
            className="max-sm:h-11 max-sm:flex-1"
            aria-label={`New link for ${label}`}
            disabled={locked}
            focusableWhenDisabled
            onClick={() => ask("replace")}
          >
            New link
          </Button>
          {state !== "expired" && (
            <Button
              variant="ghost"
              size="sm"
              className="max-sm:h-11 max-sm:flex-1"
              aria-label={`Revoke ${label}`}
              disabled={locked}
              focusableWhenDisabled
              onClick={() => ask("revoke")}
            >
              Revoke
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
