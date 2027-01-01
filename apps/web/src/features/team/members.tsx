import type { components } from "@snowblocks/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { called, PersonName, PersonPicture } from "@/components/person";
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
import { privateRequest } from "@/lib/api";
import { day } from "@/lib/dates";
import { knownRefusal } from "@/lib/refusal";
import { managesTeam, roleNames, withArticle } from "@/lib/roles";
import { useWhileShown } from "@/lib/while-shown";
import { LeavingWindow, type Removed } from "./leaving-window";
import { leftKey, useTeam } from "./queries";
import type { Member, TeamProps } from "./types";
import { WhoLeft } from "./who-left";

type Role = components["schemas"]["Role"];

/** A finished request. What it says on screen depends on the latest list. */
type Outcome = {
  member: Member;
  to: Role | "removed";
  status: number;
  at: number;
  /** Who has their records now. */
  heir?: Member | undefined;
};

export function Members({
  focusHeading,
  ...props
}: TeamProps & { focusHeading: () => HTMLElement | null }) {
  const { client, actor, workspace, signedOut, recheck } = props;
  const cache = useQueryClient();
  const whileShown = useWhileShown();
  const { workspace_id, membership_id } = workspace;
  const context = { actor, workspace_id, membership_id };
  const path = { workspace_id };
  const [pending, setPending] = useState<string>();
  const [outcome, setOutcome] = useState<Outcome>();
  const [removing, setRemoving] = useState<Member>();
  /** Somebody who left before has nothing any more, and who has it now. */
  const [handed, setHanded] = useState<string>();
  const removed = useRef(false);
  const team = useTeam({ client, actor, workspace, signedOut, recheck });

  // A list read before the reply cannot confirm or contradict it.
  const latest = outcome && team.dataUpdatedAt >= outcome.at ? team.data : undefined;
  const notice = outcome
    ? describe(outcome, workspace.name, latest ?? undefined)
    : handed
      ? { failed: false, text: handed }
      : undefined;

  /** Send one change, then show what the instance has now rather than what was asked. */
  async function send(
    member: Member,
    request: () => Promise<{ response: Response; error?: { error?: string } }>,
  ) {
    setPending(member.membership_id);
    setOutcome(undefined);
    setHanded(undefined);
    let status = 0;
    let why: string | undefined;
    try {
      const answer = await request();
      status = answer.response.status;
      why = knownRefusal(answer);
    } catch {
      // The change may have been saved. The list read next decides.
    }
    if (status === 401) whileShown(signedOut);
    if (status === 403) whileShown(recheck);
    const at = Date.now();
    const { data, isError } = await team.refetch();
    setPending(undefined);
    return { status, why, at, members: isError ? undefined : (data ?? undefined) };
  }

  async function changeRole(member: Member, to: Role) {
    if (pending || to === member.role) return;
    const { status, at } = await send(member, () =>
      client.POST("/api/workspaces/{workspace_id}/members/role", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        params: { path },
        body: {
          workspace: context,
          membership_id: member.membership_id,
          from: member.role,
          to,
        },
      }),
    );
    setOutcome({ member, to, status, at });
  }

  /** `to` gets their records afterwards. The instance says before that whether that can be. */
  async function remove(member: Member, to?: string): Promise<Removed> {
    if (pending) return "unknown";
    const { status, why, at, members } = await send(member, () =>
      client.POST("/api/workspaces/{workspace_id}/members/remove", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        params: { path },
        body: {
          workspace: context,
          membership_id: member.membership_id,
          ...(to && { records_to: to }),
        },
      }),
    );
    if (why === "recipient_unavailable") return why;
    const gone = status === 204 || (!!members && !isMember(members, member));
    if (!gone && status !== 403 && status !== 409) return "unknown";
    removed.current = gone;
    setOutcome({ member, to: "removed", status, at });
    if (gone) return "gone";
    setRemoving(undefined);
    return "refused";
  }
  /** Whoever is gone can have left something. */
  function over() {
    setRemoving(undefined);
    if (removed.current) void cache.invalidateQueries({ queryKey: leftKey });
  }

  return (
    <div className="surface-card rounded-xl px-(--space-4)">
      {team.isPending ? (
        <div className="flex flex-col py-1">
          <p role="status" className="sr-only">
            Loading the team…
          </p>
          {[0, 1, 2].map((index) => (
            <div key={index} aria-hidden className="flex min-h-(--item-h) items-center gap-3">
              <span className="skeleton size-7 rounded-full" />
              <span className="skeleton h-3 w-28 rounded-xs" />
              <span className="skeleton ml-auto h-3 w-16 rounded-xs" />
            </div>
          ))}
        </div>
      ) : (
        team.data && (
          <ul className="divide-y divide-hair">
            {team.data.map((member) => (
              <MemberRow
                key={member.membership_id}
                member={member}
                saving={!removing && pending === member.membership_id}
                locked={!!pending}
                changeRole={(role) => void changeRole(member, role)}
                remove={() => {
                  removed.current = false;
                  setHanded(undefined);
                  setOutcome(undefined);
                  setRemoving(member);
                }}
              />
            ))}
          </ul>
        )
      )}
      {!team.isPending && !team.data && !team.isError && (
        <p role="status" className="py-(--space-4) text-text-2">
          Checking your access…
        </p>
      )}
      {team.isError && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-hair py-(--space-3) not-first:border-t">
          <p role="alert">
            {team.data
              ? "Could not check the team. This list may be out of date."
              : "Could not load the team."}
          </p>
          <Button
            className="max-sm:h-11"
            variant="outline"
            disabled={team.isFetching}
            focusableWhenDisabled
            onClick={() => {
              // Loading removes this button, so hand on its focus first.
              focusHeading()?.focus();
              void team.refetch();
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {team.data && managesTeam(workspace.role) && (
        <WhoLeft
          {...{ ...props, focusHeading }}
          members={team.data}
          handed={(from, to) => {
            setOutcome(undefined);
            setHanded(to ? hasNow(to, called(from)) : undefined);
          }}
        />
      )}
      {/* Stays in sight while a long team scrolls. */}
      <div className="sticky bottom-0 -mx-(--space-4) rounded-b-xl bg-card px-(--space-4)">
        {/* Both are always there, so that screen readers announce what appears in them. */}
        {(["status", "alert"] as const).map((role) => (
          <div key={role} role={role}>
            {notice && notice.failed === (role === "alert") && (
              <p
                className={
                  "border-t border-hair py-(--space-3) text-pretty wrap-anywhere " +
                  (notice.failed ? "text-destructive" : "text-text-2")
                }
              >
                {notice.text}
              </p>
            )}
          </div>
        ))}
      </div>
      <AlertDialog
        open={!!removing}
        onOpenChange={(open) => {
          if (!open && !pending) over();
        }}
      >
        {removing && (
          <AlertDialogContent finalFocus={() => (removed.current ? focusHeading() : true)}>
            <LeavingWindow
              {...props}
              leaver={removing}
              members={team.data ?? []}
              remove={(to) => remove(removing, to)}
              done={(heir) => {
                if (heir) setOutcome((now) => now && { ...now, heir });
                over();
              }}
            />
          </AlertDialogContent>
        )}
      </AlertDialog>
    </div>
  );
}

// Someone who left and rejoined has another membership under the same name.
const isMember = (members: Member[], { username }: Member) =>
  members.some((m) => m.username === username);

const hasNow = (heir: Member, whose?: string) =>
  `${heir.current ? "You have" : `${called(heir)} has`} ${whose ? `the records of ${whose}` : "their records"} now.`;

/** Say nothing once the list shows that a saved change has been overtaken. */
function describe(
  { member, to, status, heir }: Outcome,
  workspace: string,
  members: Member[] | undefined,
): { failed: boolean; text: string } | undefined {
  const saved = status === 204;
  const holds = !members
    ? saved
    : to === "removed"
      ? !isMember(members, member)
      : members.some((m) => m.membership_id === member.membership_id && m.role === to);
  if (holds)
    return {
      failed: false,
      text:
        to === "removed"
          ? `${called(member)} no longer has access to ${workspace}.${heir ? ` ${hasNow(heir)}` : ""}`
          : `${called(member)} is now ${withArticle(to)}.`,
    };
  return saved ? undefined : { failed: true, text: refusal(member, status) };
}

function refusal(member: Member, status: number) {
  const who = called(member);
  if (status === 403) return `You can no longer change ${who}’s access.`;
  if (status === 409) return `${who}’s access changed meanwhile. Check it and try again.`;
  return `Could not confirm the change for ${who}. Try again.`;
}

function MemberRow({
  member,
  saving,
  locked,
  changeRole,
  remove,
}: {
  member: Member;
  saving: boolean;
  locked: boolean;
  changeRole: (role: Role) => void;
  remove: () => void;
}) {
  const { role, current, assignable_roles, password_reset: reset } = member;
  return (
    <li className="flex min-h-(--item-h) flex-wrap items-center gap-x-3 gap-y-2 py-(--space-2-5)">
      <PersonPicture person={member} />
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-2">
          <PersonName person={member} className="font-medium" />
          {current && <span className="shrink-0 text-text-2">You</span>}
        </p>
        <p className="text-xs wrap-anywhere text-text-2">{member.email}</p>
        {reset && (
          <p className="text-xs text-pretty wrap-anywhere text-text-2">
            {reset.by
              ? `Set a new password on ${day(reset.at)} with a link from ${called(reset.by)}`
              : `Password replaced on ${day(reset.at)} on the machine that runs Snowblocks`}
          </p>
        )}
      </div>
      {assignable_roles.length ? (
        // Controls move under the name on a phone and keep their full size.
        <div className="flex items-center gap-2 max-sm:w-full max-sm:pl-10">
          <Select
            items={roleNames}
            value={role}
            readOnly={locked}
            onValueChange={(next) => {
              if (next) changeRole(next);
            }}
          >
            <SelectTrigger
              aria-label={"Role of " + called(member)}
              aria-busy={saving}
              className="max-sm:flex-1"
            >
              {saving ? "Saving…" : <SelectValue />}
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {assignable_roles.map((option) => (
                  <SelectItem key={option} value={option}>
                    {roleNames[option]}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Button
            variant="ghost"
            size="sm"
            className="max-sm:h-11"
            aria-label={"Remove " + called(member)}
            disabled={locked}
            focusableWhenDisabled
            onClick={remove}
          >
            Remove
          </Button>
        </div>
      ) : (
        <span className="shrink-0 text-text-2">{roleNames[role]}</span>
      )}
    </li>
  );
}
