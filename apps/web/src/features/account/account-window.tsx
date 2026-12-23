import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

import { choice } from "@/components/landing";

/** Someone without a workspace has no Settings. Their account is here. */
export function AccountWindow({ children }: { children: ReactNode }) {
  return (
    <Dialog.Root disablePointerDismissal>
      <Dialog.Trigger className={choice}>Account</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 bg-(--scrim)" />
        <Dialog.Popup className="window-top fixed top-1/2 left-1/2 flex max-h-dvh w-full max-w-xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden bg-popover shadow-(--sh-pop) outline-none max-sm:h-dvh sm:max-h-[88dvh] sm:rounded-2xl sm:border sm:border-hair">
          <header className="flex h-(--head-h) shrink-0 items-center justify-between border-b border-hair px-(--space-4)">
            <Dialog.Title className="font-semibold">Account</Dialog.Title>
            <Dialog.Close
              aria-label="Close"
              className="-mr-2 grid size-11 place-items-center rounded-lg text-icon hover:bg-(--wash-on) hover:text-foreground sm:size-(--ctl-sm)"
            >
              <X className="size-4" />
            </Dialog.Close>
          </header>
          <div className="flex min-h-0 flex-1 flex-col gap-(--space-7) overflow-y-auto px-4 py-5 sm:px-(--space-6)">
            {children}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
