import { ContextMenu } from "@base-ui/react/context-menu";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

export const menuItem =
  "flex min-h-(--menu-h) items-center gap-2 rounded-lg px-2 py-1 outline-none data-highlighted:bg-(--wash-on) max-sm:min-h-11 [&_svg]:size-4";
export const menuSurface =
  "max-h-(--available-height) w-56 overflow-y-auto rounded-xl border border-hair bg-popover p-1 shadow-(--sh-pop)";

export function MenuItem(props: ContextMenu.Item.Props) {
  return <ContextMenu.Item className={menuItem} {...props} />;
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
  icon: ReactNode;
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
        <ContextMenu.Positioner sideOffset={4} collisionPadding={8}>
          <MenuSurface {...(className && { className })}>{children}</MenuSurface>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.SubmenuRoot>
  );
}
