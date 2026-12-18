// PROTOTYPE ONLY. Shell "Live tiles" (phone widgets, a bento grid).
// The sidebar keeps its ordinary rows (workspace, Search, Home, Inbox, Settings, account). Blocks
// sit under them as square tiles, and each tile carries the one thing that matters in its block
// right now, so the sidebar doubles as a status board. A tile stays muted unless it needs the
// person. What a tile says comes from `tiles-data.ts`.
// Tweaks: tile labels, where a block's pages live, tile shape (uniform or bento), how much a tile
// says. The content is an inset panel.
// Phone form: a bottom bar, with the board of tiles in a sheet behind "Blocks".
import { PageIcon } from "../shared/page-icon";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronsUpDown,
  Home,
  Inbox,
  LayoutGrid,
  Pin,
  Plus,
  Search,
  Settings,
} from "lucide-react";
import {
  Fragment,
  useMemo,
  useState,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";

import { ME, type Block } from "../data";
import {
  go,
  openBlock,
  openOverlay,
  openSection,
  openSettings,
  useBlocks,
  useCurrentBlock,
  useDevice,
  useInbox,
  usePinned,
  usePlace,
  useWorkspace,
} from "../nav";
import { Content } from "../shared/content";
import { BlockIcon, OpensOutside, WorkspaceAvatar } from "../shared/identity";
import { UserMenu } from "../shared/menus";
import { StartCard, StartItem } from "../shared/start";
import { BlockPages, PagesColumn, TileGrid, useBlockActive, useTileTweaks } from "../shared/tiles";
import { WorkspaceButton, WorkspaceMenu } from "../shared/workspace-menu";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Kbd } from "../ui/kbd";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../ui/sheet";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "../ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { signalFor, type Signal, type Tone } from "./tiles-data";

const ROW = "text-[13px]";

export default function TilesShell() {
  return useDevice() === "phone" ? <PhoneShell /> : <DesktopShell />;
}

// ---------------------------------------------------------------- what the tiles show

type View = {
  /** The block's name under its icon. */
  labels: boolean;
  /** How much a tile says. */
  says: "words" | "number" | "trend";
  /** Blocks that need the person get a wide tile. */
  bento: boolean;
};

function useView(): View {
  const { labels } = useTileTweaks();
  const says = useTweak("live-says");
  const shape = useTweak("live-shape");
  return {
    labels,
    says: says === "number" || says === "trend" ? says : "words",
    bento: shape === "bento",
  };
}

function useSignals(blocks: Block[]): Map<string, Signal> {
  const ws = useProto((s) => s.ws);
  const inbox = useInbox();
  return useMemo(() => {
    const signals = new Map<string, Signal>();
    for (const block of blocks) {
      const signal = signalFor(block, ws, inbox);
      if (signal) signals.set(block.id, signal);
    }
    return signals;
  }, [blocks, ws, inbox]);
}

const asks = (signal: Signal | null | undefined): signal is Signal =>
  signal != null && signal.tone !== "quiet";

// ---------------------------------------------------------------- one tile

function Dot({ tone, className }: { tone: Tone; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "size-1.5 shrink-0 rounded-full",
        tone === "problem" ? "bg-destructive" : "bg-warning",
        className,
      )}
    />
  );
}

function Trend({ delta }: { delta: number }) {
  if (delta === 0) return null;
  const Arrow = delta > 0 ? ArrowUp : ArrowDown;
  return (
    <span
      className="flex shrink-0 items-center font-normal text-muted-foreground"
      title={`${delta > 0 ? "Up" : "Down"} ${String(Math.abs(delta))} since last week`}
    >
      <Arrow className="size-2.5" aria-hidden />
      {Math.abs(delta)}
    </span>
  );
}

/** The live part of a square tile: a figure and two or three words, on one line. */
function Line({ signal, says, big }: { signal: Signal | null; says: View["says"]; big: boolean }) {
  if (!signal) return <span aria-hidden className="h-4 shrink-0" />;
  const loud = asks(signal);
  const bare = says === "number";
  const text =
    signal.value === undefined
      ? bare
        ? null
        : signal.words
      : bare
        ? String(signal.value)
        : `${String(signal.value)} ${signal.words}`;
  return (
    <span
      className={cn(
        "flex h-4 max-w-full shrink-0 items-center gap-1 leading-none tabular-nums",
        big ? "text-xs" : "text-[11px]",
        loud ? "font-medium text-foreground" : "text-muted-foreground",
      )}
    >
      {loud && <Dot tone={signal.tone} />}
      {text !== null && <span className="truncate">{text}</span>}
      {says === "trend" && signal.delta !== undefined && <Trend delta={signal.delta} />}
    </span>
  );
}

const TILE =
  "group/tile relative flex min-w-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring";

const describe = (block: Block, signal: Signal | null) =>
  [
    block.name,
    block.kind === "external" ? "opens outside Snowblocks" : null,
    signal ? signal.sentence : null,
  ]
    .filter((part) => part !== null)
    .join(", ");

/**
 * A block as a live tile. Same family as `BlockTile`: tinted square icon, name under it, the
 * same radius, hover and active states. The third line is the live part.
 * - "square": icon, name, one line.
 * - "wide": two columns, with the whole sentence. For blocks that need the person (bento).
 * - "icon": the collapsed sidebar. Only the icon, with a dot when the block needs the person.
 */
function LiveTile({
  block,
  signal,
  view,
  form,
  big = false,
  className,
  ...props
}: {
  block: Block;
  signal: Signal | null;
  view: View;
  form: "square" | "wide" | "icon";
  /** Phone size: a larger icon and 12px text. */
  big?: boolean;
} & ComponentProps<"button">) {
  const active = useBlockActive(block);
  const justOpened = useProto((s) => s.handoff?.block === block.id);
  const external = block.kind === "external";
  const text = big ? "text-xs" : "text-[11px]";
  const shared = {
    type: "button",
    "aria-current": active ? "page" : undefined,
    "aria-label": describe(block, signal),
    ...props,
  } as const;

  if (form === "icon") {
    return (
      <button
        {...shared}
        className={cn(
          TILE,
          "size-8 shrink-0 items-center justify-center rounded-lg",
          active && "ring-2 ring-foreground/50",
          className,
        )}
      >
        <BlockIcon block={block} variant="tile" size="md" />
        {asks(signal) && (
          <Dot
            tone={signal.tone}
            className="absolute -top-0.5 -right-0.5 size-2 ring-2 ring-sidebar"
          />
        )}
      </button>
    );
  }

  const name = view.labels && (
    <span
      className={cn(
        "flex max-w-full items-center gap-0.5 leading-tight",
        text,
        active ? "font-medium text-foreground" : "text-foreground/80",
      )}
    >
      <span className="truncate">{block.name}</span>
      {external && <OpensOutside className={cn("size-3", justOpened && "text-foreground")} />}
    </span>
  );

  if (form === "wide") {
    return (
      <button
        {...shared}
        className={cn(
          TILE,
          "col-span-2 items-center gap-2.5 bg-background px-2.5 py-2 text-left ring-1 ring-border hover:ring-foreground/25",
          active && "ring-foreground/40 hover:ring-foreground/40",
          className,
        )}
      >
        <BlockIcon block={block} variant="tile" size={big ? "lg" : "md"} />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          {name}
          {signal && (
            <span className={cn("flex items-start gap-1.5 leading-[1.3] text-foreground", text)}>
              <Dot tone={signal.tone} className="mt-[0.4em]" />
              <span className="line-clamp-2">{signal.sentence}</span>
            </span>
          )}
        </span>
        {!view.labels && external && <OpensOutside className="absolute top-1.5 right-1.5 size-3" />}
      </button>
    );
  }

  // With the name on and only a number to show, the number sits in the corner like a quiet badge.
  const corner = view.labels && view.says === "number";
  return (
    <button
      {...shared}
      className={cn(
        TILE,
        "flex-col items-center gap-1 px-1 pt-2.5 pb-2 text-center hover:bg-sidebar-accent",
        active && "bg-sidebar-accent text-sidebar-accent-foreground",
        className,
      )}
    >
      <BlockIcon block={block} variant="tile" size={big ? "lg" : "md"} className="mb-0.5" />
      {name}
      {!corner && <Line signal={signal} says={view.says} big={big} />}
      {corner && signal && (
        <span
          className={cn(
            "absolute top-1.5 right-1.5 flex h-4 items-center gap-1 leading-none tabular-nums",
            text,
            asks(signal) ? "font-medium text-foreground" : "text-muted-foreground",
          )}
        >
          {asks(signal) && <Dot tone={signal.tone} />}
          {signal.value}
        </span>
      )}
      {!view.labels && external && <OpensOutside className="absolute top-1 right-1 size-3" />}
    </button>
  );
}

/** Tweak "Menu from the tile": the tile opens a menu of the block's pages instead of the block. */
function PagesMenu({
  block,
  signal,
  trigger,
}: {
  block: Block;
  signal: Signal | null;
  trigger: ComponentProps<typeof DropdownMenuTrigger>["render"];
}) {
  const place = usePlace();
  const active = useBlockActive(block);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger {...(trigger ? { render: trigger } : {})} />
      <DropdownMenuContent side="right" align="start" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex flex-col gap-0.5 font-normal">
            <span className="font-medium text-foreground">{block.name}</span>
            {signal && (
              <span className="flex items-center gap-1.5">
                {asks(signal) && <Dot tone={signal.tone} />}
                <span className="truncate">{signal.sentence}</span>
              </span>
            )}
          </DropdownMenuLabel>
          {block.sections.map((section) => {
            const current =
              active &&
              place.kind === "block" &&
              (place.section ?? block.sections[0]?.id) === section.id;
            return (
              <DropdownMenuItem
                key={section.id}
                aria-current={current ? "page" : undefined}
                onClick={() => openSection(block, section.id)}
                className={cn(current && "bg-accent/60 font-medium")}
              >
                <PageIcon id={section.id} />
                <span className="truncate">{section.name}</span>
                {section.count !== undefined && (
                  <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                    {section.count}
                  </span>
                )}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** One tile with whatever goes around it: the pages menu, or a tooltip for what it leaves out. */
function TileSlot({
  block,
  signal,
  view,
  form,
  big = false,
  flyout = false,
  onOpen,
}: {
  block: Block;
  signal: Signal | null;
  view: View;
  form: "square" | "wide" | "icon";
  big?: boolean;
  flyout?: boolean;
  onOpen: (block: Block) => void;
}) {
  const menu = flyout && block.sections.length > 0;
  const tile = (
    <LiveTile
      block={block}
      signal={signal}
      view={view}
      form={form}
      big={big}
      {...(menu ? {} : { onClick: () => onOpen(block) })}
    />
  );
  if (menu) return <PagesMenu block={block} signal={signal} trigger={tile} />;
  // A tooltip only where the tile itself leaves out the name or the words.
  const leavesOut =
    form === "icon" || (form === "square" && (!view.labels || view.says === "number"));
  if (!leavesOut || big) return tile;
  return (
    <Tooltip>
      <TooltipTrigger render={tile} />
      <TooltipContent side="right" className="flex-col items-start gap-0.5">
        <span className="font-medium">
          {block.kind === "external" ? `${block.name}, opens outside Snowblocks` : block.name}
        </span>
        {signal && <span className="opacity-80">{signal.sentence}</span>}
      </TooltipContent>
    </Tooltip>
  );
}

function AddTile({
  view,
  big = false,
  onClick,
}: {
  view: View;
  big?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label="Add a block"
      onClick={onClick}
      className={cn(
        TILE,
        "flex-col items-center gap-1 px-1 pt-2.5 pb-2 text-center text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
      )}
    >
      <span
        className={cn(
          "mb-0.5 grid place-items-center border border-dashed border-foreground/25",
          big ? "size-11 rounded-xl" : "size-8 rounded-lg",
        )}
      >
        <Plus className="size-4" />
      </span>
      {view.labels && (
        <span className={cn("leading-tight", big ? "text-xs" : "text-[11px]")}>Add a block</span>
      )}
    </button>
  );
}

/** The board: every block as a tile, then a tile to add one. */
function Tiles({
  blocks,
  signals,
  view,
  big = false,
  flyout = false,
  onOpen,
  onAdd,
}: {
  blocks: Block[];
  signals: Map<string, Signal>;
  view: View;
  big?: boolean;
  flyout?: boolean;
  onOpen: (block: Block) => void;
  onAdd: () => void;
}) {
  const current = useCurrentBlock();
  const inline = useTweak("tile-pages") === "inline" && !big;
  const settings = useProto((s) => s.settings);
  // Without names and words a tile needs less room, so four fit across.
  const cols = view.labels || view.says !== "number" ? 3 : 4;
  return (
    <TileGrid cols={cols} className="grid-flow-row-dense">
      {blocks.map((block) => {
        const signal = signals.get(block.id) ?? null;
        return (
          <Fragment key={block.id}>
            <TileSlot
              block={block}
              signal={signal}
              view={view}
              form={view.bento && asks(signal) ? "wide" : "square"}
              big={big}
              flyout={flyout}
              onOpen={onOpen}
            />
            {inline && !settings && current?.id === block.id && block.sections.length > 0 && (
              <nav
                aria-label={`${block.name} pages`}
                className="col-span-full rounded-lg bg-background p-1"
              >
                <BlockPages block={block} size="sm" />
              </nav>
            )}
          </Fragment>
        );
      })}
      <AddTile view={view} big={big} onClick={onAdd} />
    </TileGrid>
  );
}

function FirstBlock({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-start gap-3 rounded-xl border border-dashed border-foreground/25 p-3 text-left text-[13px] outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
    >
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-sidebar-accent">
        <Plus className="size-4" />
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="font-medium">Add your first block</span>
        <span className="text-xs text-muted-foreground">
          A block is an app in this workspace: one of ours, or a tool you already use. Each one gets
          a tile here that shows what is waiting in it.
        </span>
      </span>
    </button>
  );
}

// ---------------------------------------------------------------- desktop

function DesktopShell() {
  return (
    <SidebarProvider style={{ "--sidebar-width": "17.5rem" } as CSSProperties}>
      <Sidebar variant="inset" collapsible="icon">
        <SidebarHeader>
          <WorkspaceSlot />
        </SidebarHeader>
        <SidebarContent>
          <ShellPlaces />
          <Board />
          <Pins />
          <PagesBelow />
        </SidebarContent>
        <SidebarFooter>
          <StartCard />
          <Footer />
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset className="min-h-0 min-w-0 overflow-hidden md:shadow-none md:ring-1 md:ring-border">
        <Inset />
      </SidebarInset>
    </SidebarProvider>
  );
}

function Inset() {
  const pages = useTweak("tile-pages");
  const { state } = useSidebar();
  // "Under the grid" and "Sidebar drills in" need the sidebar open. Collapsed, the page lists
  // its own pages so they stay within reach.
  const inShell =
    pages === "panel" ||
    pages === "flyout" ||
    ((pages === "below" || pages === "inline" || pages === "drill") && state === "expanded");
  return (
    <div className="flex min-h-0 flex-1">
      {pages === "panel" && <PagesColumn />}
      <Content
        sections={inShell ? "shell" : "page"}
        leading={<SidebarTrigger className="-ml-1 text-muted-foreground" />}
      />
    </div>
  );
}

function WorkspaceSlot() {
  const { state } = useSidebar();
  return <WorkspaceButton compact={state === "collapsed"} className="w-full" />;
}

function ShellPlaces() {
  const place = usePlace();
  const settingsOpen = useProto((s) => s.settings !== null);
  const { unread, needsYou } = useInbox();
  return (
    <SidebarGroup>
      <SidebarGroupContent>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Search and commands"
              onClick={() => openOverlay("palette")}
              className={cn(ROW, "text-muted-foreground")}
            >
              <Search />
              <span>Search</span>
              <Kbd className="ml-auto group-data-[collapsible=icon]:hidden">⌘K</Kbd>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <StartItem />
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Home"
              isActive={place.kind === "home" && !settingsOpen}
              onClick={() => go("home")}
              className={ROW}
            >
              <Home />
              <span>Home</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Inbox"
              isActive={place.kind === "inbox" && !settingsOpen}
              onClick={() => go("inbox")}
              className={ROW}
            >
              <Inbox />
              <span>Inbox</span>
            </SidebarMenuButton>
            {(unread > 0 || needsYou.length > 0) && (
              <SidebarMenuBadge className="gap-1.5">
                {needsYou.length > 0 && (
                  <span
                    className="size-1.5 rounded-full bg-warning"
                    aria-label={`${String(needsYou.length)} need you`}
                  />
                )}
                {unread > 0 ? unread : null}
              </SidebarMenuBadge>
            )}
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

/** The blocks region of the sidebar: the board, the open block's pages, or the icon column. */
function Board() {
  const blocks = useBlocks();
  const signals = useSignals(blocks);
  const view = useView();
  const pages = useTweak("tile-pages");
  const { state } = useSidebar();
  const current = useCurrentBlock();
  const settingsOpen = useProto((s) => s.settings !== null);
  const here = useProto((s) => `${s.ws}:${s.at}`);
  // "Sidebar drills in": the place the person stepped back out of, to see the board again.
  const [surfaced, setSurfaced] = useState<string | null>(null);
  const open = current && current.sections.length > 0 && !settingsOpen ? current : undefined;
  const add = () => openOverlay("catalogue");
  const openTile = (block: Block) => {
    setSurfaced(null);
    openBlock(block);
  };

  if (state === "collapsed") {
    return (
      <SidebarGroup>
        <SidebarGroupContent className="flex flex-col items-center gap-1.5 pt-1">
          {blocks.map((block) => (
            <TileSlot
              key={block.id}
              block={block}
              signal={signals.get(block.id) ?? null}
              view={view}
              form="icon"
              flyout={pages === "flyout"}
              onOpen={openTile}
            />
          ))}
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label="Add a block"
                  onClick={add}
                  className="grid size-8 shrink-0 place-items-center rounded-lg border border-dashed border-foreground/25 text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                />
              }
            >
              <Plus className="size-4" />
            </TooltipTrigger>
            <TooltipContent side="right">Add a block</TooltipContent>
          </Tooltip>
        </SidebarGroupContent>
      </SidebarGroup>
    );
  }

  if (blocks.length === 0) {
    return (
      <SidebarGroup>
        <SidebarGroupLabel>Blocks</SidebarGroupLabel>
        <SidebarGroupContent>
          <FirstBlock onClick={add} />
        </SidebarGroupContent>
      </SidebarGroup>
    );
  }

  if (pages === "drill" && open && surfaced !== here) {
    const signal = signals.get(open.id) ?? null;
    return (
      <SidebarGroup>
        <SidebarGroupContent className="flex flex-col gap-1">
          <button
            type="button"
            onClick={() => setSurfaced(here)}
            className="flex h-8 items-center gap-2 rounded-md px-2 text-[13px] text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          >
            <ChevronLeft className="size-4" />
            All blocks
          </button>
          <div className="flex items-center gap-2.5 px-2 pt-2 pb-1.5">
            <BlockIcon block={open} variant="tile" size="md" />
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate text-[13px] leading-tight font-semibold">{open.name}</span>
              {signal && (
                <span className="flex items-center gap-1.5 text-[11px] leading-tight text-muted-foreground">
                  {asks(signal) && <Dot tone={signal.tone} />}
                  <span className={cn("truncate", asks(signal) && "text-foreground")}>
                    {signal.sentence}
                  </span>
                </span>
              )}
            </div>
          </div>
          <BlockPages block={open} />
        </SidebarGroupContent>
      </SidebarGroup>
    );
  }

  return (
    <>
      <SidebarGroup>
        <SidebarGroupLabel>Blocks</SidebarGroupLabel>
        <SidebarGroupContent>
          <Tiles
            blocks={blocks}
            signals={signals}
            view={view}
            flyout={pages === "flyout"}
            onOpen={openTile}
            onAdd={add}
          />
        </SidebarGroupContent>
      </SidebarGroup>
    </>
  );
}

function PagesBelow() {
  const block = useCurrentBlock();
  const settings = useProto((s) => s.settings);
  const pages = useTweak("tile-pages");
  const { state } = useSidebar();
  if (state === "collapsed" || settings || pages !== "below" || !block?.sections.length)
    return null;
  return (
    <nav
      aria-label={`${block.name} pages`}
      className="sticky bottom-0 border-t border-sidebar-border bg-sidebar p-2"
    >
      <div className="flex h-8 items-center gap-2 px-2 text-[13px] font-medium">
        <BlockIcon block={block} />
        {block.name}
      </div>
      <BlockPages block={block} />
    </nav>
  );
}

function Pins() {
  const pins = usePinned();
  const blocks = useBlocks();
  const at = useProto((s) => s.at);
  const peek = useProto((s) => s.peek);
  if (pins.length === 0) return null;
  return (
    <SidebarGroup className="group-data-[collapsible=icon]:hidden">
      <SidebarGroupLabel>Pinned</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {pins.map((pin) => {
            const block = blocks.find((entry) => entry.id === pin.block);
            return (
              <SidebarMenuItem key={pin.label}>
                <SidebarMenuButton
                  isActive={at === pin.at && (pin.peek ?? null) === peek && pin.peek !== undefined}
                  onClick={() => go(pin.at, { peek: pin.peek ?? null })}
                  className={ROW}
                >
                  {block ? <BlockIcon block={block} /> : <Pin />}
                  <span>{pin.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function Footer() {
  const settingsOpen = useProto((s) => s.settings !== null);
  const { instance } = useWorkspace();
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          tooltip="Settings"
          isActive={settingsOpen}
          onClick={() => openSettings()}
          className={ROW}
        >
          <Settings />
          <span>Settings</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <UserMenu
          side="top"
          trigger={
            <SidebarMenuButton size="lg" tooltip={instance.account.name}>
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sidebar-accent text-xs font-medium group-data-[collapsible=icon]:size-8">
                {ME.initials}
              </span>
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="truncate text-[13px] font-medium">{instance.account.name}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {instance.account.email}
                </span>
              </span>
            </SidebarMenuButton>
          }
        />
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

// ---------------------------------------------------------------- phone

/**
 * On a phone the board does not fit beside a page, so it moves behind "Blocks" in a bottom bar
 * and opens as a sheet of larger tiles. The workspace stays in every page header. A block's
 * pages are tabs on the page, whatever the "Block pages" tweak says.
 */
function PhoneShell() {
  const { workspace, instance } = useWorkspace();
  const place = usePlace();
  const settingsOpen = useProto((s) => s.settings !== null);
  const { unread, needsYou } = useInbox();
  const [board, setBoard] = useState(false);

  return (
    // The provider is only here so sidebar parts (the "Get started" row and card) can be drawn.
    <SidebarProvider className="h-full min-h-0 flex-col bg-background">
      <Content
        sections="page"
        leading={
          <WorkspaceMenu
            trigger={
              <button
                type="button"
                aria-label={`${workspace.name}, switch workspace`}
                className="-ml-1 flex h-8 shrink-0 items-center gap-1 rounded-lg px-1 outline-none focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-accent"
              >
                <WorkspaceAvatar workspace={workspace} />
                <ChevronsUpDown className="size-3 text-muted-foreground" />
              </button>
            }
          />
        }
      />
      <nav
        aria-label="Main"
        className="grid shrink-0 grid-cols-5 border-t bg-sidebar px-1 pb-[env(safe-area-inset-bottom)]"
      >
        <PhoneTab
          label="Home"
          active={place.kind === "home" && !settingsOpen}
          onClick={() => go("home")}
        >
          <Home />
        </PhoneTab>
        <PhoneTab
          label="Inbox"
          active={place.kind === "inbox" && !settingsOpen}
          onClick={() => go("inbox")}
          mark={
            unread > 0 ? (
              <span className="absolute -top-1 -right-2.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] leading-none font-medium text-primary-foreground tabular-nums">
                {unread}
              </span>
            ) : needsYou.length > 0 ? (
              <span className="absolute -top-0.5 right-1 size-2 rounded-full bg-warning" />
            ) : undefined
          }
        >
          <Inbox />
        </PhoneTab>
        <PhoneTab
          label="Blocks"
          active={place.kind === "block" && !settingsOpen}
          onClick={() => setBoard(true)}
        >
          <LayoutGrid />
        </PhoneTab>
        <PhoneTab label="Search" onClick={() => openOverlay("palette")}>
          <Search />
        </PhoneTab>
        <UserMenu
          side="top"
          align="end"
          trigger={
            <PhoneTab label="You" active={settingsOpen}>
              <span className="grid size-5 place-items-center rounded-full bg-sidebar-accent text-[9px] font-medium text-foreground ring-1 ring-border">
                {instance.account.initials}
              </span>
            </PhoneTab>
          }
        />
      </nav>
      <BoardSheet open={board} onOpenChange={setBoard} />
    </SidebarProvider>
  );
}

function PhoneTab({
  label,
  active = false,
  mark,
  children,
  ...props
}: ComponentProps<"button"> & { label: string; active?: boolean; mark?: ReactNode }) {
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      {...props}
      className={cn(
        "flex h-14 flex-col items-center justify-center gap-1 rounded-lg text-[10px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        active ? "font-medium text-foreground" : "text-muted-foreground",
      )}
    >
      <span
        className={cn(
          "relative grid h-6 w-11 place-items-center rounded-full [&>svg]:size-[18px]",
          active && "bg-sidebar-accent",
        )}
      >
        {children}
        {mark}
      </span>
      {label}
    </button>
  );
}

function BoardSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { workspace } = useWorkspace();
  const blocks = useBlocks();
  const signals = useSignals(blocks);
  const view = useView();
  const waiting = blocks.filter((block) => asks(signals.get(block.id))).length;
  const pick = (action: () => void) => () => {
    onOpenChange(false);
    action();
  };
  const add = pick(() => openOverlay("catalogue"));
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[88dvh] gap-0 rounded-t-2xl bg-sidebar">
        <SheetHeader className="pb-3">
          <SheetTitle>Blocks</SheetTitle>
          <SheetDescription>
            {workspace.name}
            {waiting > 0 && `, ${String(waiting)} ${waiting === 1 ? "needs" : "need"} you`}
          </SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-5">
          <SidebarMenu className="empty:hidden">
            <StartItem />
          </SidebarMenu>
          {blocks.length === 0 ? (
            <FirstBlock onClick={add} />
          ) : (
            <Tiles
              blocks={blocks}
              signals={signals}
              view={view}
              big
              onOpen={(block) => pick(() => openBlock(block))()}
              onAdd={add}
            />
          )}
          <StartCard />
        </div>
      </SheetContent>
    </Sheet>
  );
}
