// PROTOTYPE ONLY. The chrome around the rail and the page list: the title bar (Back and Forward,
// tabs, then search and help at the right) and the account row at the bottom left with its menu.
import {
  Bot,
  CircleHelp,
  Flag,
  Keyboard,
  LogOut,
  MoonStar,
  Newspaper,
  Plus,
  Search,
  Settings,
  Sun,
  X,
} from "lucide-react";
import { useEffect, useRef, type MouseEvent, type ReactElement } from "react";

import { cn } from "@/lib/utils";

import { AGENT } from "../data";
import {
  activateTab,
  closeTab,
  describeAt,
  go,
  openSearch,
  openSettings,
  openTab,
  parseAt,
  useBlocks,
  useOnline,
  useTabs,
  useWorkspace,
} from "../nav";
import { reopenStart, useStart } from "../pages/start-model";
import { HistoryButtons, PlaceIcon } from "../shared/content";
import { WorkspaceAvatar } from "../shared/identity";
import { WorkspaceMenuItems } from "../shared/workspace-menu";
import { useProto } from "../state";
import { setTweak, useTweak } from "../tweaks";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

const BAR_BUTTON = "text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground";

// ---------------------------------------------------------------- the main menu

function Avatar({ className }: { className?: string }) {
  const { instance } = useWorkspace();
  const online = useOnline();
  return (
    <span
      className={cn(
        "relative grid size-8 shrink-0 place-items-center rounded-full bg-foreground/10 text-xs font-medium text-foreground",
        className,
      )}
    >
      {instance.account.initials}
      <span
        aria-hidden
        className={cn(
          "absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-(--panel,var(--background))",
          online ? "bg-success" : "bg-muted-foreground",
        )}
      />
    </span>
  );
}

/**
 * The menu behind the account row. Workspaces sit one level down, the way Discord tucks Switch
 * Accounts into its profile card; the switcher proper is Home's header.
 */
export function MainMenu({
  trigger,
  side = "top",
  align = "start",
}: {
  trigger: ReactElement;
  side?: "top" | "bottom" | "right";
  align?: "start" | "center" | "end";
}) {
  const { instance, workspace } = useWorkspace();
  const theme = useTweak("theme");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent side={side} align={align} sideOffset={10} className="w-80">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center gap-2.5 py-2 font-normal">
            <Avatar className="size-9 [--panel:var(--popover)]" />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate text-sm font-medium text-foreground">
                {instance.account.name}
              </span>
              <span className="truncate">
                {instance.account.email} on {instance.host}
              </span>
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => openSettings("you/agents")}>
            <Bot />
            <span className="flex flex-col">
              Personal agent
              <span className="text-xs text-muted-foreground">
                {AGENT.name}, active {AGENT.lastSeen}
              </span>
            </span>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <WorkspaceAvatar workspace={workspace} size="xs" />
              Switch workspace
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-80">
              <WorkspaceMenuItems />
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => openSettings("you/profile")}>
            <Settings />
            Your settings
            <DropdownMenuShortcut>⌘,</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => openSettings("you/shortcuts")}>
            <Keyboard />
            Keyboard shortcuts
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setTweak("theme", theme === "dark" ? "light" : "dark")}>
            {theme === "dark" ? <Sun /> : <MoonStar />}
            {theme === "dark" ? "Light theme" : "Dark theme"}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem>
            <LogOut />
            Sign out of {instance.host}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ---------------------------------------------------------------- the account row

/**
 * The row Discord keeps at the bottom left: who you are, and the settings cog. It sits under a
 * block's pages. `compact` is the form for the foot of the rail, where there is no list: the same
 * two controls stacked, the cog above the avatar.
 */
export function AccountRow({ compact = false }: { compact?: boolean }) {
  const { instance } = useWorkspace();
  const online = useOnline();
  const status = online ? `Agent · ${AGENT.lastSeen}` : "Offline";
  const detail = online ? `${AGENT.name} was active ${AGENT.lastSeen}` : "You are offline";

  if (compact) {
    return (
      <div className="flex flex-col items-center gap-1 pt-2 pb-2">
        <Tip label="Your settings" side="right">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Your settings"
            onClick={() => openSettings("you/profile")}
            className={cn(BAR_BUTTON, "size-10 rounded-lg")}
          >
            <Settings className="size-[1.125rem]" />
          </Button>
        </Tip>
        <MainMenu
          side="right"
          align="end"
          trigger={
            <button
              type="button"
              aria-label={`${instance.account.name}, account menu`}
              className="grid size-10 place-items-center rounded-lg outline-none hover:bg-foreground/[0.07] focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-foreground/[0.07]"
            >
              <Avatar />
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="flex h-14 items-center gap-0.5 pr-2 pl-1.5">
      <MainMenu
        trigger={
          <button
            type="button"
            aria-label={`${instance.account.name}, account menu`}
            className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-md px-1 text-left outline-none hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-foreground/[0.06]"
          >
            <Avatar />
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-[13px] font-semibold">{instance.account.name}</span>
              <span className="truncate text-[11px] text-muted-foreground" title={detail}>
                {status}
              </span>
            </span>
          </button>
        }
      />
      <Tip label="Your settings">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Your settings"
          onClick={() => openSettings("you/profile")}
          className={BAR_BUTTON}
        >
          <Settings />
        </Button>
      </Tip>
    </div>
  );
}

function Tip({ label, side, children }: { label: string; side?: "right"; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent {...(side ? { side } : {})}>{label}</TooltipContent>
    </Tooltip>
  );
}

// ---------------------------------------------------------------- the title bar

function HelpMenu() {
  const start = useStart();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label="Help" className={BAR_BUTTON}>
            <CircleHelp />
          </Button>
        }
      />
      <DropdownMenuContent align="end" sideOffset={8} className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => openSettings("you/shortcuts")}>
            <Keyboard />
            Keyboard shortcuts
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => openSettings("instance/updates")}>
            <Newspaper />
            What's new
          </DropdownMenuItem>
          {!start.showing && (
            <DropdownMenuItem
              onClick={() => {
                reopenStart();
                go("start");
              }}
            >
              <Flag />
              Show Get started again
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Tabs in the title bar, beside Back and Forward. They follow a browser's: the open one filled. */
function Tabs() {
  const { tabs, active } = useTabs();
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    strip.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [active, tabs]);
  return (
    <div
      ref={strip}
      role="tablist"
      aria-label="Open tabs"
      className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto pl-1 no-scrollbar"
    >
      {tabs.map((tab, index) => {
        const about = describeAt(ws, tab.at, blocks);
        const selected = tab.id === active;
        const beforeSelected = tabs[index + 1]?.id === active;
        return (
          <div
            key={tab.id}
            role="tab"
            tabIndex={0}
            aria-selected={selected}
            onClick={() => activateTab(tab.id)}
            onAuxClick={(event: MouseEvent) => {
              if (event.button === 1 && tabs.length > 1) closeTab(tab.id);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") activateTab(tab.id);
            }}
            className={cn(
              "group/tab relative flex h-7 max-w-52 min-w-20 flex-1 basis-44 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected
                ? "bg-background font-medium text-foreground shadow-xs ring-1 ring-foreground/10"
                : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
              // A hairline between two tabs that are both at rest.
              !selected &&
                !beforeSelected &&
                index < tabs.length - 1 &&
                "after:absolute after:top-1.5 after:-right-px after:bottom-1.5 after:w-px after:bg-foreground/10 hover:after:hidden",
            )}
          >
            <PlaceIcon place={parseAt(tab.at)} block={about.block} />
            <span className="truncate">{about.title}</span>
            {tabs.length > 1 && (
              <button
                type="button"
                aria-label={`Close ${about.title}`}
                onClick={(event) => {
                  event.stopPropagation();
                  closeTab(tab.id);
                }}
                className={cn(
                  "ml-auto grid size-4 shrink-0 place-items-center rounded hover:bg-foreground/10",
                  selected
                    ? "opacity-60 hover:opacity-100"
                    : "opacity-0 group-hover/tab:opacity-60",
                )}
              >
                <X className="size-3" />
              </button>
            )}
          </div>
        );
      })}
      <Tip label="New tab">
        <button
          type="button"
          aria-label="New tab"
          onClick={() => openTab("home")}
          className={cn(
            "ml-0.5 grid size-7 shrink-0 place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40",
            BAR_BUTTON,
          )}
        >
          <Plus className="size-4" />
        </button>
      </Tip>
    </div>
  );
}

export function TitleBar() {
  return (
    <header className="relative flex h-10 shrink-0 items-center pr-2">
      {/* As wide as the rail, so the arrows sit centred above it. */}
      <div className="flex w-[4.5rem] shrink-0 items-center justify-center">
        <HistoryButtons />
      </div>
      <Tabs />
      <div className="ml-auto flex shrink-0 items-center gap-0.5 pl-3">
        <Tip label="Search  ⌘K">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Search"
            onClick={() => openSearch()}
            className={BAR_BUTTON}
          >
            <Search />
          </Button>
        </Tip>
        <HelpMenu />
      </div>
    </header>
  );
}
