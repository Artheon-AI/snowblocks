import { useRef, useState, type ReactNode } from "react";

import { called } from "@/components/person";
import { RowButton } from "@/components/row-button";
import { AlertDialog, AlertDialogContent } from "@/components/ui/alert-dialog";
import { managesTeam, roleNames, withArticle } from "@/lib/roles";
import { Depart } from "./depart";
import { Over, type Departing, type OwnershipProps } from "./ownership-parts";
import { useTeam } from "./queries";
import { Transfer } from "./transfer";
import type { Member } from "./types";

type Asking = Departing | "transfer";

const allowed = (act: Asking, isOwner: boolean) => (act === "leave" ? !isOwner : isOwner);

/** Hand over a workspace, leave it, or delete it. */
export function Ownership(props: OwnershipProps) {
  const { workspace, depart } = props;
  const isOwner = workspace.role === "owner";
  const heading = useRef<HTMLHeadingElement>(null);
  const [asking, setAsking] = useState<Asking>();
  const [pending, setPending] = useState(false);
  /** Whom this page made the Owner. */
  const [handed, setHanded] = useState<{ to: Member; at: number }>();
  /** What asked the question. It can be gone when the question is. */
  const opener = useRef<Element>(null);
  const team = useTeam(props, managesTeam(workspace.role));
  const others = team.data?.filter((member) => !member.current);
  // Once the list says otherwise, the message is out of date.
  const stands =
    handed &&
    !isOwner &&
    (team.dataUpdatedAt < handed.at ||
      others?.some((m) => m.membership_id === handed.to.membership_id && m.role === "owner"));

  function ask(act: Asking) {
    opener.current = document.activeElement;
    setHanded(undefined);
    setAsking(act);
  }
  const button = (act: Asking, label: string) => (
    <RowButton
      variant={act === "delete" ? "destructive" : "outline"}
      leave={() => heading.current?.focus()}
      onClick={() => ask(act)}
    >
      {label}
    </RowButton>
  );
  const shared = { workspace, pending, setPending };
  return (
    <section aria-labelledby="ownership" className="flex flex-col gap-(--space-3)">
      <h2
        ref={heading}
        id="ownership"
        tabIndex={-1}
        className="type-title w-fit text-lg outline-none"
      >
        {isOwner ? "Ownership" : "Your membership"}
      </h2>
      <div className="surface-card rounded-xl px-(--space-4)">
        <ul className="divide-y divide-hair">
          {isOwner && (
            <Row
              title="Transfer ownership"
              text={
                others?.length === 0
                  ? "Nobody else is a member yet. Invite someone first."
                  : "Someone else becomes the Owner, and you become an Admin."
              }
            >
              {!!others?.length && button("transfer", "Transfer…")}
            </Row>
          )}
          <Row
            title="Leave this workspace"
            text={
              !isOwner
                ? "Everyone else keeps working."
                : others?.length === 0
                  ? "You’re the only member, so you can only delete it."
                  : "A workspace needs an Owner, so transfer ownership first."
            }
          >
            {!isOwner && button("leave", "Leave…")}
          </Row>
          {isOwner && (
            <Row title="Delete this workspace" text="It’s gone for everyone, for good.">
              {button("delete", "Delete…")}
            </Row>
          )}
        </ul>
        <div role="status">
          {stands && (
            <p className="border-t border-hair py-(--space-3) text-pretty wrap-anywhere text-text-2">
              {called(handed.to)} is now the Owner, and you are {withArticle(workspace.role)}.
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
            finalFocus={() =>
              opener.current?.isConnected ? (opener.current as HTMLElement) : heading.current
            }
          >
            {!pending && !allowed(asking, isOwner) ? (
              <Over
                title={isOwner ? "You are the Owner now" : "You are no longer the Owner"}
                text={
                  isOwner
                    ? "Transfer ownership before you leave."
                    : `Your role is now ${roleNames[workspace.role]}. Only the Owner can ${
                        asking === "delete" ? "delete this workspace" : "transfer ownership"
                      }.`
                }
              />
            ) : asking === "transfer" ? (
              others?.length === 0 && !pending ? (
                <Over
                  title="Nobody is left to transfer to"
                  text="You are the only member now. Invite someone first."
                />
              ) : (
                <Transfer
                  {...props}
                  {...shared}
                  others={others ?? []}
                  me={team.data?.find((member) => member.current)?.username}
                  reread={async () => (await team.refetch()).data ?? undefined}
                  done={(to, at) => {
                    setHanded({ to, at });
                    setAsking(undefined);
                    props.recheck();
                  }}
                />
              )
            ) : (
              <Depart
                {...shared}
                key={asking}
                act={asking}
                depart={depart}
                members={team.data?.length}
              />
            )}
          </AlertDialogContent>
        )}
      </AlertDialog>
    </section>
  );
}

function Row({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <li className="flex min-h-(--item-h) flex-wrap items-center gap-x-3 gap-y-2 py-(--space-2-5)">
      <div className="min-w-0 flex-1 basis-56">
        <p className="font-medium">{title}</p>
        <p className="text-pretty text-text-2">{text}</p>
      </div>
      {children && <div className="flex max-sm:w-full">{children}</div>}
    </li>
  );
}
