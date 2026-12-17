// PROTOTYPE ONLY. Shell 3, "Tabbed" (Wavebox, Yoji, a browser).
// Everything you open is a tab in a title-bar row across the window. Tabs stay put while you
// move between blocks, and each workspace keeps its own.
// Tweaks: a tab is any page or one block, sidebar or tabs only, a second pane for one record.
// Phone form: an address-bar row with a tab counter that opens a tab switcher.
import {
  ChevronsUpDown,
  Columns2,
  Home,
  Inbox,
  LayoutGrid,
  Plus,
  Search,
  Settings,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ComponentProps } from "react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import {
  activateTab,
  closeTab,
  describeAt,
  go,
  groupBlocks,
  openBlock,
  openOverlay,
  openSettings,
  openTab,
  parseAt,
  useBlocks,
  useDevice,
  useInbox,
  usePlace,
  useTabs,
  useWorkspace,
  type Place,
} from "../nav";
import { Content } from "../shared/content";
import { BlockIcon, OpensOutside, WorkspaceAvatar } from "../shared/identity";
import { SearchButton, UserMenu } from "../shared/menus";
import { WorkspaceMenu } from "../shared/workspace-menu";
import { useProto, type Tab } from "../state";
import { setTweak, useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Separator } from "../ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "../ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { AddFirstBlock, BlocksMenu, NewTabBlocks, TabbedSidebar } from "./tabbed-nav";
import { SplitPane } from "./tabbed-split";

export default function TabbedShell() {
  return useDevice() === "phone" ? <PhoneShell /> : <DesktopShell />;
}

// ---------------------------------------------------------------- desktop

const CHROME_BUTTON =
  "grid size-7 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&>svg]:size-4";

function DesktopShell() {
  const sidebar = useTweak("tab-nav") !== "tabs";
  const split = useTweak("tab-split") === "on";
  const place = usePlace();
  const settingsOpen = useProto((s) => s.settings !== null);
  const { instance } = useWorkspace();

  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar">
      <div className="flex h-[42px] shrink-0 items-center">
        <div
          className={cn(
            "flex shrink-0 items-center",
            sidebar ? "w-[236px] px-2.5" : "gap-0.5 pr-1 pl-2",
          )}
        >
          <WorkspaceSwitch wide={sidebar} />
          {!sidebar && (
            <>
              <Separator orientation="vertical" className="mx-1.5 h-4 self-center!" />
              <BlocksMenu />
            </>
          )}
        </div>
        <TabList />
        <div className="ml-auto flex shrink-0 items-center gap-1 pr-2 pl-3">
          <SearchButton className="hidden h-7 w-44 rounded-lg text-[13px] xl:flex" />
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label="Search and commands"
                  onClick={() => openOverlay("palette")}
                  className={cn(CHROME_BUTTON, "xl:hidden")}
                />
              }
            >
              <Search />
            </TooltipTrigger>
            <TooltipContent side="bottom">Search and commands</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label="Split view"
                  aria-pressed={split}
                  onClick={() => setTweak("tab-split", split ? "off" : "on")}
                  className={cn(
                    CHROME_BUTTON,
                    "hidden lg:grid",
                    split && "bg-sidebar-accent text-foreground",
                  )}
                />
              }
            >
              <Columns2 />
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {split ? "Close split view" : "Keep a record open side by side"}
            </TooltipContent>
          </Tooltip>
          <UserMenu
            side="bottom"
            align="end"
            trigger={
              <button
                type="button"
                aria-label={instance.account.name}
                className="ml-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-sidebar-accent text-[11px] font-medium outline-none hover:bg-background hover:ring-1 hover:ring-border focus-visible:ring-2 focus-visible:ring-ring"
              >
                {instance.account.initials}
              </button>
            }
          />
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        {sidebar && <TabbedSidebar />}
        <div className={cn("flex min-w-0 flex-1 gap-2 pr-2 pb-2", !sidebar && "pl-2")}>
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl bg-background ring-1 ring-border">
            {!sidebar && place.kind === "home" && !settingsOpen && <NewTabBlocks />}
            <Content tabs={false} sections={sidebar ? "shell" : "page"} />
          </div>
          {split && <SplitPane />}
        </div>
      </div>
    </div>
  );
}

function WorkspaceSwitch({ wide }: { wide: boolean }) {
  const { workspace } = useWorkspace();
  return (
    <WorkspaceMenu
      trigger={
        <button
          type="button"
          className={cn(
            "flex h-8 min-w-0 items-center gap-2 rounded-lg px-1.5 text-left outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-sidebar-accent",
            wide ? "w-full" : "max-w-52",
          )}
        >
          <WorkspaceAvatar workspace={workspace} size="sm" />
          <span className="truncate text-[13px] font-semibold">{workspace.name}</span>
          <ChevronsUpDown className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
        </button>
      }
    />
  );
}

// ---------------------------------------------------------------- tab strip

function PlaceIcon({ place, block, tile }: { place: Place; block?: Block; tile?: boolean }) {
  if (place.kind === "home") return <Home className="size-4 shrink-0" />;
  if (place.kind === "inbox") return <Inbox className="size-4 shrink-0" />;
  if (!block) return null;
  return tile ? (
    <BlockIcon block={block} variant="tile" size="sm" className="size-5 [&_svg]:size-3" />
  ) : (
    <BlockIcon block={block} />
  );
}

/** What a tab says. When a tab stands for a block it carries the block's name, not the page's. */
function useTabLabels(): (tab: Tab) => { title: string; context: string; block?: Block } {
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  const blockTabs = useTweak("tab-unit") === "block";
  const { workspace } = useWorkspace();
  return (tab) => {
    const about = describeAt(ws, tab.at, blocks);
    if (blockTabs && about.block) {
      const page = about.title === about.block.name ? workspace.name : about.title;
      return { title: about.block.name, context: page, block: about.block };
    }
    return about;
  };
}

function TabList() {
  const { tabs, active } = useTabs();
  const blockTabs = useTweak("tab-unit") === "block";
  const label = useTabLabels();
  const { unread } = useInbox();
  const strip = useRef<HTMLDivElement>(null);

  useEffect(() => {
    strip.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, tabs.length]);

  return (
    <div className="flex min-w-0 items-center gap-0.5">
      <div
        ref={strip}
        role="tablist"
        aria-label="Open tabs"
        className="flex min-w-0 items-center gap-0.5 overflow-x-auto p-0.5 no-scrollbar"
      >
        {tabs.map((tab) => {
          const about = label(tab);
          const place = parseAt(tab.at);
          const selected = tab.id === active;
          const closable = tabs.length > 1 && (!blockTabs || selected);
          return (
            <div
              key={tab.id}
              role="tab"
              tabIndex={0}
              aria-selected={selected}
              title={`${about.title}, ${about.context}`}
              onClick={() => activateTab(tab.id)}
              onAuxClick={(event) => {
                if (event.button === 1) closeTab(tab.id);
              }}
              onKeyDown={(event) => {
                if (event.target !== event.currentTarget) return;
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  activateTab(tab.id);
                }
              }}
              className={cn(
                "group/tab flex h-7 cursor-default items-center gap-1.5 rounded-lg text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
                blockTabs ? "shrink-0 pr-2.5 pl-1.5" : "w-40 min-w-[4.5rem] shrink pr-1 pl-2.5",
                blockTabs && closable && "pr-1",
                selected
                  ? "bg-background font-medium text-foreground ring-1 ring-border"
                  : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
              )}
            >
              <PlaceIcon
                place={place}
                tile={blockTabs}
                {...(about.block ? { block: about.block } : {})}
              />
              <span className="truncate">{about.title}</span>
              {place.kind === "inbox" && unread > 0 && (
                <span className="text-xs font-normal text-muted-foreground tabular-nums">
                  {unread}
                </span>
              )}
              {closable && (
                <button
                  type="button"
                  aria-label={`Close ${about.title}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    closeTab(tab.id);
                  }}
                  className={cn(
                    "ml-auto size-5 shrink-0 place-items-center rounded-md opacity-60 outline-none hover:bg-muted hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring",
                    // A background tab keeps its whole width for the title until it is pointed at.
                    selected ? "grid" : "hidden group-hover/tab:grid",
                  )}
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-label="New tab"
              onClick={() => openTab("home")}
              className={CHROME_BUTTON}
            />
          }
        >
          <Plus />
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {blockTabs ? "Go to Home to open a block" : "New tab"}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

// ---------------------------------------------------------------- phone

function PhoneShell() {
  const { workspace } = useWorkspace();
  const { tabs } = useTabs();
  const [sheet, setSheet] = useState<"tabs" | "menu" | null>(null);
  const toggle = (name: "tabs" | "menu") => (open: boolean) => setSheet(open ? name : null);

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-12 shrink-0 items-center gap-1 border-b bg-sidebar px-1.5">
        <WorkspaceMenu
          trigger={
            <PhoneButton aria-label={`${workspace.name}, switch workspace`}>
              <WorkspaceAvatar workspace={workspace} />
            </PhoneButton>
          }
        />
        <button
          type="button"
          aria-label={`Search ${workspace.name}`}
          onClick={() => openOverlay("palette")}
          className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-full border bg-background px-3 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Search className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate font-medium">{workspace.name}</span>
        </button>
        <PhoneButton aria-label={`${String(tabs.length)} tabs`} onClick={() => setSheet("tabs")}>
          <span className="grid size-[22px] place-items-center rounded-md border-[1.5px] border-current text-[11px] leading-none font-semibold tabular-nums">
            {tabs.length}
          </span>
        </PhoneButton>
        <PhoneButton aria-label="Blocks and more" onClick={() => setSheet("menu")}>
          <LayoutGrid className="size-[18px]" />
        </PhoneButton>
      </div>
      <Content tabs={false} sections="page" />
      <TabSwitcher open={sheet === "tabs"} onOpenChange={toggle("tabs")} />
      <PhoneMenu open={sheet === "menu"} onOpenChange={toggle("menu")} />
    </div>
  );
}

function PhoneButton({ className, ...props }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-sidebar-accent",
        className,
      )}
    />
  );
}

type SheetProps = { open: boolean; onOpenChange: (open: boolean) => void };

/** The phone's tab strip: every open tab as a row, like the tab overview of a phone browser. */
function TabSwitcher({ open, onOpenChange }: SheetProps) {
  const { workspace } = useWorkspace();
  const { tabs, active } = useTabs();
  const blockTabs = useTweak("tab-unit") === "block";
  const label = useTabLabels();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[82dvh] gap-0 rounded-t-2xl">
        <SheetHeader className="pb-3">
          <SheetTitle>
            {tabs.length} {tabs.length === 1 ? "tab" : "tabs"}
          </SheetTitle>
          <SheetDescription>
            In {workspace.name}. Each workspace keeps its own tabs.
          </SheetDescription>
        </SheetHeader>
        <div
          role="tablist"
          aria-label="Open tabs"
          aria-orientation="vertical"
          className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-3 pb-1"
        >
          {tabs.map((tab) => {
            const about = label(tab);
            const selected = tab.id === active;
            return (
              <div
                key={tab.id}
                className={cn(
                  "flex h-14 shrink-0 items-center rounded-xl border pr-1.5",
                  selected ? "border-foreground/25 bg-accent" : "bg-background",
                )}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    activateTab(tab.id);
                    onOpenChange(false);
                  }}
                  className="flex h-full min-w-0 flex-1 items-center gap-3 rounded-xl pl-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted">
                    <PlaceIcon
                      place={parseAt(tab.at)}
                      {...(about.block ? { block: about.block } : {})}
                    />
                  </span>
                  <span className="flex min-w-0 flex-col leading-tight">
                    <span className={cn("truncate text-sm", selected && "font-medium")}>
                      {about.title}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">{about.context}</span>
                  </span>
                </button>
                {tabs.length > 1 && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Close ${about.title}`}
                    onClick={() => closeTab(tab.id)}
                  >
                    <X />
                  </Button>
                )}
              </div>
            );
          })}
        </div>
        <SheetFooter className="pt-3">
          <Button
            variant="outline"
            size="lg"
            onClick={() => {
              openTab("home");
              onOpenChange(false);
            }}
          >
            <Plus data-icon="inline-start" />
            {blockTabs ? "Open a block from Home" : "New tab"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

const PHONE_ROW =
  "flex h-11 w-full items-center gap-3 rounded-lg px-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [&>svg]:size-[18px] [&>svg]:shrink-0";

/** The phone's way to every block, plus the places the desktop keeps in its chrome. */
function PhoneMenu({ open, onOpenChange }: SheetProps) {
  const { workspace, instance } = useWorkspace();
  const blocks = useBlocks();
  const place = usePlace();
  const { unread } = useInbox();
  const pick = (action: () => void) => () => {
    onOpenChange(false);
    action();
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[86dvh] gap-0 rounded-t-2xl">
        <SheetHeader className="pb-2">
          <SheetTitle>{workspace.name}</SheetTitle>
          <SheetDescription>{instance.host}</SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2 pb-4">
          <div className="flex flex-col">
            <button
              type="button"
              aria-current={place.kind === "home" ? "page" : undefined}
              onClick={pick(() => go("home"))}
              className={cn(PHONE_ROW, place.kind === "home" && "bg-accent font-medium")}
            >
              <span className="grid size-7 place-items-center">
                <Home className="size-[18px]" />
              </span>
              Home
            </button>
            <button
              type="button"
              aria-current={place.kind === "inbox" ? "page" : undefined}
              onClick={pick(() => go("inbox"))}
              className={cn(PHONE_ROW, place.kind === "inbox" && "bg-accent font-medium")}
            >
              <span className="grid size-7 place-items-center">
                <Inbox className="size-[18px]" />
              </span>
              Inbox
              {unread > 0 && (
                <span className="ml-auto pr-1 text-xs text-muted-foreground tabular-nums">
                  {unread}
                </span>
              )}
            </button>
          </div>
          {blocks.length === 0 ? (
            <div className="px-2">
              <AddFirstBlock className="hover:bg-accent" />
            </div>
          ) : (
            groupBlocks(blocks).map(({ group, blocks: members }) => (
              <section key={group} className="flex flex-col">
                <h3 className="flex h-8 items-center px-2 text-xs font-medium text-muted-foreground">
                  {group}
                </h3>
                {members.map((block) => {
                  const here = place.kind === "block" && place.block === block.id;
                  return (
                    <button
                      key={block.id}
                      type="button"
                      aria-current={here ? "page" : undefined}
                      onClick={pick(() => openBlock(block))}
                      className={cn(PHONE_ROW, here && "bg-accent font-medium")}
                    >
                      <BlockIcon
                        block={block}
                        variant="tile"
                        size="sm"
                        className="size-7 rounded-lg"
                      />
                      <span className="truncate">{block.name}</span>
                      {block.kind === "external" ? (
                        <span className="ml-auto pr-1">
                          <OpensOutside />
                        </span>
                      ) : block.unread ? (
                        <span className="ml-auto pr-1 text-xs font-normal text-muted-foreground tabular-nums">
                          {block.unread}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </section>
            ))
          )}
          <div className="flex flex-col border-t pt-3">
            {blocks.length > 0 && (
              <button
                type="button"
                onClick={pick(() => openOverlay("catalogue"))}
                className={cn(PHONE_ROW, "text-muted-foreground")}
              >
                <span className="grid size-7 place-items-center rounded-lg border border-dashed">
                  <Plus className="size-4" />
                </span>
                Add a block
              </button>
            )}
            <button type="button" onClick={pick(() => openSettings())} className={PHONE_ROW}>
              <span className="grid size-7 place-items-center">
                <Settings className="size-[18px]" />
              </span>
              Settings
            </button>
            <UserMenu
              side="top"
              trigger={
                <button type="button" className={cn(PHONE_ROW, "aria-expanded:bg-accent")}>
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-[10px] font-medium">
                    {instance.account.initials}
                  </span>
                  <span className="truncate">{instance.account.name}</span>
                  <span className="ml-auto truncate pr-1 text-xs text-muted-foreground">
                    {instance.account.email}
                  </span>
                </button>
              }
            />
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
