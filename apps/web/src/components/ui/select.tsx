import { Select as BaseSelect } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

export const Select = BaseSelect.Root;
export const SelectGroup = BaseSelect.Group;
export const SelectValue = BaseSelect.Value;

export function SelectTrigger({
  className,
  children,
  ...props
}: ComponentProps<typeof BaseSelect.Trigger>) {
  return (
    <BaseSelect.Trigger
      data-slot="select-trigger"
      className={cn(
        "flex h-(--ctl-sm) min-w-28 cursor-pointer items-center justify-between gap-1.5 rounded-lg border border-hair-2 bg-card pr-2 pl-2.5 text-left whitespace-nowrap shadow-(--sh-card) select-none hover:bg-(--card-hover) aria-busy:cursor-wait max-sm:h-11",
        className,
      )}
      {...props}
    >
      {children}
      <BaseSelect.Icon render={<ChevronDown className="size-3.5 shrink-0 text-icon" />} />
    </BaseSelect.Trigger>
  );
}

export function SelectContent({
  children,
  ...props
}: Omit<ComponentProps<typeof BaseSelect.Popup>, "className">) {
  return (
    <BaseSelect.Portal>
      <BaseSelect.Positioner
        align="end"
        sideOffset={4}
        collisionPadding={8}
        className="z-50"
        alignItemWithTrigger={false}
      >
        <BaseSelect.Popup
          data-slot="select-content"
          {...props}
          className="surface-pop max-h-(--available-height) min-w-(--anchor-width) overflow-y-auto rounded-xl p-1 outline-none data-open:pop-in"
        >
          <BaseSelect.List>{children}</BaseSelect.List>
        </BaseSelect.Popup>
      </BaseSelect.Positioner>
    </BaseSelect.Portal>
  );
}

export function SelectItem({
  className,
  children,
  ...props
}: ComponentProps<typeof BaseSelect.Item>) {
  return (
    <BaseSelect.Item
      data-slot="select-item"
      className={cn(
        "flex h-(--row-h) cursor-pointer items-center justify-between gap-4 rounded-lg px-2 outline-none select-none data-highlighted:bg-(--wash-on) max-sm:h-11",
        className,
      )}
      {...props}
    >
      <BaseSelect.ItemText>{children}</BaseSelect.ItemText>
      <BaseSelect.ItemIndicator render={<Check aria-hidden className="size-4 shrink-0" />} />
    </BaseSelect.Item>
  );
}
