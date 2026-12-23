import { Dialog } from "@base-ui/react/dialog";
import { UsersRound } from "lucide-react";

import { Invitations } from "@/features/team/invitations";
import type { TeamProps } from "@/features/team/types";
import { Close, frame } from "./window-frame";

/** The real invitations, for whoever comes from Get started and not from Settings. */
export function InviteWindow({
  people,
  finalFocus,
}: {
  people: TeamProps;
  finalFocus: () => HTMLElement | false | null;
}) {
  return (
    <Dialog.Popup
      finalFocus={finalFocus}
      className={frame + " top-1/2 -translate-y-1/2 max-sm:h-dvh sm:max-h-[88dvh] sm:max-w-xl"}
    >
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-hair pr-2.5 pl-4">
        <Dialog.Title className="flex items-center gap-2 font-semibold">
          <UsersRound aria-hidden className="size-4 text-icon" />
          Invite a teammate
        </Dialog.Title>
        <Close label="Close" />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <Invitations {...people} />
      </div>
    </Dialog.Popup>
  );
}
