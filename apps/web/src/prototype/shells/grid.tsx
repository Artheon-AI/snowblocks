// PROTOTYPE ONLY. Shell 4, "Block grid": the Sidebar shell with blocks drawn as a grid of tiles.
// Workspace, Search, Home, Inbox, Pinned, Settings and the account stay ordinary sidebar rows.
// Tweaks: two or three columns, names on or off, tinted icon or outlined card, five ways to
// group a dozen blocks, and six places for a block's pages (Companies, People, Deals).
// Collapsed: one column of small tiles. Phone: the sidebar is a drawer, tiles always carry their
// name and get one more column, a tap closes the drawer and pages are tabs above the content.
import { PageIcon } from "../shared/page-icon";
import { ChevronLeft, ChevronRight, Home, Inbox, Pin, Plus, Search, Settings } from "lucide-react";
import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";

import { ME, type Block } from "../data";
import {
  go,
  groupBlocks,
  openBlock,
  openOverlay,
  openSection,
  openSettings,
  useBlocks,
  useCurrentBlock,
  useInbox,
  usePinned,
  usePlace,
  useWorkspace,
} from "../nav";
import { Content } from "../shared/content";
import { BlockIcon } from "../shared/identity";
import { UserMenu } from "../shared/menus";
import { StartCard, StartItem } from "../shared/start";
import {
  AddTile,
  BlockPages,
  BlockTile,
  FolderTile,
  PagesColumn,
  TileGrid,
  TileTray,
  useTileTweaks,
  type TileLook,
  type TileSize,
} from "../shared/tiles";
import { WorkspaceButton } from "../shared/workspace-menu";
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
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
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

const ROW = "text-[13px]";

type PagesMode = "below" | "inline" | "panel" | "tabs" | "drill" | "flyout";
const PAGES_MODES: PagesMode[] = ["below", "inline", "panel", "tabs", "drill", "flyout"];

type Grouping = "sections" | "none" | "dividers" | "folders" | "pinned";
const GROUPINGS: Grouping[] = ["sections", "none", "dividers", "folders", "pinned"];

/** The blocks this person opens most, in order. Stands in for real usage. */
const FAVOURITES = ["crm", "outreach", "leads", "projects", "automations", "knowledge", "booking"];

/** Lets a tile tell the shell that the person picked a block, so a drilled sidebar drills again. */
const PickContext = createContext<() => void>(() => {});

export default function GridShell() {
  // Three tiles with their names need a little more room than the Sidebar shell's rows.
  const width = useTileTweaks().cols === 3 ? "16rem" : "15.25rem";
  return (
    <SidebarProvider style={{ "--sidebar-width": width } as CSSProperties}>
      <Shell />
    </SidebarProvider>
  );
}

function Shell() {
  const mode = usePagesMode();
  const at = useProto((s) => s.at);
  const block = useOpenBlock();
  // "Sidebar drills in": the place where the person asked for the grid back. Moving on drills again.
  const [gridAt, setGridAt] = useState<string | null>(null);
  const drilled = mode === "drill" && block !== undefined && gridAt !== at;
  const pick = useCallback(() => setGridAt(null), []);

  return (
    <PickContext.Provider value={pick}>
      <Sidebar variant="inset" collapsible="icon">
        <SidebarHeader>
          <WorkspaceSlot />
        </SidebarHeader>
        <SidebarContent>
          <ShellPlaces />
          {drilled ? (
            <Drill block={block} onBack={() => setGridAt(at)} />
          ) : (
            <>
              <Pins />
              <Blocks />
              {mode === "below" && block && <PagesBelow block={block} />}
            </>
          )}
        </SidebarContent>
        <SidebarFooter>
          <StartCard />
          <Footer />
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset className="min-h-0 min-w-0 overflow-hidden md:shadow-none md:ring-1 md:ring-border">
        <div className="flex min-h-0 flex-1">
          {mode === "panel" && <PagesColumn className="w-44" />}
          <Content
            sections={mode === "tabs" ? "page" : "shell"}
            leading={<SidebarTrigger className="-ml-1 text-muted-foreground" />}
          />
        </div>
      </SidebarInset>
    </PickContext.Provider>
  );
}

// ---------------------------------------------------------------- what the tweaks ask for

/**
 * Where the open block's pages live. A phone always gets tabs above the content. A collapsed
 * sidebar has no room for a list, so it falls back to tabs too unless the pages already live
 * outside it (second column, menu from the tile).
 */
function usePagesMode(): PagesMode {
  const tweak = useTweak("tile-pages");
  const { state, isMobile } = useSidebar();
  if (isMobile) return "tabs";
  const mode = PAGES_MODES.find((entry) => entry === tweak) ?? "below";
  if (state === "collapsed" && mode !== "panel" && mode !== "flyout") return "tabs";
  return mode;
}

function useGrouping(): Grouping {
  const tweak = useTweak("grid-groups");
  return GROUPINGS.find((entry) => entry === tweak) ?? "sections";
}

/** The current block when it has pages to show and settings is not covering it. */
function useOpenBlock(): Block | undefined {
  const block = useCurrentBlock();
  const settingsOpen = useProto((s) => s.settings !== null);
  return block && block.sections.length > 0 && !settingsOpen ? block : undefined;
}

type TileConfig = {
  cols: 2 | 3 | 4;
  labels: boolean;
  look: TileLook;
  size: TileSize;
  /** Extra classes for a tile: icon-only tiles in wide columns are not left as tall squares. */
  tile: string;
  gap: string;
};

function useTileConfig(): TileConfig {
  const tweaks = useTileTweaks();
  const { isMobile } = useSidebar();
  // The phone drawer is wider than the sidebar, so it fits one more column at the same tile size.
  const cols = isMobile ? ((tweaks.cols + 1) as 3 | 4) : tweaks.cols;
  // No hover on a phone means no tooltip, so tiles keep their names there.
  const labels = tweaks.labels || isMobile;
  const narrow = cols === (isMobile ? 4 : 3);
  return {
    cols,
    labels,
    look: tweaks.look,
    size: narrow ? (labels ? "sm" : "md") : labels ? "md" : "lg",
    tile: !labels && !narrow ? "aspect-auto h-[4.5rem]" : "",
    gap: tweaks.look === "card" ? "gap-1.5" : "gap-1",
  };
}

/** Closes the phone drawer after the person has picked somewhere to go. */
function useLeave(): () => void {
  const { isMobile, setOpenMobile } = useSidebar();
  return useCallback(() => {
    if (isMobile) setOpenMobile(false);
  }, [isMobile, setOpenMobile]);
}

// ---------------------------------------------------------------- ordinary rows

function WorkspaceSlot() {
  const { state } = useSidebar();
  return <WorkspaceButton compact={state === "collapsed"} className="w-full" />;
}

function ShellPlaces() {
  const place = usePlace();
  const settingsOpen = useProto((s) => s.settings !== null);
  const { unread, needsYou } = useInbox();
  const leave = useLeave();
  return (
    <SidebarGroup>
      <SidebarGroupContent>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Search and commands"
              onClick={() => {
                leave();
                openOverlay("palette");
              }}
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
              onClick={() => {
                go("home");
                leave();
              }}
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
              onClick={() => {
                go("inbox");
                leave();
              }}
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

function Pins({ only, label = "Pinned" }: { only?: Block; label?: string }) {
  const all = usePinned();
  const blocks = useBlocks();
  const at = useProto((s) => s.at);
  const peek = useProto((s) => s.peek);
  const leave = useLeave();
  const pins = only ? all.filter((pin) => pin.block === only.id) : all;
  if (pins.length === 0) return null;
  return (
    <SidebarGroup className="group-data-[collapsible=icon]:hidden">
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {pins.map((pin) => {
            const block = blocks.find((entry) => entry.id === pin.block);
            return (
              <SidebarMenuItem key={pin.label}>
                <SidebarMenuButton
                  isActive={at === pin.at && (pin.peek ?? null) === peek && pin.peek !== undefined}
                  onClick={() => {
                    go(pin.at, { peek: pin.peek ?? null });
                    leave();
                  }}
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
  const leave = useLeave();
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          tooltip="Settings"
          isActive={settingsOpen}
          onClick={() => {
            openSettings();
            leave();
          }}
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

// ---------------------------------------------------------------- the grid

function Blocks() {
  const blocks = useBlocks();
  const grouping = useGrouping();
  const { state, isMobile } = useSidebar();
  const groups = groupBlocks(blocks);

  if (state === "collapsed" && !isMobile) return <CollapsedBlocks />;
  if (blocks.length === 0) return <NoBlocks />;

  if (grouping === "sections") {
    return (
      <>
        {groups.map(({ group, blocks: members }, index) => (
          <GridGroup key={group} label={group} add={index === 0}>
            <BlockGrid blocks={members} />
          </GridGroup>
        ))}
      </>
    );
  }
  if (grouping === "dividers") {
    return (
      <GridGroup label="Blocks" add>
        {groups.map(({ group, blocks: members }, index) => (
          <Fragment key={group}>
            {index > 0 && <div role="separator" className="mx-1 my-2 h-px bg-sidebar-border" />}
            <BlockGrid blocks={members} />
          </Fragment>
        ))}
      </GridGroup>
    );
  }
  if (grouping === "folders" && groups.length > 1) {
    return (
      <GridGroup label="Blocks" add>
        <FolderGrid groups={groups} />
      </GridGroup>
    );
  }
  if (grouping === "pinned") return <FavouritesThenAll blocks={blocks} />;
  return (
    <GridGroup label="Blocks" add>
      <BlockGrid blocks={blocks} />
    </GridGroup>
  );
}

/** A heading as in the Sidebar shell, with "Add a block" on the first one. */
function GridGroup({
  label,
  add = false,
  children,
}: {
  label: string;
  add?: boolean;
  children: ReactNode;
}) {
  return (
    <SidebarGroup className="py-1">
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      {add && (
        <SidebarGroupAction
          title="Add a block"
          className="top-2.5"
          onClick={() => openOverlay("catalogue")}
        >
          <Plus />
          <span className="sr-only">Add a block</span>
        </SidebarGroupAction>
      )}
      <SidebarGroupContent>{children}</SidebarGroupContent>
    </SidebarGroup>
  );
}

/** Index of the last tile in the row that holds tile `index`. A tray opens after it. */
const rowEnd = (index: number, cols: number, length: number) =>
  Math.min(length, (Math.floor(index / cols) + 1) * cols) - 1;

/** Tiles for some blocks. With "Under the tile", the open block's pages open under its row. */
function BlockGrid({
  blocks,
  nested = false,
  className,
}: {
  blocks: Block[];
  /** True inside a folder's tray, where a second paper tray would be one frame too many. */
  nested?: boolean;
  className?: string;
}) {
  const config = useTileConfig();
  const mode = usePagesMode();
  const open = useOpenBlock();
  const index = mode === "inline" && open ? blocks.findIndex((block) => block.id === open.id) : -1;
  const trayAfter = index < 0 ? -1 : rowEnd(index, config.cols, blocks.length);
  return (
    <TileGrid cols={config.cols} className={cn(config.gap, className)}>
      {blocks.map((block, position) => (
        <Fragment key={block.id}>
          <GridTile block={block} />
          {position === trayAfter && open && (
            <TileTray
              col={index % config.cols}
              cols={config.cols}
              tone={nested ? "sunk" : "raised"}
            >
              <BlockPages block={open} size="sm" />
            </TileTray>
          )}
        </Fragment>
      ))}
    </TileGrid>
  );
}

function GridTile({ block, size }: { block: Block; size?: TileSize }) {
  const config = useTileConfig();
  const mode = usePagesMode();
  const picked = useContext(PickContext);
  const leave = useLeave();
  const open = () => {
    openBlock(block);
    picked();
    leave();
  };
  const tile = {
    block,
    labels: config.labels,
    look: config.look,
    size: size ?? config.size,
    wrap: true,
    className: size === "xs" ? "" : config.tile,
  };
  if (mode === "flyout" && block.sections.length > 0) return <FlyoutTile {...tile} />;
  return <BlockTile {...tile} onClick={open} />;
}

/** "Menu from the tile": a click opens the block, resting on the tile lists its pages. */
function FlyoutTile(tile: {
  block: Block;
  labels: boolean;
  look: TileLook;
  size: TileSize;
  wrap: boolean;
  className: string;
}) {
  const { block } = tile;
  const place = usePlace();
  const [open, setOpen] = useState(false);
  const here = place.kind === "block" && place.block === block.id ? place.section : undefined;
  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next, details) => {
        // The click belongs to the tile: it opens the block. Only resting on the tile opens the menu.
        if (next && details.reason === "trigger-press") return;
        setOpen(next);
      }}
    >
      <DropdownMenuTrigger
        openOnHover
        delay={120}
        closeDelay={120}
        render={
          <BlockTile
            {...tile}
            open={open}
            tooltip={false}
            onClick={() => {
              openBlock(block);
              setOpen(false);
            }}
          />
        }
      />
      <DropdownMenuContent side="right" align="start" sideOffset={10} className="w-48">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{block.name}</DropdownMenuLabel>
          {block.sections.map((section) => (
            <DropdownMenuItem
              key={section.id}
              aria-current={(here ?? block.sections[0]?.id) === section.id ? "page" : undefined}
              onClick={() => openSection(block, section.id)}
              className={cn(
                "text-[13px]",
                (here ?? block.sections[0]?.id) === section.id && "font-medium",
              )}
            >
              <PageIcon id={section.id} />
              {section.name}
              {section.count !== undefined && (
                <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums">
                  {section.count}
                </span>
              )}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * "Folders": each group is one tile showing its blocks in miniature. Opening one lays its blocks
 * out in a tray under its row. The folder that holds the open block starts open. A group of one
 * is shown as the block itself.
 */
function FolderGrid({ groups }: { groups: { group: string; blocks: Block[] }[] }) {
  const config = useTileConfig();
  const current = useCurrentBlock();
  const home = groups.find((entry) => entry.blocks.some((block) => block.id === current?.id));
  const homeName = home?.group ?? null;
  // What the person opened or closed by hand, kept until they move to a block in another folder.
  const [choice, setChoice] = useState<{ folder: string | null; while: string | null } | null>(
    null,
  );
  const openName = choice && choice.while === homeName ? choice.folder : homeName;
  const index = groups.findIndex((entry) => entry.group === openName && entry.blocks.length > 1);
  const trayAfter = index < 0 ? -1 : rowEnd(index, config.cols, groups.length);
  const opened = index < 0 ? undefined : groups[index];
  return (
    <TileGrid cols={config.cols} className={config.gap}>
      {groups.map(({ group, blocks }, position) => (
        <Fragment key={group}>
          {blocks.length === 1 && blocks[0] ? (
            <GridTile block={blocks[0]} />
          ) : (
            <FolderTile
              name={group}
              blocks={blocks}
              labels={config.labels}
              look={config.look}
              size={config.size}
              open={position === index}
              className={config.tile}
              onClick={() =>
                setChoice({ folder: position === index ? null : group, while: homeName })
              }
            />
          )}
          {position === trayAfter && opened && (
            <TileTray col={index % config.cols} cols={config.cols} className="mb-1">
              <BlockGrid blocks={opened.blocks} nested />
            </TileTray>
          )}
        </Fragment>
      ))}
    </TileGrid>
  );
}

/** "Favourites, then all": the most used blocks stay out, the rest wait behind one row. */
function FavouritesThenAll({ blocks }: { blocks: Block[] }) {
  const config = useTileConfig();
  const current = useCurrentBlock();
  const [toggled, setToggled] = useState<boolean | null>(null);
  const keep = config.cols * 2;
  const ranked = [
    ...FAVOURITES.flatMap((id) => blocks.filter((block) => block.id === id)),
    ...blocks.filter((block) => !FAVOURITES.includes(block.id)),
  ];
  // One or two left over is not worth hiding.
  const favourites = blocks.length <= keep + 2 ? blocks : ranked.slice(0, keep);
  const rest = blocks.filter((block) => !favourites.includes(block));
  const expanded = toggled ?? rest.some((block) => block.id === current?.id);
  return (
    <>
      <GridGroup label="Favourites" add>
        <BlockGrid blocks={favourites} />
      </GridGroup>
      {rest.length > 0 && (
        <SidebarGroup className="pt-0">
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  aria-expanded={expanded}
                  onClick={() => setToggled(!expanded)}
                  className={cn(ROW, "text-muted-foreground")}
                >
                  <ChevronRight className={cn("transition-transform", expanded && "rotate-90")} />
                  <span>More blocks</span>
                </SidebarMenuButton>
                <SidebarMenuBadge className="font-normal text-muted-foreground">
                  {rest.length}
                </SidebarMenuBadge>
              </SidebarMenuItem>
            </SidebarMenu>
            {expanded && <BlockGrid blocks={rest} className="mt-1" />}
          </SidebarGroupContent>
        </SidebarGroup>
      )}
    </>
  );
}

/** First visit: the grid is there, waiting, and its first place adds a block. */
function NoBlocks() {
  const config = useTileConfig();
  return (
    <SidebarGroup>
      <SidebarGroupLabel>Blocks</SidebarGroupLabel>
      <SidebarGroupContent>
        <TileGrid cols={config.cols} className="gap-1.5">
          <AddTile
            label="Add a block"
            size={config.size}
            onClick={() => openOverlay("catalogue")}
            className="border border-dashed border-foreground/25 text-foreground"
          />
          {Array.from({ length: config.cols - 1 }, (_, slot) => (
            <div
              key={slot}
              aria-hidden
              className="rounded-xl border border-dashed border-sidebar-border"
            />
          ))}
        </TileGrid>
        <p className="px-1 pt-3 text-xs leading-relaxed text-muted-foreground">
          A block is an app in this workspace: one of ours, or a tool you already use. Each one you
          add takes a place here.
        </p>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

/** The collapsed sidebar: every block in one column of small tiles, a thin rule between groups. */
function CollapsedBlocks() {
  const blocks = useBlocks();
  const grouping = useGrouping();
  const groups = grouping === "none" ? [{ group: "Blocks", blocks }] : groupBlocks(blocks);
  return (
    <SidebarGroup className="min-h-0 flex-1 overflow-y-auto no-scrollbar">
      <SidebarGroupContent className="flex flex-col gap-1">
        {groups.map(({ group, blocks: members }, index) => (
          <Fragment key={group}>
            {index > 0 && <div role="separator" className="mx-1.5 my-1 h-px bg-sidebar-border" />}
            {members.map((block) => (
              <GridTile key={block.id} block={block} size="xs" />
            ))}
          </Fragment>
        ))}
        <SidebarMenu className={cn(blocks.length > 0 && "mt-1")}>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Add a block"
              onClick={() => openOverlay("catalogue")}
              className="text-muted-foreground"
            >
              <Plus />
              <span>Add a block</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

// ---------------------------------------------------------------- a block's pages in the sidebar

function BlockHeading({ block }: { block: Block }) {
  return (
    <div className="flex h-8 items-center gap-2 px-2">
      <BlockIcon block={block} variant="tile" size="sm" className="size-5 [&_svg]:size-3" />
      <span className="truncate text-[13px] font-semibold">{block.name}</span>
    </div>
  );
}

/**
 * "Under the grid": the open block's pages follow the grid. When the grid is taller than the
 * sidebar they stay in view at its foot, so opening a tile never hides where you can go next.
 */
function PagesBelow({ block }: { block: Block }) {
  return (
    <nav
      aria-label={`${block.name} pages`}
      className="sticky bottom-0 z-10 border-t border-sidebar-border bg-sidebar"
    >
      <SidebarGroup>
        <BlockHeading block={block} />
        <BlockPages block={block} />
      </SidebarGroup>
    </nav>
  );
}

/** "Sidebar drills in": the grid steps aside for the open block, with a way back. */
function Drill({ block, onBack }: { block: Block; onBack: () => void }) {
  return (
    <div className="animate-in duration-200 fade-in slide-in-from-right-2">
      <SidebarGroup>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={onBack} className={cn(ROW, "text-muted-foreground")}>
              <ChevronLeft />
              <span>All blocks</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <div className="flex items-center gap-2.5 px-2 pt-4 pb-2">
          <BlockIcon block={block} variant="tile" size="md" />
          <span className="truncate text-sm font-semibold">{block.name}</span>
        </div>
        <BlockPages block={block} />
      </SidebarGroup>
      <Pins only={block} label={`Pinned in ${block.name}`} />
    </div>
  );
}
