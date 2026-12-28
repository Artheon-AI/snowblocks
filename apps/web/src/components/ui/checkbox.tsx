import { Checkbox as BaseCheckbox } from "@base-ui/react/checkbox";
import { Check, Minus } from "lucide-react";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

export function Checkbox({ className, ...props }: ComponentProps<typeof BaseCheckbox.Root>) {
  return (
    <BaseCheckbox.Root
      data-slot="checkbox"
      className={cn(
        "relative flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-xs border border-hair-3 bg-card",
        "after:absolute after:-inset-3",
        "data-checked:border-acc-fill data-checked:bg-acc-fill data-checked:text-on-acc data-indeterminate:border-acc-fill data-indeterminate:bg-acc-fill data-indeterminate:text-on-acc data-disabled:cursor-wait data-disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <BaseCheckbox.Indicator data-slot="checkbox-indicator" className="grid place-content-center">
        {props.indeterminate ? (
          <Minus aria-hidden className="size-3" strokeWidth={3} />
        ) : (
          <Check aria-hidden className="size-3" strokeWidth={3} />
        )}
      </BaseCheckbox.Indicator>
    </BaseCheckbox.Root>
  );
}
