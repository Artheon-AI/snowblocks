// PROTOTYPE ONLY. "Invite a teammate": it makes one link, and turns into that link.
import { useState } from "react";

import type { Role } from "../data";
import { useWorkspace } from "../nav";
import { CopyLink, FormWindow } from "../shared/form-window";
import type { Invitation } from "../state";
import { makeInvitation, useRolesToGive, withArticle } from "./people";
import { originOf, Pick } from "./settings-parts";

const ONCE = "It works once, for 7 days.";

/** With `earlier`, the new link takes the place of that one. */
export function InviteWindow({ earlier, close }: { earlier?: Invitation; close: () => void }) {
  const { instance } = useWorkspace();
  const roles = useRolesToGive();
  const [role, setRole] = useState<Role>(earlier?.role ?? "Editor");
  const [link, setLink] = useState<string>();
  const local = instance.kind === "local";
  const title = link
    ? earlier
      ? "Your new link"
      : "Invite a teammate"
    : earlier
      ? "Make a new link?"
      : "Invite a teammate";
  const text = link
    ? `Send them this link. ${ONCE}`
    : earlier
      ? `The earlier link ${earlier.state === "expired" ? "has expired" : "stops working at once"}.`
      : `You get a link to send them. ${ONCE}`;
  return (
    <FormWindow
      title={title}
      description={text}
      close={close}
      {...(link ? {} : { submit: earlier ? "Make new link" : "Create link" })}
      onSubmit={() => {
        if (!link) setLink(makeInvitation(role, originOf(instance), earlier?.id));
      }}
    >
      {local && (
        <p className="text-pretty text-text-2">
          Only this machine can open links to {instance.host}. Move Snowblocks to a server to invite
          people on other devices.
        </p>
      )}
      {link ? (
        <CopyLink
          link={link}
          label={`Link for ${withArticle(role)}`}
          hint="You won’t see it again once you close this window."
          copied="Copied. Now send it to them."
          done={close}
        />
      ) : (
        !earlier && (
          <div className="flex items-center justify-between gap-3">
            <span aria-hidden className="font-medium">
              Role
            </span>
            <Pick
              label="Role for the invitation"
              value={role}
              onChange={(next) => setRole(next as Role)}
              options={roles.map((value) => ({ value, label: value }))}
            />
          </div>
        )
      )}
    </FormWindow>
  );
}
