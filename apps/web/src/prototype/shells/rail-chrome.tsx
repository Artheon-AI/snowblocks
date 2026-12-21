// PROTOTYPE ONLY. The chrome around the rail and the page list: the title bar (Back and Forward,
// tabs, then search and help at the right) and the account at the foot of the rail with its menu.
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
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

const BAR_BUTTON = "text-icon hover:bg-(--wash-on) hover:text-foreground";

// ---------------------------------------------------------------- the main menu

function Avatar({ className }: { className?: string }) {
  const { instance } = useWorkspace();
  const online = useOnline();
  return (
    <span
      className={cn(
        "relative grid size-7 shrink-0 place-items-center rounded-full bg-(--wash-press) text-[0.6875rem] font-semibold text-foreground",
        className,
      )}
    >
      {instance.account.initials}
      <span
        aria-hidden
        className={cn(
          "absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-(--under,var(--panel))",
          online ? "bg-mark-green" : "bg-text-3",
        )}
      />
    </span>
  );
}

/**
 * The menu behind your avatar. Workspaces sit one level down, the way Discord tucks Switch
 * Accounts into its profile card; the switcher proper is Home's header. Settings are not in it:
 * the cog above the avatar opens them.
 */
function MainMenu({
  trigger,
  side,
  align,
}: {
  trigger: ReactElement;
  side: "top" | "bottom" | "right";
  align: "start" | "center" | "end";
}) {
  const { instance, workspace } = useWorkspace();
  const theme = useTweak("theme");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent side={side} align={align} sideOffset={10} className="w-80">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center gap-2.5 py-2 font-normal">
            <Avatar className="size-9 text-xs [--under:var(--popover)]" />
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

// ---------------------------------------------------------------- the account

/**
 * Who you are, at the foot of the rail in every view: the settings cog above your avatar. The
 * avatar opens the account menu. Settings are reached from the cog, so the menu does not repeat
 * them.
 */
export function AccountRow() {
  const { instance } = useWorkspace();
  return (
    <div className="flex flex-col items-center gap-0.5 pt-1.5 pb-2">
      <Tip label="Your settings" side="right">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Your settings"
          onClick={() => openSettings("you/profile")}
          className={cn(BAR_BUTTON, "size-10 rounded-(--r-tile)")}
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
            className="press grid size-10 place-items-center rounded-(--r-tile) outline-none hover:bg-(--wash-on) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid aria-expanded:bg-(--wash-on)"
          >
            <Avatar />
          </button>
        }
      />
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

/**
 * Tabs in the title bar, beside Back and Forward. The open tab is part of the sheet under it:
 * the same surface, joined at the foot, so it never has to line up with anything. The others
 * are their names until you point at them.
 */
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
      // The strip starts at the sheet's left edge and a tab is as wide as the page list, so the
      // first tab stands exactly over the list and the second opens where the page does. With
      // too many to fit, they share the width. The strip hangs below the bar so the open tab
      // covers the sheet's top edge.
      className="-mb-0.5 flex h-9 min-w-0 flex-1 items-stretch overflow-x-auto no-scrollbar [--tab-w:var(--list-w,240px)]"
    >
      {tabs.map((tab) => {
        const about = describeAt(ws, tab.at, blocks);
        const selected = tab.id === active;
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
              "tab group/tab flex max-w-(--tab-w) min-w-20 flex-1 basis-(--tab-w) cursor-pointer items-center gap-2.5 pr-1.5 pb-[3px] pl-4 text-sm outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid",
              selected
                ? "font-medium text-foreground"
                : "text-text-2 hover:text-foreground [&>svg]:text-icon",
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
                  "ml-auto grid size-5 shrink-0 place-items-center rounded-sm text-icon hover:bg-(--wash-press) hover:text-foreground",
                  selected ? "" : "opacity-0 group-hover/tab:opacity-100",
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
            "press mb-1 ml-1 grid size-7 shrink-0 place-items-center self-end rounded-lg outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid disabled:opacity-40",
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
    // Everything in the bar stands on the sheet: the controls 2px above it, the open tab on it.
    <header className="relative z-10 flex h-10 shrink-0 items-end pr-(--inset)">
      {/* As wide as the rail, so the arrows sit centred above it. */}
      <div className="flex w-[4.5rem] shrink-0 items-center justify-center pb-0.5">
        <HistoryButtons />
      </div>
      <Tabs />
      <div className="ml-auto flex shrink-0 items-center gap-0.5 pb-0.5 pl-3">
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
