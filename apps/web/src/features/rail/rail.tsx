import { useRef, type ReactNode } from "react";
import { Home, Settings } from "lucide-react";

import crm from "@/assets/marks/crm.svg";
import { Mark } from "@/components/mark";
import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import type { Navigation } from "@/features/tabs/use-navigation";
import { recordIn } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { Arrange } from "./arrange";
import { currentTile, RailBlocks, tile } from "./rail-blocks";

export function Rail({
  nav,
  pick: go,
  settings,
  list,
  arrange,
  add,
  addTitle,
  oneTab = false,
  help,
  start,
  account,
}: {
  nav: Navigation;
  pick: Navigation["go"];
  /** Give the control to return to when it is not the one in use. */
  settings: (opener: Element | null) => void;
  list: WorkspaceBlocks;
  arrange: Arrange;
  add: () => void;
  addTitle: string;
  /** Nothing in it opens a new tab. */
  oneTab?: boolean;
  /** Where the title bar has no room for it. */
  help?: ReactNode;
  /** Get started, while it is offered. */
  start: ReactNode;
  /** The menu of whoever is signed in. */
  account: ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const pick: typeof go = (place, separate) => go(place, separate && !oneTab);
  return (
    <nav
      aria-label="Workspace navigation"
      className="flex w-(--rail-w) shrink-0 flex-col items-center gap-(--rail-gap) pt-(--rail-top) pb-2"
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
      <button
        type="button"
        aria-label="CRM"
        title="CRM"
        aria-current={
          nav.tab.place.startsWith("crm-") || recordIn(nav.tab.place) ? "page" : undefined
        }
        onClick={(event) => pick("crm-companies", event.metaKey || event.ctrlKey)}
        className={cn(tile, currentTile)}
      >
        <Mark src={crm} />
      </button>
      {/* On a phone the end fades, because more blocks may follow just below it. */}
      <div
        ref={scroller}
        className="relative flex w-full min-h-0 flex-1 flex-col items-center gap-(--rail-gap) overflow-x-hidden overflow-y-auto py-1 [scrollbar-width:var(--rail-scrollbar)] max-sm:pb-5 max-sm:[mask-image:linear-gradient(to_top,transparent,#000_1.25rem)]"
      >
        <RailBlocks {...{ nav, pick, oneTab, list, arrange, add, addTitle, scroller }} />
      </div>
      <div className="flex shrink-0 flex-col items-center gap-0.5">
        <span aria-hidden className="mb-1 h-px w-(--rail-rule) bg-hair-2" />
        {help}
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
