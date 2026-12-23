import { Menu } from "@base-ui/react/menu";
import { Move as MoveIcon } from "lucide-react";
import { useRef } from "react";

import { MenuSurface } from "@/components/menu";
import { MoveItems, FolderSubmenu, type Arrange } from "@/components/station/arrange";
import { folderOf } from "@/components/station/layout";
import { Button } from "@/components/ui/button";

/** The same moves on the page of a block, for whoever does not look for them in the rail. */
export function MoveMenu({ id, arrange }: { id: string; arrange: Arrange }) {
  const folder = folderOf(arrange.rail, id);
  const mover = useRef<HTMLButtonElement>(null);
  // The menu is gone by the time a window that it opened closes.
  const here: Arrange = {
    ...arrange,
    settings: (folder) => arrange.settings(folder, mover.current),
  };
  return (
    <Menu.Root>
      <Menu.Trigger ref={mover} render={<Button variant="ghost" className="max-sm:h-11" />}>
        <MoveIcon aria-hidden />
        Move
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={4} collisionPadding={8}>
          <MenuSurface>
            <MoveItems id={id} arrange={here} />
            {folder && <FolderSubmenu folder={folder} arrange={here} />}
          </MenuSurface>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
