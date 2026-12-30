import { PanelRight } from "lucide-react";

import { cn } from "@/lib/utils";

/** On a row or a card: shows its record beside the page, and closes it there again. */
export function BesideButton({
  name,
  isOpen,
  press,
  className,
}: {
  /** What the record is called. */
  name: string;
  isOpen: boolean;
  press: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      // The page has one stop for the keyboard, where Space does the same, and keeps it.
      tabIndex={-1}
      data-no-focus
      aria-label={isOpen ? "Close the side view" : `Open ${name} beside`}
      title={`${isOpen ? "Close the side view" : "Open beside"}  Space`}
      onClick={(event) => {
        event.stopPropagation();
        press();
      }}
      className={cn(
        "grid size-(--ctl-xs) shrink-0 cursor-pointer place-items-center rounded-md text-icon",
        isOpen
          ? "bg-(--wash-press) text-foreground hover:bg-(--wash-press)"
          : "hover:bg-(--wash-on) hover:text-foreground",
        className,
      )}
    >
      <PanelRight aria-hidden className="size-3.5" />
    </button>
  );
}
