// PROTOTYPE ONLY. Home: a place of its own, the way direct messages are in Discord. It has no
// page list. Its header is the workspace's name and opens the workspace switcher, and the page
// stays quiet because an agent is going to live here later. "home" picks one of eight ways to
// fill it (home-views.tsx). The numbers and the activity feed of earlier rounds are either gone
// or one tab away ("home-tabs"). An empty workspace shows HomeFirst.
import { ChevronDown, Home } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { useBlocks, useWorkspace } from "../nav";
import { PageHeader } from "../shared/content";
import { WorkspaceAvatar } from "../shared/identity";
import { StartHomeCard } from "../shared/start";
import { WorkspaceMenu } from "../shared/workspace-menu";
import { useTweak } from "../tweaks";
import HomeDashboard from "./home-dashboard";
import HomeFeed from "./home-feed";
import HomeFirst from "./home-first";
import {
  HomeActive,
  HomeAsk,
  HomeBlank,
  HomeBlocks,
  HomeLine,
  HomeRecents,
  HomeSearch,
  HomeWork,
} from "./home-views";
import { useStart } from "./start-model";

const TABS = [
  { id: "home", label: "Home" },
  { id: "numbers", label: "Numbers" },
  { id: "activity", label: "Activity" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export default function HomePage() {
  const view = useTweak("home");
  const tabbed = useTweak("home-tabs") === "on";
  // With sessions listed, the workspace switcher heads that list, as it would a block's pages.
  const listed = useTweak("home-list") === "sessions";
  const onboarding = useTweak("onboarding");
  const blocks = useBlocks();
  const start = useStart();
  const [picked, setPicked] = useState<TabId>("home");
  const empty = blocks.length === 0;
  const tab = tabbed && !empty ? picked : "home";
  // "On Home": the checklist is Home until it is finished or skipped.
  const checklist = start.showing && onboarding === "home";

  return (
    <>
      <PageHeader
        title={listed ? "Home" : <span className="sr-only">Home</span>}
        icon={listed ? <Home className="size-4 shrink-0 text-muted-foreground" /> : undefined}
        inline={
          <>
            {!listed && <WorkspaceTitle />}
            {tabbed && !empty && <Tabs tab={tab} onPick={setPicked} />}
          </>
        }
      />
      <div className="flex min-h-0 flex-1 flex-col">
        {checklist ? (
          <Checklist />
        ) : empty ? (
          <HomeFirst />
        ) : tab === "numbers" ? (
          <HomeDashboard />
        ) : tab === "activity" ? (
          <HomeFeed />
        ) : view === "search" ? (
          <HomeSearch />
        ) : view === "blank" ? (
          <HomeBlank />
        ) : view === "ask" ? (
          <HomeAsk />
        ) : view === "recents" ? (
          <HomeRecents />
        ) : view === "work" ? (
          <HomeWork />
        ) : view === "active" ? (
          <HomeActive />
        ) : view === "blocks" ? (
          <HomeBlocks />
        ) : (
          <HomeLine />
        )}
      </div>
    </>
  );
}

/** Discord's server header, on Home's own page: the workspace's name opens the switcher. */
function WorkspaceTitle() {
  const { workspace } = useWorkspace();
  return (
    <WorkspaceMenu
      alignOffset={-4}
      trigger={
        <button
          type="button"
          aria-label={`${workspace.name}, switch workspace`}
          className="-ml-1.5 flex h-8 min-w-0 items-center gap-2 rounded-md px-1.5 text-[15px] font-semibold outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-muted"
        >
          <WorkspaceAvatar workspace={workspace} size="sm" />
          <span className="truncate">{workspace.name}</span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </button>
      }
    />
  );
}

function Tabs({ tab, onPick }: { tab: TabId; onPick: (tab: TabId) => void }) {
  return (
    <div role="tablist" aria-label="Home views" className="flex shrink-0 items-center gap-0.5">
      <span aria-hidden className="mx-2 h-4 w-px bg-border" />
      {TABS.map((entry) => (
        <button
          key={entry.id}
          type="button"
          role="tab"
          aria-selected={tab === entry.id}
          onClick={() => onPick(entry.id)}
          className={cn(
            "h-7 shrink-0 rounded-md px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
            tab === entry.id
              ? "bg-muted font-medium text-foreground"
              : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
          )}
        >
          {entry.label}
        </button>
      ))}
    </div>
  );
}

function Checklist() {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div
        className="mx-auto flex w-full max-w-[44rem] flex-col px-5 pt-8 sm:px-8"
        style={{ paddingBottom: "calc(var(--corner, 0px) + 2.5rem)" }}
      >
        <StartHomeCard />
      </div>
    </div>
  );
}
