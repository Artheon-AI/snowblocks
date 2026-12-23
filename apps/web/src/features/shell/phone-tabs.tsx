import { X } from "lucide-react";

import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import { tile } from "@/features/rail/rail-blocks";
import type { Navigation } from "@/features/tabs/use-navigation";
import { placeLook } from "./place-look";

export function PhoneTabs({
  nav,
  blocks,
  close,
}: {
  nav: Navigation;
  blocks: WorkspaceBlocks["blocks"];
  close: () => void;
}) {
  return (
    <nav aria-label="Open tabs" className="flex-1 overflow-y-auto bg-panel p-2">
      {nav.tabs.map((tab) => {
        const { title, icon } = placeLook(tab.place, blocks);
        return (
          <div key={tab.id} className="flex items-center">
            <button
              type="button"
              aria-current={tab.id === nav.active}
              className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 aria-current:bg-(--wash-on) [&>svg]:size-4 [&>svg]:shrink-0"
              onClick={() => {
                nav.activate(tab.id);
                close();
              }}
            >
              {icon}
              <span className="truncate">{title}</span>
            </button>
            {nav.tabs.length > 1 && (
              <button
                type="button"
                className={tile}
                aria-label={"Close " + title}
                onClick={() => nav.close(tab.id)}
              >
                <X />
              </button>
            )}
          </div>
        );
      })}
    </nav>
  );
}
