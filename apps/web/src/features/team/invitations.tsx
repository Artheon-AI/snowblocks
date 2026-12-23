import { Dialog } from "@base-ui/react/dialog";
import type { components } from "@snowblocks/api-client";
import { useRef, useState } from "react";

import { AlertDialog, AlertDialogContent } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { privateRequest } from "@/lib/api";
import { latest, offers, refusal } from "./invitation-copy";
import { RevokeQuestion } from "./invitation-question";
import { InvitationRow } from "./invitation-row";
import { Invite } from "./invite";
import { useInvitations } from "./queries";
import type { TeamProps } from "./types";
import { useChange } from "./use-change";

type Invitation = components["schemas"]["Invitation"];

/** Who was invited, and what can still be done about it. The link itself is made in a window. */
export function Invitations(people: TeamProps) {
  const { client, actor, workspace } = people;
  const { workspace_id, membership_id } = workspace;
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useInvitations(people);
  const { pending, failed, setFailed, send } = useChange(people, list);
  const [revoking, setRevoking] = useState<Invitation>();
  const [inviting, setInviting] = useState<{ earlier?: Invitation; visit: number }>();
  const [open, setOpen] = useState(false);
  /** Whether that window waits for its answer. */
  const [making, setMaking] = useState(false);
  /** What opened a window here. It can be gone when the window is. */
  const opener = useRef<Element>(null);
  const finalFocus = () =>
    opener.current?.isConnected ? (opener.current as HTMLElement) : heading.current;
  function invite(earlier?: Invitation) {
    opener.current = document.activeElement;
    setFailed(undefined);
    setInviting({ ...(earlier && { earlier }), visit: (inviting?.visit ?? 0) + 1 });
    setOpen(true);
  }
  async function revoke() {
    if (!revoking || pending) return;
    const { invitation_id } = revoking;
    const { problem } = await send("revoke", revoking, () =>
      client.POST("/api/workspaces/{workspace_id}/invitations/revoke", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        params: { path: { workspace_id } },
        body: { workspace: { actor, workspace_id, membership_id }, invitation_id },
      }),
    );
    // They can ask again in the same place.
    if (problem !== "unknown") setRevoking(undefined);
  }

  const { data } = list;
  /** Whether an open outcome is still open. What the list says since then settles it. */
  const stands =
    failed &&
    (failed.problem !== "unknown" || !failed.about || offers(latest(failed.about, data)).revoke);
  return (
    <section aria-labelledby="invitations" className="flex flex-col gap-(--space-3)">
      <div className="flex min-h-(--ctl) items-center justify-between gap-3">
        <h2
          ref={heading}
          id="invitations"
          tabIndex={-1}
          className="type-title w-fit text-lg outline-none"
        >
          Invitations
        </h2>
        {data && (
          <Button variant="outline" className="max-sm:h-11" onClick={() => invite()}>
            Invite a teammate
          </Button>
        )}
      </div>
      <div className="surface-card rounded-xl px-(--space-4)">
        {list.isPending && (
          <div className="flex min-h-[calc(var(--item-h)+8px)] items-center">
            <p role="status" className="sr-only">
              Loading invitations…
            </p>
            <span aria-hidden className="skeleton h-3 w-40 rounded-xs" />
          </div>
        )}
        {data &&
          (data.invitations.length ? (
            <ul aria-label="Invitations" className="divide-y divide-hair">
              {data.invitations.map((invitation) => (
                <InvitationRow
                  key={invitation.invitation_id}
                  invitation={invitation}
                  locked={pending}
                  leave={() => heading.current?.focus()}
                  ask={(act) => {
                    if (act === "replace") return invite(invitation);
                    opener.current = document.activeElement;
                    setFailed(undefined);
                    setRevoking(invitation);
                  }}
                />
              ))}
            </ul>
          ) : (
            <p className="py-(--space-4) text-text-2">Nobody is invited yet.</p>
          ))}
        {!list.isPending && !data && !list.isError && (
          <p role="status" className="py-(--space-4) text-text-2">
            Checking your access…
          </p>
        )}
        {list.isError && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-hair py-(--space-3) not-first:border-t">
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
        <div role="alert">
          {stands && !revoking && (
            <p className="border-t border-hair py-(--space-3) text-pretty text-destructive">
              {refusal(failed)}
            </p>
          )}
        </div>
      </div>
      <Dialog.Root
        open={open && !!data}
        disablePointerDismissal
        onOpenChange={(open) => {
          if (!open && !making) setOpen(false);
        }}
      >
        <Dialog.Portal>
          <Dialog.Backdrop forceRender className="fixed inset-0 bg-(--scrim)" />
          {inviting && (
            <Invite
              key={inviting.visit}
              {...{ people, finalFocus }}
              earlier={inviting.earlier}
              close={() => setOpen(false)}
              setPending={setMaking}
            />
          )}
        </Dialog.Portal>
      </Dialog.Root>
      <AlertDialog
        open={!!revoking}
        onOpenChange={(open) => {
          if (!open && !pending) setRevoking(undefined);
        }}
      >
        {revoking && (
          <AlertDialogContent finalFocus={finalFocus}>
            <RevokeQuestion
              now={latest(revoking, data)}
              {...{ pending, failed }}
              confirm={revoke}
              key={revoking.invitation_id}
            />
          </AlertDialogContent>
        )}
      </AlertDialog>
    </section>
  );
}
