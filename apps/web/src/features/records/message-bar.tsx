import { Toast } from "@base-ui/react/toast";
import { X } from "lucide-react";
import type { ReactNode } from "react";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** What every message looks like: what it says, what can be done then, and the way to close it. */
export function Bar({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <Toast.Content className="flex items-center gap-1 rounded-xl border border-hair-2 bg-popover py-1.5 pr-1.5 pl-3 shadow-(--sh-toast)">
      <Toast.Title render={<div />} className="min-w-0 flex-1 text-pretty wrap-anywhere">
        {children}
      </Toast.Title>
      {actions}
      <Toast.Close
        aria-label="Dismiss"
        className="grid size-(--ctl-sm) shrink-0 place-items-center rounded-lg text-icon hover:bg-(--wash-on) hover:text-foreground max-sm:size-11"
      >
        <X aria-hidden className="size-4" />
      </Toast.Close>
    </Toast.Content>
  );
}
/** A button in a message. */
export function Action({ children, act }: { children: string; act?: () => void }) {
  return (
    <button
      type="button"
      className={cn(buttonVariants({ variant: "outline", size: "sm" }), "shrink-0 max-sm:h-11")}
      aria-disabled={!act}
      onClick={act}
    >
      {children}
    </button>
  );
}
