import { ContextMenu } from "@base-ui/react/context-menu";
import { Check, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export const menuItem =
  "flex min-h-(--menu-h) items-center gap-2 rounded-lg px-2 py-1 outline-none data-highlighted:bg-(--wash-on) max-sm:min-h-11 [&_svg]:size-4 [&_svg]:text-icon";
export const menuSurface =
  "max-h-(--available-height) w-56 overflow-y-auto rounded-xl border border-hair bg-popover p-1 shadow-(--sh-pop)";

export function MenuItem({
  tone,
  ...props
}: ContextMenu.Item.Props & {
  /** It takes something away. */
  tone?: "danger" | undefined;
}) {
  return (
    <ContextMenu.Item
      className={cn(
        menuItem,
        tone && "text-destructive data-highlighted:bg-destructive/10 [&_svg]:text-destructive",
      )}
      {...props}
    />
  );
}
/** What the ones below it are about. */
export const MenuLabel = ({ children }: { children: ReactNode }) => (
  <ContextMenu.GroupLabel className="px-2 pt-1.5 pb-1 text-xs font-medium text-text-3">
    {children}
  </ContextMenu.GroupLabel>
);
/** The letter that does the same. */
export const MenuKey = ({ children }: { children: ReactNode }) => (
  <kbd aria-hidden className="ml-auto pl-3 font-sans text-xs text-text-3">
    {children}
  </kbd>
);
/** One of several, of which one counts. */
export function MenuChoice({ children, ...props }: ContextMenu.RadioItem.Props) {
  return (
    <ContextMenu.RadioItem closeOnClick className={menuItem} {...props}>
      {children}
      <ContextMenu.RadioItemIndicator className="ml-auto pl-2">
        <Check aria-hidden />
      </ContextMenu.RadioItemIndicator>
    </ContextMenu.RadioItem>
  );
}
export const MenuRule = () => <ContextMenu.Separator className="mx-2 my-1 h-px bg-hair" />;
export function MenuSurface({ children, ...props }: ContextMenu.Popup.Props) {
  return (
    <ContextMenu.Popup className={menuSurface} {...props}>
      {children}
    </ContextMenu.Popup>
  );
}
export function Submenu({
  label,
  icon,
  children,
  opened,
  className,
}: {
  label: string;
  icon?: ReactNode;
  children: ReactNode;
  opened?: () => void;
  /** Instead of the usual surface. */
  className?: string;
}) {
  return (
    <ContextMenu.SubmenuRoot onOpenChange={(open) => open && opened?.()}>
      <ContextMenu.SubmenuTrigger className={menuItem}>
        {icon}
        <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
        <ChevronRight aria-hidden />
      </ContextMenu.SubmenuTrigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner sideOffset={4} collisionPadding={8} className="z-50">
          <MenuSurface {...(className && { className })}>{children}</MenuSurface>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.SubmenuRoot>
  );
}
