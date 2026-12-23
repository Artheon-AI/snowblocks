import type { components } from "@snowblocks/api-client";
import { useRef, useState } from "react";

import { AlertDialog, AlertDialogContent } from "@/components/ui/alert-dialog";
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
import { knownRefusal } from "@/lib/refusal";
import { roleNames } from "@/lib/roles";
import { useWhileShown } from "@/lib/while-shown";
import type { TeamProps } from "./types";
import { useInvitations } from "./queries";
import { privateRequest, type Problem } from "@/lib/api";
import {
  describe,
  offers,
  refusal,
  type Asking,
  type Attempt,
  type Failed,
  type Latest,
} from "./invitation-copy";
import { Question } from "./invitation-question";
import { InvitationRow } from "./invitation-row";
import { NewLink } from "./new-invitation-link";

type Invitation = components["schemas"]["Invitation"];
type Role = components["schemas"]["Role"];

export function Invitations({ client, actor, workspace, signedOut, recheck }: TeamProps) {
  const whileShown = useWhileShown();
  const { workspace_id, membership_id } = workspace;
  const context = { actor, workspace_id, membership_id };
  const path = { workspace_id };
  const heading = useRef<HTMLHeadingElement>(null);
  const [role, setRole] = useState<Role>("editor");
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState<Failed>();
  const [asking, setAsking] = useState<Asking>();
  /** The link that was just made. It is nowhere else, and gone with this window. */
  const [made, setMade] = useState<{ invitation: Invitation; link: string }>();
  const unanswered = useRef<Attempt>(undefined);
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
    request: () => Promise<Answer<T>>,
  ) {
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
    const known = answer && knownRefusal(answer);
    setFailed({ act, about, problem: known ?? "unknown" });
    return { problem: known ?? ("unknown" as const) };
  }
  async function invite(wanted: Role, earlier?: Invitation) {
    if (pending || !list.data) return;
    const { join_address } = list.data;
    const replaces = earlier?.invitation_id;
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
    const act = earlier ? "replace" : "create";
    const { data, problem } = await send<Invitation>(act, earlier, () =>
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
    if (!asking || pending) return;
    const { act, invitation } = asking;
    const { invitation_id } = invitation;
    const problem =
      act !== "revoke"
        ? await invite(invitation.role, invitation)
        : (
            await send(act, invitation, () =>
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
    return offers(latest(about))[act];
  }
  const fresh = made && latest(made.invitation);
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
              {made && fresh?.state === "pending" ? (
                <NewLink
                  key={made.invitation.invitation_id}
                  {...made}
                  copyButton={copyButton}
                  leave={() => heading.current?.focus()}
                  done={() => setMade(undefined)}
                />
              ) : (
                <form
                  noValidate
                  aria-label="Invite someone"
                  className="flex flex-wrap items-center gap-2 py-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void invite(chosen);
                  }}
                >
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
                    type="submit"
                    size="sm"
                    className="max-sm:h-11 max-sm:flex-1"
                    disabled={pending}
                    focusableWhenDisabled
                  >
                    {pending && !asking ? "Creating…" : "Create link"}
                  </Button>
                </form>
              )}
              {invitations.length > 0 && (
                <ul aria-label="Invitations" className="divide-y divide-hair border-t border-hair">
                  {invitations.map((invitation) => (
                    <InvitationRow
                      key={invitation.invitation_id}
                      invitation={invitation}
                      locked={pending}
                      leave={() => heading.current?.focus()}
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
              Your new link: {describe(fresh)}
            </p>
          )}
        </div>
        <div role="alert">
          {failed && !asking && stands(failed) && (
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
              pending={pending}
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
