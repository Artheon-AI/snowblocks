import { useRef, type ComponentProps } from "react";

import { Button } from "@/components/ui/button";
import { useHandOn } from "@/lib/focus";

/** A button of one row, which can go at any time because of what someone else did. */
export function RowButton({
  leave,
  ...props
}: ComponentProps<typeof Button> & { leave: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useHandOn(button, leave);
  return (
    <Button
      ref={button}
      variant="outline"
      size="sm"
      className="max-sm:h-11 max-sm:flex-1"
      focusableWhenDisabled
      {...props}
    />
  );
}
