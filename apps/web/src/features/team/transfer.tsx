import { useRef, useState, type SubmitEvent } from "react";

import { AlertDialogDescription, AlertDialogTitle } from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { privateRequest } from "@/lib/api";
import { roleNames } from "@/lib/roles";
import { useWhileShown } from "@/lib/while-shown";
import { Buttons, Problem, type Shared } from "./ownership-parts";
import { useInvitations } from "./queries";
import type { Member, TeamProps } from "./types";

export function Transfer({
  others,
  me,
  reread,
  done,
  pending,
  setPending,
  ...props
}: TeamProps &
  Shared & {
    others: Member[];
    me: string | undefined;
    reread: () => Promise<Member[] | undefined>;
    done: (to: Member, at: number) => void;
  }) {
  const { client, actor, workspace, signedOut, recheck } = props;
  const { workspace_id, membership_id } = workspace;
  const whileShown = useWhileShown();
  const trigger = useRef<HTMLButtonElement>(null);
  const [chosen, setChosen] = useState<Member>();
  const [problem, setProblem] = useState<"none" | "changed" | "unknown">();
  /** Asking again after a lost answer repeats the same request. */
  const attempt = useRef<{ key: string; operation_id: string }>(undefined);
  // Their role can change while this is open, and they can leave.
  const target = others.find((member) => member.membership_id === chosen?.membership_id);
  const gone = chosen && !target;
  const invitations = useInvitations(props).data?.invitations.filter(
    ({ state, role, invited_by }) => state === "pending" && role === "admin" && invited_by === me,
  );

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!target) {
      setProblem("none");
      trigger.current?.focus();
      return;
    }
    setPending(true);
    setProblem(undefined);
    const { membership_id: to, role: from } = target;
    const key = to + from;
    if (attempt.current?.key !== key) attempt.current = { key, operation_id: crypto.randomUUID() };
    const { operation_id } = attempt.current;
    let status = 0;
    try {
      const { response } = await client.POST("/api/workspaces/{workspace_id}/transfer", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        params: { path: { workspace_id } },
        body: {
          workspace: { actor, workspace_id, membership_id },
          ...{ operation_id, membership_id: to, from },
        },
      });
      status = response.status;
    } catch {
      // It may be saved. The list read next decides.
    }
    const at = Date.now();
    if (status === 401) whileShown(signedOut);
    if (status === 403) whileShown(recheck);
    const now = await reread();
    setPending(false);
    if (status === 204 || now?.some((m) => m.membership_id === to && m.role === "owner"))
      return done(target, at);
    const refused = status === 403 || status === 409;
    if (refused) attempt.current = undefined;
    setProblem(refused ? "changed" : "unknown");
  }

  const wrong = problem === "none" && !target;
  return (
    <form noValidate className="contents" onSubmit={(event) => void submit(event)}>
      <AlertDialogTitle>Transfer ownership of {workspace.name}?</AlertDialogTitle>
      <AlertDialogDescription>
        The new Owner can do everything you can now, including appointing Admins and deleting the
        workspace. Only they can give ownership back to you.
      </AlertDialogDescription>
      <div className="mt-1 flex flex-col gap-1.5">
        <span id="new-owner" className="font-medium">
          New Owner
        </span>
        <Select
          value={target?.membership_id ?? null}
          readOnly={pending}
          onValueChange={(next) => {
            // It also reports that the chosen one is no longer in the list.
            if (!next) return;
            setProblem(undefined);
            setChosen(others.find((member) => member.membership_id === next));
          }}
        >
          <SelectTrigger
            ref={trigger}
            aria-labelledby="new-owner new-owner-value"
            aria-invalid={wrong || undefined}
            aria-describedby={wrong ? "new-owner-problem" : undefined}
            className="w-full sm:h-9"
          >
            <span id="new-owner-value" className="min-w-0 truncate">
              <SelectValue>{() => target?.username ?? "Choose a member"}</SelectValue>
            </span>
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {others.map((member) => (
                <SelectItem key={member.membership_id} value={member.membership_id}>
                  <span className="wrap-anywhere">{member.username}</span>{" "}
                  <span className="text-text-2">{roleNames[member.role]}</span>
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        {wrong && !gone && <Problem id="new-owner-problem">Choose who becomes the Owner.</Problem>}
        {gone && (
          <Problem id="new-owner-problem">
            {chosen.username} is no longer a member. Choose someone else.
          </Problem>
        )}
      </div>
      {target && (
        <dl aria-live="polite" className="divide-y divide-hair rounded-xl border border-hair px-3">
          <Change name={target.username} from={roleNames[target.role]} to="Owner" />
          <Change name="You" from="Owner" to="Admin" />
        </dl>
      )}
      {!!invitations?.length && (
        <p className="text-pretty text-text-2">
          {invitations.length === 1
            ? "Your open invitation for an Admin stops"
            : `Your ${String(invitations.length)} open invitations for Admins stop`}{" "}
          working until the new Owner replaces {invitations.length === 1 ? "it" : "them"}, because
          only the Owner can invite Admins.
        </p>
      )}
      {problem === "changed" && target && (
        <Problem>{target.username}’s access or yours changed. Check it and try again.</Problem>
      )}
      {problem === "unknown" && (
        <Problem>Could not confirm the transfer. Try again. It won’t be done twice.</Problem>
      )}
      <Buttons pending={pending} label="Transfer ownership" doing="Transferring…" />
    </form>
  );
}

function Change({ name, from, to }: { name: string; from: string; to: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="min-w-0 font-medium wrap-anywhere">{name}</dt>
      <dd className="shrink-0">
        <span className="text-text-2">{from} to </span>
        {to}
      </dd>
    </div>
  );
}
