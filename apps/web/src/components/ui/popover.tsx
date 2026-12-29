import { Popover as BasePopover } from "@base-ui/react/popover";

import { asList } from "@/lib/press-outside";
import { cn } from "@/lib/utils";

export const Popover = BasePopover.Root;
export const PopoverTrigger = BasePopover.Trigger;

/** What opens at a button, for more than a menu can say. */
export function PopoverContent({
  align = "start",
  className,
  ...props
}: { align?: "start" | "end"; className?: string } & Omit<BasePopover.Popup.Props, "className">) {
  return (
    <BasePopover.Portal>
      <BasePopover.Positioner align={align} sideOffset={4} collisionPadding={8} className="z-50">
        <BasePopover.Popup
          ref={asList}
          className={cn(
            "surface-pop flex max-h-(--available-height) max-w-(--available-width) flex-col overflow-y-auto rounded-xl p-1 outline-none data-open:pop-in",
            className,
          )}
          {...props}
        />
      </BasePopover.Positioner>
    </BasePopover.Portal>
  );
}
