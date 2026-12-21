import { cn } from "@/lib/utils";

function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "pointer-events-none inline-flex h-[1.125rem] w-fit min-w-[1.125rem] items-center justify-center gap-1 rounded-(--r-xs) border border-hair bg-(--wash) px-1 font-sans text-[0.6875rem] leading-none font-medium text-text-2 select-none in-data-[slot=tooltip-content]:border-transparent in-data-[slot=tooltip-content]:bg-white/14 in-data-[slot=tooltip-content]:text-(--tip-fg) [&_svg:not([class*='size-'])]:size-3",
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

export { Kbd, KbdGroup };
