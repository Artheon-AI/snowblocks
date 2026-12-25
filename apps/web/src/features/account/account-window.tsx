import { Dialog } from "@base-ui/react/dialog";
import type { ReactNode } from "react";

import { choice } from "@/components/landing";
import { Close, Scrim, Window } from "@/components/window";

/** Someone without a workspace has no Settings. Their account is here. */
export function AccountWindow({ children }: { children: ReactNode }) {
  return (
    <Dialog.Root disablePointerDismissal>
      <Dialog.Trigger className={choice}>Account</Dialog.Trigger>
      <Dialog.Portal>
        <Scrim />
        <Window className="max-w-xl [--window-h:40rem]">
          <header className="flex h-(--head-h) shrink-0 items-center justify-between border-b border-hair px-(--space-4)">
            <Dialog.Title className="font-semibold">Account</Dialog.Title>
            <Close label="Close" className="-mr-2" />
          </header>
          <div className="flex min-h-0 flex-1 flex-col gap-(--space-7) overflow-y-auto px-4 py-5 sm:px-(--space-6)">
            {children}
          </div>
        </Window>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
