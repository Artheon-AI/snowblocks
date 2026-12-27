// PROTOTYPE ONLY. The chrome around the rail and the page list: the title bar (Back, Forward and
// search, then tabs, with help at the right) and the account at the foot of the rail with its
// menu.
import {
  ArrowLeftRight,
  Bot,
  CircleHelp,
  Keyboard,
  LogOut,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
  X,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";

import { Sign } from "../artwork";
import { cn } from "@/lib/utils";

import {
  activateTab,
  closeTab,
  describeAt,
  go,
  openOverlay,
  openSearch,
  openSettings,
  openTab,
  parseAt,
  useBlocks,
  useOnline,
  usePlace,
  useTabs,
  useWorkspace,
} from "../nav";
import { AddressMenu, PhoneAddress } from "../shared/address";
import { HistoryButtons, PlaceIcon } from "../shared/content";
import { WindowButtons } from "../shared/window-buttons";
import { WorkspaceMenuItems } from "../shared/workspace-menu";
import { useProto } from "../state";
import { setTweak, useDark, useTweak } from "../tweaks";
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
        "relative grid size-7 shrink-0 place-items-center rounded-full bg-(--wash-press) text-xs font-semibold text-foreground uppercase",
        className,
      )}
    >
      {Array.from(instance.account.username)[0]}
      <span
        aria-hidden
        className={cn(
          "absolute -right-0.5 -bottom-0.5 size-(--presence,10px) rounded-full border-2 border-(--under,var(--panel))",
          online ? "bg-mark-green" : "bg-text-3",
        )}
      />
    </span>
  );
}

/** Who is signed in, and what is about them and not about the page. */
function MainMenu({ trigger }: { trigger: ReactElement }) {
  const { instance } = useWorkspace();
  const dark = useDark();
  const [state, setState] = useState<"asked" | "failed">();
  const online = useOnline();
  return (
    <DropdownMenu onOpenChange={() => setState(undefined)}>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent side="right" align="end" sideOffset={8} className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex flex-col px-2 py-(--space-1-5) text-sm font-normal text-foreground">
            <strong className="truncate">{instance.account.username}</strong>
            <span className="truncate text-xs text-text-2">
              {instance.kind === "local" ? "This machine" : instance.host}
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <ArrowLeftRight />
              Switch workspace
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-(--pick-w)">
              <WorkspaceMenuItems />
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem onClick={() => openSettings("you/agents")}>
            <Bot />
            Agents
          </DropdownMenuItem>
          <PhoneAddress />
          <DropdownMenuItem onClick={() => go("help/shortcuts")}>
            <Keyboard />
            Keyboard shortcuts
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setTweak("theme", dark ? "light" : "dark")}>
            {dark ? <Sun /> : <Moon />}
            {dark ? "Light theme" : "Dark theme"}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {state === "failed" && (
          <p role="alert" className="px-2 py-(--space-1-5) text-pretty text-destructive">
            Could not confirm that you are logged out. Try again.
          </p>
        )}
        {/* It stays open until the answer is there. */}
        <DropdownMenuItem
          closeOnClick={false}
          onClick={() => {
            setState("asked");
            window.setTimeout(() => {
              if (online) openOverlay("entry/signin");
              else setState("failed");
            }, 500);
          }}
        >
          <LogOut />
          {state === "asked" ? "Logging out…" : "Log out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ---------------------------------------------------------------- the account

/**
 * What closes the rail in every view: the settings cog above your avatar, which opens the account
 * menu. A phone has no title bar, so Help stands there too.
 */
export function AccountRow({ help }: { help?: ReactNode }) {
  const { instance } = useWorkspace();
  const filled = useTweak("navigation") === "filled";
  return (
    <div className="flex flex-col items-center gap-0.5 pt-1 pb-2">
      {help}
      <Tip label="Settings" side="right">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Settings"
          onClick={() => openSettings()}
          className={cn(BAR_BUTTON, "size-(--rail-tile) rounded-(--rail-r)")}
        >
          {filled ? <Sign name="settings" /> : <Settings className="size-[1.125rem]" />}
        </Button>
      </Tip>
      <MainMenu
        trigger={
          <button
            type="button"
            aria-label={`${instance.account.username}, account menu`}
            className="press grid size-(--rail-tile) place-items-center rounded-(--rail-r) outline-none hover:bg-(--wash-on) focus-visible:outline-2 focus-visible:outline-offset-(--rail-focus) focus-visible:outline-ring focus-visible:outline-solid aria-expanded:bg-(--wash-on)"
          >
            <Avatar className="size-(--rail-avatar) text-(length:--rail-avatar-letter) [--presence:var(--rail-presence)]" />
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

/** Help is a place with pages of its own, so its button says when you are there. */
export function HelpButton({
  className,
  expanded,
  onClick,
}: {
  className: string;
  /** On a phone it shows or hides the list of its pages. */
  expanded?: boolean;
  onClick?: () => void;
}) {
  const here = usePlace().kind === "help";
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Help"
      title="Help"
      aria-current={here ? "page" : undefined}
      aria-expanded={expanded}
      onClick={(event) => {
        if (onClick) onClick();
        else go("help", { newTab: event.metaKey || event.ctrlKey });
      }}
      className={cn(
        BAR_BUTTON,
        "aria-[current=page]:bg-(--wash-press) aria-[current=page]:text-foreground",
        className,
      )}
    >
      <CircleHelp />
    </Button>
  );
}

/**
 * Tabs in the title bar, after Back, Forward and search. They stand in the bar on their own and
 * line up with nothing under them, as in Discord's and Wavebox's desktop apps. The open tab is a
 * chip of the sheet's surface. The others are an icon and a name, each as wide as the open one,
 * so the row reads as tabs before you point at it.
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
      // Every tab is the same width. With too many to fit, they share what there is.
      className="flex h-(--bar-item) min-w-0 flex-1 items-stretch gap-0.5 overflow-x-auto no-scrollbar"
    >
      {tabs.map((tab, index) => {
        const about = describeAt(ws, tab.at, blocks);
        const selected = tab.id === active;
        return (
          <div
            key={tab.id}
            role="tab"
            tabIndex={selected ? 0 : -1}
            aria-selected={selected}
            onClick={() => activateTab(tab.id)}
            onAuxClick={(event: MouseEvent) => {
              if (event.button === 1 && tabs.length > 1) closeTab(tab.id);
            }}
            onKeyDown={(event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key === "Enter" || event.key === " ") return activateTab(tab.id);
              const row = [...(strip.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
              if (event.key === "Delete" && tabs.length > 1) {
                (row[index + 1] ?? row[index - 1])?.focus();
                return closeTab(tab.id);
              }
              const target = {
                ArrowLeft: (index + tabs.length - 1) % tabs.length,
                ArrowRight: (index + 1) % tabs.length,
                Home: 0,
                End: tabs.length - 1,
              }[event.key];
              const beside = target === undefined ? undefined : tabs[target];
              if (target === undefined || !beside) return;
              event.preventDefault();
              activateTab(beside.id);
              row[target]?.focus();
            }}
            className={cn(
              "tab group/tab flex max-w-44 min-w-20 flex-1 basis-44 cursor-pointer items-center gap-2 rounded-lg pr-1 pl-2.5 text-sm outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid",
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
                  "relative ml-auto grid size-5 shrink-0 place-items-center rounded-sm after:absolute after:-inset-0.5 text-icon hover:bg-(--wash-press) hover:text-foreground",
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
            "press ml-1 grid size-(--bar-item) shrink-0 place-items-center rounded-lg outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid disabled:opacity-40",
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
  const desktopApp = useTweak("host") === "app";
  return (
    // One bar for the browser and the desktop app. The rail starts under it in both; only the
    // window's own buttons are added in front.
    <header
      data-tauri-drag-region
      className="flex h-(--bar-h) shrink-0 items-center gap-2 pr-(--inset) pl-(--bar-start)"
    >
      {desktopApp && <WindowButtons />}
      <div className="flex shrink-0 items-center">
        <HistoryButtons className="[&>button]:size-(--bar-item)" />
        <Tip label="Search  ⌘K">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Search"
            onClick={() => openSearch()}
            className={cn(BAR_BUTTON, "size-(--bar-item)")}
          >
            <Search />
          </Button>
        </Tip>
      </div>
      <Tabs />
      <div className="ml-auto flex shrink-0 items-center pl-3">
        <AddressMenu className={cn(BAR_BUTTON, "size-(--bar-item)")} />
        <HelpButton className="size-(--bar-item)" />
      </div>
    </header>
  );
}
