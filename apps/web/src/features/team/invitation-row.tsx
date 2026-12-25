import type { components } from "@snowblocks/api-client";
import { useRef } from "react";

import { called } from "@/components/person";
import { RowButton } from "@/components/row-button";
import { day } from "@/lib/dates";
import { useHandOn } from "@/lib/focus";
import { roleNames } from "@/lib/roles";
import { describe, offers, type Act } from "./invitation-copy";

type Invitation = components["schemas"]["Invitation"];

export function InvitationRow({
  invitation,
  locked,
  leave,
  ask,
}: {
  invitation: Invitation;
  locked: boolean;
  leave: () => void;
  ask: (act: Act) => void;
}) {
  const { role, invited_by, created_at } = invitation;
  const label = `${roleNames[role]} invitation by ${called(invited_by)} from ${day(created_at)}`;
  const row = useRef<HTMLLIElement>(null);
  const text = useRef<HTMLDivElement>(null);
  useHandOn(row, leave);
  const button = {
    disabled: locked,
    leave: () => text.current?.focus(),
  };
  const can = offers(invitation);
  return (
    <li
      ref={row}
      className="flex min-h-(--item-h) flex-wrap items-center gap-x-3 gap-y-2 py-(--space-2-5)"
    >
      <div ref={text} tabIndex={-1} className="min-w-0 flex-1 basis-56 outline-none">
        <p className="wrap-anywhere">
          <span className="font-medium">{roleNames[role]}</span>{" "}
          <span className="text-text-2">invited by {called(invited_by)}</span>
        </p>
        <p className="text-xs text-pretty wrap-anywhere text-text-2">{describe(invitation)}</p>
      </div>
      {can.replace && (
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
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
