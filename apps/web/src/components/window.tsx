import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

/** Dims what lies under a window. Over another window it is darker by itself. */
export function Scrim({ className, ...props }: ComponentProps<typeof Dialog.Backdrop>) {
  return <Dialog.Backdrop forceRender className={cn("scrim", className)} {...props} />;
}

/**
 * A large window, such as one with a list. It stands in the middle and keeps one height whatever
 * is in it, so the part that grows takes `min-h-0 flex-1 overflow-y-auto`. Set its width with a
 * class, and another height with `[--window-h:…]`. On a phone it fills the screen.
 */
export function Window({ className, ...props }: ComponentProps<typeof Dialog.Popup>) {
  return (
    <Dialog.Popup
      className={cn(
        "window-top window-middle flex w-full flex-col overflow-hidden bg-popover shadow-(--sh-pop) outline-none max-sm:h-dvh sm:h-[min(88dvh,var(--window-h))] sm:rounded-2xl sm:border sm:border-hair",
        className,
      )}
      {...props}
    />
  );
}

export function Close({ label, className }: { label: string; className?: string }) {
  return (
    <Dialog.Close
      aria-label={label}
      className={cn(
        "grid size-11 shrink-0 place-items-center rounded-lg text-icon hover:bg-(--wash-on) hover:text-foreground sm:size-(--ctl-sm)",
        className,
      )}
    >
      <X className="size-4" />
    </Dialog.Close>
  );
}
