import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { privateRequest } from "@/components/account";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Invitations } from "@/components/invitations";
import { day } from "@/lib/dates";
import { roleNames, withArticle } from "@/lib/roles";
import { useWhileShown } from "@/lib/while-shown";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type Member = components["schemas"]["Member"];
type Role = components["schemas"]["Role"];
export type TeamProps = {
  client: SnowblocksApiClient;
  actor: components["schemas"]["AccountContext"];
  workspace: components["schemas"]["Workspace"];
  /** Whether this person looks after the instance itself, not only this workspace. */
  operates: boolean;
  /** The session ended. */
  signedOut: () => void;
  /** This person's own access may have changed. */
  recheck: () => void;
};

/** A finished request. What it says on screen depends on the latest list. */
type Outcome = {
  member: Member;
  to: Role | "removed";
  status: number;
  at: number;
};

export function managesTeam(role: Role) {
  return role === "owner" || role === "admin";
}

export function TeamSettings(props: TeamProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const manages = managesTeam(props.workspace.role);
  return (
    <>
      <section aria-labelledby="team" className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 ref={heading} id="team" tabIndex={-1} className="type-title w-fit text-lg">
            Team
          </h2>
          <p className="text-pretty text-text-2">
            The Owner and Admins manage members. Only the Owner can appoint or remove Admins.
          </p>
        </div>
        {manages ? (
          // Unmounting drops the list, so names don't outlive the right to see them.
          <Members {...props} focusHeading={() => heading.current} />
        ) : (
          <p className="surface-card rounded-xl p-4 text-text-2">
            Only the Owner and Admins can see and manage members.
          </p>
        )}
      </section>
      {manages && <Invitations {...props} />}
    </>
  );
}

/** The members of a workspace. Whoever shows them twice reads them once. */
export function useTeam(
  { client, actor, workspace, signedOut, recheck }: Omit<TeamProps, "operates">,
  enabled = true,
) {
  const whileShown = useWhileShown();
  const { workspace_id, membership_id } = workspace;
  const context = { actor, workspace_id, membership_id };
  return useQuery({
    enabled,
    queryKey: ["members", context],
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
    queryFn: async ({ signal }) => {
      const { response, data } = await client.POST("/api/workspaces/{workspace_id}/members", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        params: { path: { workspace_id } },
        body: context,
      });
      if (response.status === 401 && !signal.aborted) whileShown(signedOut);
      if (response.status === 403) {
        if (!signal.aborted) whileShown(recheck);
        // Replace the list already on screen.
        return null;
      }
      if (!data) throw new Error("Team unavailable");
      return data;
    },
  });
}

function Members({
  client,
  actor,
  workspace,
  signedOut,
  recheck,
  focusHeading,
}: TeamProps & { focusHeading: () => HTMLElement | null }) {
  const whileShown = useWhileShown();
  const { workspace_id, membership_id } = workspace;
  const context = { actor, workspace_id, membership_id };
  const path = { workspace_id };
  const [pending, setPending] = useState<string>();
  const [outcome, setOutcome] = useState<Outcome>();
  const [removing, setRemoving] = useState<Member>();
  const [unconfirmed, setUnconfirmed] = useState(false);
  const removed = useRef(false);
  const team = useTeam({ client, actor, workspace, signedOut, recheck });

  // A list read before the reply cannot confirm or contradict it.
  const latest = outcome && team.dataUpdatedAt >= outcome.at ? team.data : undefined;
  const notice = outcome && describe(outcome, workspace.name, latest ?? undefined);

  /** Send one change, then show what the instance has now rather than what was asked. */
  async function send(member: Member, request: () => Promise<{ response: Response }>) {
    setPending(member.membership_id);
    setOutcome(undefined);
    setUnconfirmed(false);
    let status = 0;
    try {
      status = (await request()).response.status;
    } catch {
      // The change may have been saved. The list read next decides.
    }
    if (status === 401) whileShown(signedOut);
    if (status === 403) whileShown(recheck);
    const at = Date.now();
    const { data, isError } = await team.refetch();
    setPending(undefined);
    return { status, at, members: isError ? undefined : (data ?? undefined) };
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

  async function remove(member: Member) {
    if (pending) return;
    const { status, at, members } = await send(member, () =>
      client.POST("/api/workspaces/{workspace_id}/members/remove", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        params: { path },
        body: { workspace: context, membership_id: member.membership_id },
      }),
    );
    const gone = members && !isMember(members, member);
    if (status !== 204 && status !== 403 && status !== 409 && !gone) {
      setUnconfirmed(true);
      return;
    }
    removed.current = status === 204 || !!gone;
    setOutcome({ member, to: "removed", status, at });
    setRemoving(undefined);
  }

  return (
    <div className="surface-card rounded-xl px-4">
      {team.isPending ? (
        <div className="flex flex-col py-1">
          <p role="status" className="sr-only">
            Loading the team…
          </p>
          {[0, 1, 2].map((index) => (
            <div key={index} aria-hidden className="flex min-h-12 items-center gap-3">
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
                  setUnconfirmed(false);
                  setOutcome(undefined);
                  setRemoving(member);
                }}
              />
            ))}
          </ul>
        )
      )}
      {!team.isPending && !team.data && !team.isError && (
        <p role="status" className="py-4 text-text-2">
          Checking your access…
        </p>
      )}
      {team.isError && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-hair py-3 not-first:border-t">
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
      {/* Stays in sight while a long team scrolls. */}
      <div className="sticky bottom-0 -mx-4 rounded-b-xl bg-card px-4">
        {/* Both are always there, so that screen readers announce what appears in them. */}
        {(["status", "alert"] as const).map((role) => (
          <div key={role} role={role}>
            {notice && notice.failed === (role === "alert") && (
              <p
                className={
                  "border-t border-hair py-3 text-pretty wrap-anywhere " +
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
          if (!open && !pending) setRemoving(undefined);
        }}
      >
        {removing && (
          <AlertDialogContent finalFocus={() => (removed.current ? focusHeading() : true)}>
            <AlertDialogTitle>
              Remove {removing.username} from {workspace.name}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              They lose access to this workspace. Their account and other workspaces stay as they
              are.
            </AlertDialogDescription>
            {unconfirmed && (
              <p role="alert" className="text-destructive wrap-anywhere">
                Could not confirm that {removing.username} was removed. Try again.
              </p>
            )}
            <div className="mt-2 flex justify-end gap-2">
              <AlertDialogCancel
                disabled={!!pending}
                render={<Button variant="outline" className="max-sm:h-11 max-sm:flex-1" />}
              >
                Cancel
              </AlertDialogCancel>
              <Button
                variant="destructive"
                className="max-sm:h-11 max-sm:flex-1"
                disabled={!!pending}
                focusableWhenDisabled
                onClick={() => void remove(removing)}
              >
                {pending ? "Removing…" : "Remove"}
              </Button>
            </div>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </div>
  );
}

// Someone who left and rejoined has another membership under the same name.
const isMember = (members: Member[], { username }: Member) =>
  members.some((m) => m.username === username);

/** Say nothing once the list shows that a saved change has been overtaken. */
function describe(
  { member, to, status }: Outcome,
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
          ? `${member.username} no longer has access to ${workspace}.`
          : `${member.username} is now ${withArticle(to)}.`,
    };
  return saved ? undefined : { failed: true, text: refusal(member, status) };
}

function refusal({ username }: Member, status: number) {
  if (status === 403) return `You can no longer change ${username}’s access.`;
  if (status === 409)
    return `${username}’s access changed since you loaded this list. Check it and try again.`;
  return `Could not confirm the change for ${username}. Try again.`;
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
  const { username, role, current, assignable_roles, password_reset: reset } = member;
  return (
    <li className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
      <span
        aria-hidden
        className="grid size-7 shrink-0 place-items-center rounded-full bg-(--wash-press) text-xs font-medium uppercase"
      >
        {Array.from(username)[0]}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-2">
          <span className="truncate font-medium" title={username}>
            {username}
          </span>
          {current && <span className="shrink-0 text-text-2">You</span>}
        </p>
        {reset && (
          <p className="text-xs text-pretty wrap-anywhere text-text-2">
            {reset.by
              ? `Set a new password on ${day(reset.at)} with a link from ${reset.by}`
              : `Password replaced on ${day(reset.at)} on the computer that runs Snowblocks`}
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
              aria-label={"Role of " + username}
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
            aria-label={"Remove " + username}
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
