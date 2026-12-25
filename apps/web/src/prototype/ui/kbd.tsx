import * as React from "react";

import { cn } from "@/lib/utils";

function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-md border border-b-2 border-hair-2 bg-card px-1 font-sans text-xs leading-none text-text-2 select-none in-data-[slot=tooltip-content]:border-transparent in-data-[slot=tooltip-content]:bg-white/14 in-data-[slot=tooltip-content]:text-(--tip-fg) [&_svg:not([class*='size-'])]:size-3",
        className,
      )}
      {...props}
    />
  );
}

function KbdGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <kbd
      data-slot="kbd-group"
      className={cn("inline-flex items-center gap-1", className)}
      {...props}
    />
  );
}

/** Keys as they stand on a keyboard, one cap each, with a word between those pressed in turn. */
function Keys({
  keys,
  between,
  className,
}: {
  keys: string[];
  between?: "then" | "or";
  className?: string;
}) {
  return (
    <KbdGroup className={cn("shrink-0 text-xs text-text-2", className)}>
      {keys.map((key, index) => (
        <React.Fragment key={key}>
          {index > 0 && between && <span>{between}</span>}
          <Kbd>{key}</Kbd>
        </React.Fragment>
      ))}
    </KbdGroup>
  );
}

export { Kbd, KbdGroup, Keys };
