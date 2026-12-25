import { Switch as BaseSwitch } from "@base-ui/react/switch";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

export function Switch({ className, ...props }: ComponentProps<typeof BaseSwitch.Root>) {
  return (
    <BaseSwitch.Root
      data-slot="switch"
      className={cn(
        "relative inline-flex h-[1.125rem] w-8 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors duration-150",
        // Larger than it looks, for a finger.
        "after:absolute after:-inset-x-3 after:-inset-y-3.5",
        "data-checked:bg-acc-fill data-unchecked:bg-well data-disabled:cursor-wait data-disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <BaseSwitch.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block size-4 rounded-full bg-(--knob) shadow-(--knob-sh) transition-transform duration-150 data-checked:translate-x-3.5 data-checked:bg-on-acc"
      />
    </BaseSwitch.Root>
  );
}
