import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { useLayoutEffect, useRef } from "react";

import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import type { Navigation } from "@/features/tabs/use-navigation";
import { placeLook } from "./place-look";

/** The tabs of a window that is too narrow to show them in a row. */
export function PhoneTabs({
  nav,
  blocks,
  close,
  finalFocus,
}: {
  nav: Navigation;
  blocks: WorkspaceBlocks["blocks"];
  close: () => void;
  finalFocus: () => HTMLElement | false | null;
}) {
  const list = useRef<HTMLUListElement>(null);
  const tabAt = (index: number) =>
    list.current?.children[index]?.querySelector<HTMLElement>("button");
  /** Where the tab was that they closed. The one there now takes the keyboard. */
  const closed = useRef<number>(undefined);
  useLayoutEffect(() => {
    if (closed.current !== undefined) tabAt(Math.min(closed.current, nav.tabs.length - 1))?.focus();
    closed.current = undefined;
  }, [nav.tabs]);
  return (
    <Dialog.Popup
      initialFocus={() => tabAt(nav.tabs.findIndex((tab) => tab.id === nav.active)) ?? true}
      finalFocus={finalFocus}
      className="fixed top-13 right-2 max-h-[calc(100dvh-4rem)] w-72 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border border-hair bg-popover p-1 shadow-(--sh-pop) outline-none"
    >
      <Dialog.Title className="sr-only">Open tabs</Dialog.Title>
      <ul ref={list} className="flex flex-col gap-0.5">
        {nav.tabs.map((tab, index) => {
          const { title, icon } = placeLook(tab.place, blocks, nav.names);
          const current = tab.id === nav.active;
          return (
            <li
              key={tab.id}
              className="flex items-center rounded-lg has-aria-[current=true]:bg-(--wash-on)"
            >
              <button
                type="button"
                aria-current={current ? "true" : undefined}
                className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 text-left text-base text-text-2 focus-visible:-outline-offset-2 aria-[current=true]:font-medium aria-[current=true]:text-foreground [&>svg]:size-4 [&>svg]:shrink-0"
                onClick={() => {
                  nav.activate(tab.id);
                  close();
                }}
              >
                {icon}
                <span className="truncate">{title}</span>
              </button>
              <button
                type="button"
                aria-label={"Close " + title}
                className="grid size-11 shrink-0 place-items-center rounded-lg text-icon hover:text-foreground focus-visible:-outline-offset-2 [&_svg]:size-4"
                onClick={() => {
                  closed.current = index;
                  nav.close(tab.id);
                }}
              >
                <X />
              </button>
            </li>
          );
        })}
      </ul>
    </Dialog.Popup>
  );
}
