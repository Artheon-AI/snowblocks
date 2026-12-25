import { Menu } from "@base-ui/react/menu";
import { MoreHorizontal } from "lucide-react";
import { useRef } from "react";

import { MenuItem, menuSurface } from "@/components/menu";
import { called, PersonName } from "@/components/person";
import { day } from "@/lib/dates";
import { useHandOn } from "@/lib/focus";
import type { Account } from "./make-link";

type Does = {
  /** A question comes from the button that has the menu, and gives the keyboard back to it. */
  link: (from: Element | null) => void;
  cancel: () => void;
  setAdministrator: (from: Element | null) => void;
};

/** One account, and what an administrator can do about it. */
export function AccountRow({
  account,
  own,
  only,
  busy,
  leave,
  ...does
}: Does & {
  account: Account;
  /** Of whoever looks at it. */
  own: boolean;
  /** Nobody else is an administrator, so this one has to stay. */
  only: boolean;
  busy: boolean;
  leave: () => void;
}) {
  const { instance_admin, link_until } = account;
  const note = [
    instance_admin && "Administrator",
    link_until && `Link works until ${day(link_until)}`,
  ].filter(Boolean);
  return (
    <li className="flex min-h-(--item-h) items-center gap-x-3 py-(--space-2-5)">
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-(--space-2)">
          <PersonName person={account} className="font-medium" />{" "}
          {own && <span className="shrink-0 text-text-2">You</span>}
        </p>
        {!!note.length && <p className="text-xs text-pretty text-text-2">{note.join(", ")}</p>}
      </div>
      {!(own && only && !link_until) && (
        <Actions {...{ account, own, only, busy, leave }} {...does} />
      )}
    </li>
  );
}

/** Can go away while it has the keyboard, so it hands that on. */
function Actions({
  account,
  own,
  only,
  busy,
  leave,
  link,
  cancel,
  setAdministrator,
}: Parameters<typeof AccountRow>[0]) {
  const { instance_admin, link_until } = account;
  const part = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useHandOn(part, leave);
  return (
    <span ref={part} className="contents">
      <Menu.Root>
        <Menu.Trigger
          ref={trigger}
          aria-label={`More for ${called(account)}`}
          className="press grid size-(--ctl-sm) shrink-0 place-items-center rounded-lg text-icon hover:bg-(--wash-on) hover:text-foreground max-sm:size-11 [&_svg]:size-4"
        >
          <MoreHorizontal />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="z-50">
            <Menu.Popup className={menuSurface}>
              {/* Your own password changes under You. */}
              {!own && (
                <MenuItem disabled={busy} onClick={() => link(trigger.current)}>
                  {link_until ? "New password link" : "Make a password link"}
                </MenuItem>
              )}
              {link_until && (
                <MenuItem disabled={busy} onClick={cancel}>
                  Cancel the link
                </MenuItem>
              )}
              {!(own && only) && (
                <MenuItem disabled={busy} onClick={() => setAdministrator(trigger.current)}>
                  {instance_admin ? "Remove as administrator" : "Make administrator"}
                </MenuItem>
              )}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </span>
  );
}
