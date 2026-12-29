import { Menu } from "@base-ui/react/menu";
import { ChevronsRightLeft, ListChecks, MoreHorizontal, Table2 } from "lucide-react";

import { MenuItem, menuSurface } from "@/components/menu";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { counted } from "./words";

/** What can be done with a column as a whole. */
export function ColumnMenu({
  name,
  count,
  selectAll,
  asTable,
  fold,
}: {
  name: string;
  count: number;
  /** Missing for whoever only looks. */
  selectAll: (() => void) | undefined;
  /** Only where something ends, which has a tab of its own. */
  asTable: (() => void) | undefined;
  fold: () => void;
}) {
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        data-fold=""
        aria-label={`More for ${name}`}
        className={cn(buttonVariants({ variant: "tool", size: "icon-xs" }), "[&_svg]:size-4")}
      >
        <MoreHorizontal aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="z-50">
          <Menu.Popup className={cn(menuSurface, "w-48 outline-none")}>
            {selectAll && count > 0 && (
              <MenuItem onClick={selectAll}>
                <ListChecks aria-hidden /> Select all {counted(count)}
              </MenuItem>
            )}
            {asTable && (
              <MenuItem onClick={asTable}>
                <Table2 aria-hidden /> All as a table
              </MenuItem>
            )}
            <MenuItem onClick={fold}>
              <ChevronsRightLeft aria-hidden /> Collapse
            </MenuItem>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
