// PROTOTYPE ONLY. The chrome around the rail and the page list: the title bar (Back and Forward,
// search, tabs, the inbox tray and help) and the account panel at the bottom left with its menu.
import {
  Bot,
  CircleHelp,
  Flag,
  Home,
  Inbox,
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
import { useEffect, useRef, useState, type MouseEvent, type ReactElement } from "react";

import { cn } from "@/lib/utils";

import { AGENT } from "../data";
import {
  activateTab,
  closeTab,
  describeAt,
  go,
  openOverlay,
  openSettings,
  openTab,
  parseAt,
  tabsMode,
  useBlocks,
  useInbox,
  useOnline,
  usePlace,
  useSettingsForm,
  useTabs,
  useWorkspace,
  type InboxView,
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
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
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
 * The menu behind the account panel. With the workspace switcher set to "Bottom panel" it is the
 * one menu for everything (Notion); otherwise workspaces sit one level down, the way Discord
 * tucks Switch Accounts into its profile card.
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
  const everything = useTweak("ws-menu") === "panel";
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
        {everything ? (
          <WorkspaceMenuItems />
        ) : (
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
        )}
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

// ---------------------------------------------------------------- the account panel

function InboxDot() {
  const { unread, needsYou } = useInbox();
  if (unread === 0 && needsYou.length === 0) return null;
  return (
    <span
      aria-hidden
      className="absolute top-1 right-1 size-2 rounded-full bg-primary ring-2 ring-(--panel,var(--frame))"
    />
  );
}

/**
 * The row Discord keeps at the bottom left: who you are, and the settings cog.
 * `compact` is the form for a column as narrow as the rail: the avatar alone.
 */
export function AccountRow({ compact = false }: { compact?: boolean }) {
  const { instance, workspace } = useWorkspace();
  const online = useOnline();
  const showsWorkspace = useTweak("ws-menu") === "panel";
  const inboxHere = useTweak("inbox-at") === "panel";
  const status = online ? `Agent active ${AGENT.lastSeen}` : "Offline";

  if (compact) {
    return (
      <div className="flex h-14 items-center justify-center">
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
    <div className="flex h-14 items-center gap-0.5 px-2">
      <MainMenu
        trigger={
          <button
            type="button"
            aria-label={`${instance.account.name}, account menu`}
            className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-md px-1 text-left outline-none hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-foreground/[0.06]"
          >
            {showsWorkspace ? (
              <WorkspaceAvatar
                workspace={workspace}
                size="lg"
                className="size-8 rounded-lg text-xs"
              />
            ) : (
              <Avatar />
            )}
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-[13px] font-semibold">
                {showsWorkspace ? workspace.name : instance.account.name}
              </span>
              <span className="truncate text-[11px] text-muted-foreground">
                {showsWorkspace ? instance.account.name : status}
              </span>
            </span>
          </button>
        }
      />
      {inboxHere && (
        <Tip label="Inbox">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Inbox"
            onClick={() => go("inbox")}
            className={cn("relative", BAR_BUTTON)}
          >
            <Inbox />
            <InboxDot />
          </Button>
        </Tip>
      )}
      <Tip label="Your settings">
        <Button
          variant="ghost"
          size="icon"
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

function Tip({ label, children }: { label: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

// ---------------------------------------------------------------- the title bar

function InboxRow({ item, onPick }: { item: InboxView; onPick: () => void }) {
  return (
    <button
      type="button"
      onClick={() => {
        onPick();
        go(`inbox/${item.id}`);
      }}
      className="flex w-full items-start gap-2.5 rounded-md px-2 py-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span
        aria-hidden
        className={cn(
          "mt-1.5 size-1.5 shrink-0 rounded-full",
          item.needsYou ? "bg-warning" : item.unread ? "bg-info" : "bg-transparent",
        )}
      />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate text-[13px] font-medium">{item.title}</span>
        <span className="truncate text-xs text-muted-foreground">
          {item.from.name}, {item.when}
        </span>
      </span>
    </button>
  );
}

/** Discord's inbox: a tray in the title bar that opens a short list over the page. */
function InboxTray() {
  const { needsYou, rest, unread } = useInbox();
  const [open, setOpen] = useState(false);
  const fresh = rest.filter((item) => item.unread);
  const close = () => setOpen(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Inbox, ${String(needsYou.length)} need you, ${String(unread)} unread`}
            className={cn("relative", BAR_BUTTON)}
          >
            <Inbox />
            <InboxDot />
          </Button>
        }
      />
      <PopoverContent align="end" sideOffset={8} className="w-96 gap-0 p-0">
        <div className="flex h-11 items-center justify-between border-b px-3">
          <span className="text-sm font-semibold">Inbox</span>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              close();
              go("inbox");
            }}
          >
            Open Inbox
          </Button>
        </div>
        <div className="flex max-h-[26rem] flex-col gap-3 overflow-y-auto p-2">
          {needsYou.length > 0 && (
            <section className="flex flex-col">
              <h3 className="px-2 pb-1 text-xs font-medium text-muted-foreground">Needs you</h3>
              {needsYou.map((item) => (
                <InboxRow key={item.id} item={item} onPick={close} />
              ))}
            </section>
          )}
          {fresh.length > 0 && (
            <section className="flex flex-col">
              <h3 className="px-2 pb-1 text-xs font-medium text-muted-foreground">Unread</h3>
              {fresh.slice(0, 6).map((item) => (
                <InboxRow key={item.id} item={item} onPick={close} />
              ))}
            </section>
          )}
          {needsYou.length === 0 && fresh.length === 0 && (
            <p className="px-2 py-6 text-center text-[13px] text-muted-foreground">
              You are all caught up.
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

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

/** Tabs as Discord draws them: in the title bar, the open one filled, a count of nine at most. */
function Tabs({ homePinned }: { homePinned: boolean }) {
  const { tabs, active } = useTabs();
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  const place = usePlace();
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
      {homePinned && (
        <Tip label="Home">
          <button
            type="button"
            aria-label="Home"
            aria-current={place.kind === "home" ? "page" : undefined}
            onClick={() => go("home")}
            className={cn(
              "grid size-7 shrink-0 place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring",
              BAR_BUTTON,
            )}
          >
            <Home className="size-4" />
          </button>
        </Tip>
      )}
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
      <Tip label={tabs.length >= 9 ? "Nine tabs at most" : "New tab"}>
        <button
          type="button"
          aria-label="New tab"
          disabled={tabs.length >= 9}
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

/** Without tabs the bar names the place you are in, as Discord's does. */
function PlaceName() {
  const ws = useProto((s) => s.ws);
  const at = useProto((s) => s.at);
  const blocks = useBlocks();
  const settings = useSettingsForm();
  const place = parseAt(at);
  const about = describeAt(ws, at, blocks);
  const name =
    settings === "page"
      ? "Settings"
      : place.kind === "block"
        ? (about.block?.name ?? about.title)
        : about.title;
  return (
    <div className="pointer-events-none absolute inset-x-0 flex items-center justify-center gap-2 text-[13px] font-medium text-foreground">
      {settings === "page" ? (
        <Settings className="size-3.5" />
      ) : (
        <PlaceIcon place={place} block={about.block} />
      )}
      <span className="max-w-64 truncate">{name}</span>
    </div>
  );
}

export function TitleBar() {
  const tabs = useProto((s) => tabsMode(s) === "workspace");
  const searchHere = useTweak("search-at") === "titlebar";
  const trayHere = useTweak("inbox-at") === "tray";
  const accountHere = useTweak("panel") === "none";
  const noHomeTile = useTweak("rail-top") === "none";
  const cornerSwitcher = useTweak("ws-menu") === "corner";
  const homeless = noHomeTile && !cornerSwitcher;
  const { instance } = useWorkspace();
  return (
    <header className={cn("relative flex shrink-0 items-center pr-2", tabs ? "h-10" : "h-9")}>
      {/* As wide as the rail, so the arrows sit centred above it. */}
      <div className="flex w-[4.5rem] shrink-0 items-center justify-center">
        <HistoryButtons />
      </div>
      {homeless && !tabs && (
        <Tip label="Home">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Home"
            onClick={() => go("home")}
            className={BAR_BUTTON}
          >
            <Home />
          </Button>
        </Tip>
      )}
      {searchHere && (
        <Tip label="Search  ⌘K">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Search"
            onClick={() => openOverlay("palette")}
            className={BAR_BUTTON}
          >
            <Search />
          </Button>
        </Tip>
      )}
      {tabs ? <Tabs homePinned={homeless} /> : <PlaceName />}
      <div className="relative ml-auto flex shrink-0 items-center gap-0.5 pl-3">
        {trayHere && <InboxTray />}
        <HelpMenu />
        {accountHere && (
          <MainMenu
            side="bottom"
            align="end"
            trigger={
              <button
                type="button"
                aria-label={`${instance.account.name}, account menu`}
                className="ml-1 grid size-7 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Avatar className="size-7 text-[10px] [--panel:var(--frame)]" />
              </button>
            }
          />
        )}
      </div>
    </header>
  );
}
