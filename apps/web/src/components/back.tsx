import { useEffect, useEffectEvent } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Leaves a page that came in place of another one. Escape does the same, as it closes a window. */
export function Back({
  onClick,
  disabled = false,
  className,
}: {
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const leave = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.repeat || event.isComposing || disabled) return;
    // Then the key is for that.
    if (document.querySelector('[role="alertdialog"], [role="dialog"], [role="menu"]')) return;
    onClick();
  });
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => leave(event);
    // Before a question hears it, which may be gone by the time that the window does.
    window.addEventListener("keydown", keydown, true);
    return () => window.removeEventListener("keydown", keydown, true);
  }, []);
  return (
    <Button
      type="button"
      variant="ghost"
      className={cn("max-sm:h-11", className)}
      disabled={disabled}
      onClick={onClick}
    >
      Back
    </Button>
  );
}
