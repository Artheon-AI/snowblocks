// PROTOTYPE ONLY. Home: the place Discord gives to direct messages. It keeps the frame and
// changes what is in it. Five views of the workspace (block cards, numbers, today, recents,
// what changed) sit as tabs beside the title, the way Online, All and Pending do on Discord's
// Friends page, or one of them is the whole page ("home-shape"). A panel on the right shows what
// is happening now, in place of Discord's Active Now. Empty workspaces show HomeFirst.
import { Home } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { AGENT } from "../data";
import { openRecord, useActivity, useBlocks, useDevice, useOnline } from "../nav";
import { PageHeader } from "../shared/content";
import { ActorAvatar } from "../shared/identity";
import { useTweak } from "../tweaks";
import HomeCards from "./home-cards";
import HomeDashboard from "./home-dashboard";
import HomeFeed from "./home-feed";
import HomeFirst from "./home-first";
import HomeRecent from "./home-recent";
import HomeToday from "./home-today";

const VIEWS = [
  { id: "cards", label: "Blocks" },
  { id: "dashboard", label: "Numbers" },
  { id: "today", label: "Today" },
  { id: "recent", label: "Recents" },
  { id: "feed", label: "What changed" },
] as const;

type ViewId = (typeof VIEWS)[number]["id"];

export default function HomePage() {
  const opensOn = useTweak("home");
  const tabbed = useTweak("home-shape") !== "one";
  const aside = useTweak("home-aside") !== "off";
  const blocks = useBlocks();
  const phone = useDevice() === "phone";
  // A tab picked by hand holds until the "Home opens on" tweak names another.
  const [picked, setPicked] = useState<{ view: ViewId; under: string } | null>(null);
  const start = VIEWS.some((entry) => entry.id === opensOn) ? (opensOn as ViewId) : "cards";
  const view = tabbed && picked?.under === opensOn ? picked.view : start;
  const empty = blocks.length === 0;

  return (
    <>
      <PageHeader
        title="Home"
        icon={<Home className="size-4 shrink-0 text-muted-foreground" />}
        inline={
          tabbed && !empty && !phone ? (
            <ViewTabs view={view} onPick={(next) => setPicked({ view: next, under: opensOn })} />
          ) : undefined
        }
        below={
          tabbed && !empty && phone ? (
            <div className="overflow-x-auto px-3 pb-2 no-scrollbar">
              <ViewTabs view={view} onPick={(next) => setPicked({ view: next, under: opensOn })} />
            </div>
          ) : undefined
        }
      />
      <div className="@container/home flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {empty ? (
            <HomeFirst />
          ) : view === "dashboard" ? (
            <HomeDashboard />
          ) : view === "today" ? (
            <HomeToday />
          ) : view === "recent" ? (
            <HomeRecent />
          ) : view === "feed" ? (
            <HomeFeed />
          ) : (
            <HomeCards />
          )}
        </div>
        {aside && !empty && <HappeningNow />}
      </div>
    </>
  );
}

function ViewTabs({ view, onPick }: { view: ViewId; onPick: (view: ViewId) => void }) {
  return (
    <div role="tablist" aria-label="Home views" className="ml-2 flex shrink-0 items-center gap-0.5">
      <span aria-hidden className="mr-2 h-4 w-px bg-border" />
      {VIEWS.map((entry) => (
        <button
          key={entry.id}
          type="button"
          role="tab"
          aria-selected={view === entry.id}
          onClick={() => onPick(entry.id)}
          className={cn(
            "h-7 shrink-0 rounded-md px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
            view === entry.id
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

/** Discord's Active Now, pointed at work: the agent, the automations and the team, live. */
function HappeningNow() {
  const activity = useActivity().slice(0, 7);
  const online = useOnline();
  return (
    <aside
      aria-label="Happening now"
      className="hidden w-72 shrink-0 flex-col gap-4 overflow-y-auto border-l px-4 py-5 @5xl/home:flex"
    >
      <h2 className="text-sm font-semibold">Happening now</h2>
      <div className="flex items-start gap-2.5 rounded-lg border p-3">
        <ActorAvatar who={{ type: "agent", name: AGENT.name }} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="flex items-center gap-1.5 text-[13px] font-medium">
            {AGENT.name}
            <span
              aria-hidden
              className={cn("size-1.5 rounded-full", online ? "bg-success" : "bg-muted-foreground")}
            />
          </span>
          <span className="text-xs text-muted-foreground">
            Your agent, connected through Snowblocks MCP. Active {AGENT.lastSeen}.
          </span>
        </div>
      </div>
      {activity.length === 0 ? (
        <div className="flex flex-col gap-1 rounded-lg border border-dashed p-3 text-center">
          <span className="text-[13px] font-medium">It is quiet for now</span>
          <span className="text-xs text-muted-foreground">
            When your agent, an automation or a teammate changes something, it shows here.
          </span>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {activity.map((item) => (
            <li key={item.id} className="flex items-start gap-2.5">
              <ActorAvatar who={item.who} size="sm" className="mt-0.5" />
              <div className="flex min-w-0 flex-col gap-0.5 text-[13px]">
                {item.record ? (
                  <button
                    type="button"
                    onClick={() => openRecord(item.record ?? "")}
                    className="text-left leading-snug outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="font-medium">{item.who.name}</span> {item.text}
                  </button>
                ) : (
                  <span className="leading-snug">
                    <span className="font-medium">{item.who.name}</span> {item.text}
                  </span>
                )}
                <span className="text-xs text-muted-foreground">{item.when}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
