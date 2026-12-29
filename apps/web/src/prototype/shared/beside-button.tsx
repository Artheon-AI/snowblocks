// PROTOTYPE ONLY. The icon that opens a record in the side view, from a row or a card.
import { PanelRight } from "lucide-react";

import { cn } from "@/lib/utils";

import { toggleBeside } from "../nav";

/**
 * On what the side view shows already it closes it. Whoever draws it says when it is seen, and
 * `onOpen` gives the row or card the keyboard, so the arrows go on.
 */
export function BesideButton({
  of: ref,
  name,
  open,
  onOpen,
  className,
}: {
  of: string;
  name: string;
  /** The side view shows this one. */
  open: boolean;
  onOpen?: ((button: HTMLElement) => void) | undefined;
  className?: string;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={open ? "Close the side view" : `Open ${name} beside`}
      title={open ? "Close the side view  Space" : "Open beside  Space"}
      onClick={(event) => {
        event.stopPropagation();
        toggleBeside(ref);
        onOpen?.(event.currentTarget);
      }}
      onDoubleClick={(event) => event.stopPropagation()}
      className={cn(
        "grid size-(--ctl-xs) shrink-0 place-items-center rounded-md text-icon outline-none hover:bg-(--wash-on) hover:text-foreground",
        open && "bg-(--wash-press) text-foreground hover:bg-(--wash-press)",
        className,
      )}
    >
      <PanelRight className="size-3.5" />
    </button>
  );
}
