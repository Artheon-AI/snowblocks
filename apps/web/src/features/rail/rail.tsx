import { useRef, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CircleHelp,
  Home,
  PanelsTopLeft,
  Plus,
  Settings,
} from "lucide-react";

import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import type { Navigation } from "@/features/tabs/use-navigation";
import { cn } from "@/lib/utils";
import type { Arrange } from "./arrange";
import { currentTile, RailBlocks, tile } from "./rail-blocks";

export function Rail({
  nav,
  pick,
  settings,
  list,
  arrange,
  add,
  panel,
  close,
  start,
  account,
}: {
  nav: Navigation;
  pick: Navigation["go"];
  /** Give the control to return to when it is not the one in use. */
  settings: (opener: Element | null) => void;
  list: WorkspaceBlocks;
  arrange: Arrange;
  /** Missing for people who cannot add blocks. */
  add: (() => void) | undefined;
  panel?: (panel: "help" | "tabs") => void;
  close: () => void;
  /** Get started, while it is offered. */
  start: ReactNode;
  /** The menu of whoever is signed in. */
  account: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  return (
    <nav
      aria-label="Workspace navigation"
      className="flex w-18 shrink-0 flex-col items-center gap-2 pt-[5px] pb-2"
    >
      {start}
      <button
        type="button"
        aria-label="Home"
        title="Home"
        aria-current={nav.tab.place === "home" ? "page" : undefined}
        onClick={(event) => pick("home", event.metaKey || event.ctrlKey)}
        className={cn(tile, currentTile)}
      >
        <Home />
      </button>
      <div
        ref={scroller}
        className="relative flex w-full min-h-0 flex-1 flex-col items-center gap-2 overflow-x-hidden overflow-y-auto py-1"
      >
        <RailBlocks {...{ nav, pick, list, arrange, add, scroller }} />
        {panel && (
          <>
            {(add || !!list.blocks?.length) && (
              <span aria-hidden className="h-px w-7 shrink-0 bg-hair-2" />
            )}
            <button className={tile} type="button" aria-label="Help" onClick={() => panel("help")}>
              <CircleHelp />
            </button>
            <button
              className={tile}
              type="button"
              aria-label="Open tabs"
              onClick={() => panel("tabs")}
            >
              <PanelsTopLeft />
            </button>
            <button
              className={tile}
              type="button"
              aria-label="New tab"
              onClick={() => pick("home", true)}
            >
              <Plus />
            </button>
            <button
              className={cn(tile, "disabled:opacity-40")}
              type="button"
              aria-label="Back"
              disabled={!nav.tab.back.length}
              onClick={() => {
                nav.step("back");
                close();
              }}
            >
              <ArrowLeft />
            </button>
            <button
              className={cn(tile, "disabled:opacity-40")}
              type="button"
              aria-label="Forward"
              disabled={!nav.tab.forward.length}
              onClick={() => {
                nav.step("forward");
                close();
              }}
            >
              <ArrowRight />
            </button>
          </>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-center gap-0.5">
        <span aria-hidden className="mb-1 h-px w-7 bg-hair-2" />
        <button
          type="button"
          title="Settings"
          aria-label="Settings"
          className={tile}
          onClick={(event) => settings(event.currentTarget)}
        >
          <Settings />
        </button>
        {account}
      </div>
    </nav>
  );
}
