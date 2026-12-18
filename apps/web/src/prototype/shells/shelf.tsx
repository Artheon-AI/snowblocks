// PROTOTYPE ONLY. Shell 5, "Shelf" (Arc favourites, a phone dock).
// A compact shelf of block tiles docks at the top or the bottom of the sidebar and only switches
// block. The rest of the sidebar belongs to the open block: its name, its pages, the pins that
// live in it and where the person left off there. On Home and Inbox, where no block is open, the
// same space holds the workspace's pins and unfinished work.
// Tweaks: shelf position, what a full shelf does, tiles in a row (plus the shared tile tweaks).
// Phone form: the shelf is a real dock along the bottom edge, with Home and Inbox on it.
import {
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Home,
  Inbox,
  Plus,
  Search,
  Settings,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import {
  go,
  groupBlocks,
  openBlock,
  openOverlay,
  openSettings,
  useBlocks,
  useCurrentBlock,
  useDevice,
  useInbox,
  usePlace,
  useWorkspace,
} from "../nav";
import { Content } from "../shared/content";
import { WorkspaceAvatar } from "../shared/identity";
import { UserMenu } from "../shared/menus";
import { StartCard, StartItem } from "../shared/start";
import { AddTile, BlockTile, FolderTile, TileGrid, useTileTweaks } from "../shared/tiles";
import { WorkspaceButton, WorkspaceMenu } from "../shared/workspace-menu";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../ui/sheet";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "../ui/sidebar";
import { AddFirstBlock, ShelfBody } from "./shelf-body";

const ROW = "text-[13px]";

type Side = "top" | "bottom";
type Fit = "more" | "few" | "scroll" | "all";
type Cols = 3 | 4 | 5;

function useShelfTweaks(): { side: Side; fit: Fit; cols: Cols } {
  const side = useTweak("shelf-side") === "bottom" ? "bottom" : "top";
  const fitValue = useTweak("shelf-fit");
  const fit = fitValue === "few" || fitValue === "scroll" || fitValue === "all" ? fitValue : "more";
  const colsValue = useTweak("shelf-cols");
  const cols = colsValue === "3" ? 3 : colsValue === "5" ? 5 : 4;
  return { side, fit, cols };
}

const addBlock = () => openOverlay("catalogue");

export default function ShelfShell() {
  return useDevice() === "phone" ? <PhoneShell /> : <DesktopShell />;
}

// ---------------------------------------------------------------- desktop

function DesktopShell() {
  return (
    <SidebarProvider style={{ "--sidebar-width": "15.25rem" } as CSSProperties}>
      <Navigation />
      <SidebarInset className="min-h-0 min-w-0 overflow-hidden md:shadow-none md:ring-1 md:ring-border">
        <Main />
      </SidebarInset>
    </SidebarProvider>
  );
}

function Main() {
  const { state } = useSidebar();
  // The collapsed sidebar has no room for a block's pages, so the page shows them as tabs.
  return (
    <Content
      sections={state === "collapsed" ? "page" : "shell"}
      leading={<SidebarTrigger className="-ml-1 text-muted-foreground" />}
    />
  );
}

function Navigation() {
  const { side, fit } = useShelfTweaks();
  const blocks = useBlocks();
  const blockId = useCurrentBlock()?.id;
  const split = fit === "all" && blocks.length > 0;
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  return (
    <Sidebar variant="inset" collapsible="icon">
      <SidebarHeader>
        <WorkspaceButton compact={collapsed} className="w-full" />
      </SidebarHeader>
      <Places />
      {collapsed ? (
        <SidebarContent className="group-data-[collapsible=icon]:overflow-y-auto">
          <CollapsedShelf side={side} />
        </SidebarContent>
      ) : split ? (
        <div className="grid min-h-0 flex-1 grid-rows-2">
          {side === "top" && <FullShelf side={side} />}
          <SidebarContent
            key={blockId}
            role="region"
            aria-label="Pages and shortcuts"
            className="overscroll-contain"
          >
            <ShelfBody />
          </SidebarContent>
          {side === "bottom" && <FullShelf side={side} />}
        </div>
      ) : (
        <>
          {side === "top" && <Shelf side={side} />}
          <SidebarContent>
            <ShelfBody />
          </SidebarContent>
        </>
      )}
      <SidebarFooter>
        <StartCard />
        {side === "bottom" && !collapsed && !split && <Shelf side={side} />}
        <Account collapsed={collapsed} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

/** The workspace's own rows. They stay put whatever block is open. */
function Places() {
  const place = usePlace();
  const settingsOpen = useProto((s) => s.settings !== null);
  const { unread, needsYou } = useInbox();
  return (
    <SidebarGroup className="shrink-0">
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

/** One row for the account, with Settings at its end, so the foot stays as low as the shelf. */
function Account({ collapsed }: { collapsed: boolean }) {
  const settingsOpen = useProto((s) => s.settings !== null);
  const { instance } = useWorkspace();
  return (
    <SidebarMenu>
      {collapsed && (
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
      )}
      <SidebarMenuItem>
        <UserMenu
          side="top"
          trigger={
            <SidebarMenuButton size="lg" tooltip={instance.account.name}>
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sidebar-accent text-xs font-medium">
                {instance.account.initials}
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
        <SidebarMenuAction
          aria-label="Settings"
          title="Settings"
          aria-current={settingsOpen ? "page" : undefined}
          onClick={() => openSettings()}
          className={cn(
            "right-1.5 w-7 text-muted-foreground hover:text-foreground",
            settingsOpen && "bg-sidebar-accent text-foreground",
          )}
        >
          <Settings />
        </SidebarMenuAction>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

// ---------------------------------------------------------------- the shelf

/**
 * The blocks that get a place on a shelf of `places` tiles, and those left for "More".
 * The last place is a guest: it shows the block the person last opened from "More", so the
 * open block is always on the shelf and the other tiles never move.
 */
function useShelved(places: number): { shown: Block[]; rest: Block[] } {
  const blocks = useBlocks();
  const current = useCurrentBlock();
  const [guest, setGuest] = useState<string | null>(null);
  // Everything fits, with a place to spare for "Add".
  if (blocks.length < places) return { shown: blocks, rest: [] };
  const regulars = blocks.slice(0, Math.max(0, places - 2));
  const others = blocks.slice(regulars.length);
  const openOther = current && others.some((block) => block.id === current.id) ? current.id : null;
  if (openOther !== null && openOther !== guest) setGuest(openOther);
  const seated = others.find((block) => block.id === (openOther ?? guest)) ?? others[0];
  const shown = seated ? [...regulars, seated] : regulars;
  return { shown, rest: others.filter((block) => block !== seated) };
}

function FullShelf({ side }: { side: Side }) {
  const ref = useRef<HTMLDivElement>(null);
  const currentId = useCurrentBlock()?.id;
  const { cols } = useShelfTweaks();
  const { labels } = useTileTweaks();
  useEffect(() => {
    ref.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [currentId, cols, labels]);
  return (
    <div
      ref={ref}
      className={cn(
        "min-h-0 overflow-y-auto overscroll-contain border-sidebar-border py-1",
        side === "top" ? "border-b" : "border-t px-2",
      )}
    >
      <Shelf side={side} />
    </div>
  );
}

function Shelf({ side }: { side: Side }) {
  const blocks = useBlocks();
  const { fit, cols } = useShelfTweaks();
  return (
    <nav aria-label="Blocks" className={cn("shrink-0", side === "top" && "px-2 pb-1")}>
      {blocks.length === 0 ? (
        <AddFirstBlock />
      ) : fit === "scroll" ? (
        <ScrollShelf visible={cols} />
      ) : (
        <GridShelf
          cols={cols}
          places={fit === "all" ? Infinity : fit === "few" ? cols : cols * 2}
          align={side === "top" ? "start" : "end"}
        />
      )}
    </nav>
  );
}

function GridShelf({
  cols,
  places,
  align,
}: {
  cols: Cols;
  places: number;
  align: "start" | "end";
}) {
  const { labels, look } = useTileTweaks();
  const { shown, rest } = useShelved(places);
  return (
    <TileGrid cols={cols}>
      {shown.map((block) => (
        <BlockTile key={block.id} block={block} labels={labels} look={look} size="sm" />
      ))}
      {rest.length > 0 ? (
        <MoreTile blocks={rest} align={align} />
      ) : (
        <AddTile labels={labels} size="sm" onClick={addBlock} />
      )}
    </TileGrid>
  );
}

/** The last place on a full shelf: every block of the workspace, in its groups. */
function MoreTile({ blocks, align }: { blocks: Block[]; align: "start" | "end" }) {
  const { labels, look } = useTileTweaks();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <FolderTile
            name="More"
            blocks={blocks}
            labels={labels}
            look={look}
            size="sm"
            open={open}
          />
        }
      />
      <PopoverContent side="right" align={align} sideOffset={14} className="w-80 gap-3 p-3">
        <AllBlocks onPick={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

function AllBlocks({ onPick, size = "sm" }: { onPick: () => void; size?: "sm" | "md" }) {
  const blocks = useBlocks();
  const { look } = useTileTweaks();
  return (
    <>
      {groupBlocks(blocks).map(({ group, blocks: members }) => (
        <section key={group} className="flex flex-col gap-1">
          <h3 className="px-1 text-xs font-medium text-muted-foreground">{group}</h3>
          <TileGrid cols={4}>
            {members.map((block) => (
              <BlockTile
                key={block.id}
                block={block}
                look={look}
                size={size}
                wrap
                onClick={() => {
                  onPick();
                  openBlock(block);
                }}
              />
            ))}
          </TileGrid>
        </section>
      ))}
      <Button
        variant="outline"
        size="sm"
        className="justify-start"
        onClick={() => {
          onPick();
          addBlock();
        }}
      >
        <Plus data-icon="inline-start" />
        Add a block
      </Button>
    </>
  );
}

function ScrollShelf({ visible }: { visible: number }) {
  const blocks = useBlocks();
  const { labels, look } = useTileTweaks();
  return (
    <ScrollRow visible={visible}>
      {blocks.map((block) => (
        <BlockTile
          key={block.id}
          block={block}
          labels={labels}
          look={look}
          size="sm"
          className={SLIDE}
        />
      ))}
      <AddTile labels={labels} size="sm" onClick={addBlock} className={SLIDE} />
    </ScrollRow>
  );
}

const SLIDE = "w-(--slide) shrink-0 snap-start";
const GAP = 4;

/**
 * One row of tiles that scrolls sideways. `visible` whole tiles fit, plus a sliver of the next
 * one so the row reads as longer than it looks. Give each tile the `SLIDE` classes.
 */
function ScrollRow({
  visible,
  className,
  children,
}: {
  visible: number;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const currentId = useCurrentBlock()?.id;
  const [edges, setEdges] = useState({ start: false, end: false });

  const measure = useCallback(() => {
    const row = ref.current;
    if (!row) return;
    const start = row.scrollLeft > 1;
    const end = row.scrollLeft + row.clientWidth < row.scrollWidth - 1;
    setEdges((now) => (now.start === start && now.end === end ? now : { start, end }));
  }, []);

  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [measure]);

  // Keep the open block's tile in view.
  useEffect(() => {
    const row = ref.current;
    const tile = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !tile) return;
    const left = tile.offsetLeft;
    const right = left + tile.offsetWidth;
    if (left < row.scrollLeft) row.scrollTo({ left });
    else if (right > row.scrollLeft + row.clientWidth)
      row.scrollTo({ left: right - row.clientWidth });
  }, [currentId]);

  const step = (direction: -1 | 1) =>
    ref.current?.scrollBy({ left: direction * ref.current.clientWidth * 0.75, behavior: "smooth" });

  const slide = `calc((100% - ${String(GAP * visible)}px) / ${String(visible + 0.35)})`;
  return (
    <div className={cn("relative min-w-0", className)}>
      <div
        ref={ref}
        onScroll={measure}
        style={{ "--slide": slide, gap: GAP } as CSSProperties}
        className="no-scrollbar relative flex snap-x overflow-x-auto overscroll-x-contain"
      >
        {children}
      </div>
      {edges.start && (
        <ScrollButton label="Earlier blocks" className="left-0" onClick={() => step(-1)}>
          <ChevronLeft />
        </ScrollButton>
      )}
      {edges.end && (
        <ScrollButton label="More blocks" className="right-0" onClick={() => step(1)}>
          <ChevronRight />
        </ScrollButton>
      )}
    </div>
  );
}

function ScrollButton({
  label,
  className,
  onClick,
  children,
}: {
  label: string;
  className: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "absolute top-3.5 grid size-5 place-items-center rounded-full border bg-background text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring [&>svg]:size-3",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** The collapsed sidebar: every block as a small tile in one column. */
function CollapsedShelf({ side }: { side: Side }) {
  const blocks = useBlocks();
  return (
    <nav
      aria-label="Blocks"
      className={cn("flex flex-col gap-1 px-2 pb-2", side === "bottom" && "mt-auto")}
    >
      {blocks.map((block) => (
        <BlockTile key={block.id} block={block} size="xs" />
      ))}
      <AddTile size="xs" onClick={addBlock} />
    </nav>
  );
}

// ---------------------------------------------------------------- phone

/** Stand-ins so Home and Inbox sit on the dock as tiles of the same make as the blocks. */
const HOME_TILE: Block = {
  id: "shelf:home",
  name: "Home",
  kind: "native",
  icon: Home,
  hue: 0,
  group: "",
  about: "",
  sections: [],
};
const INBOX_TILE: Block = { ...HOME_TILE, id: "shelf:inbox", name: "Inbox", icon: Inbox };

function PhoneShell() {
  const { workspace, instance } = useWorkspace();
  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-11 shrink-0 items-center gap-1 border-b bg-sidebar px-1.5">
        <WorkspaceMenu
          trigger={
            <button
              type="button"
              className="flex h-9 min-w-0 items-center gap-2 rounded-lg px-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-sidebar-accent"
            >
              <WorkspaceAvatar workspace={workspace} />
              <span className="truncate text-sm font-semibold">{workspace.name}</span>
              <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          }
        />
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Search"
            className="text-muted-foreground"
            onClick={() => openOverlay("palette")}
          >
            <Search />
          </Button>
          <UserMenu
            side="bottom"
            align="end"
            trigger={
              <button
                type="button"
                aria-label={`${instance.account.name}, account and settings`}
                className="grid size-8 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="grid size-7 place-items-center rounded-full bg-sidebar-accent text-[11px] font-medium ring-1 ring-border">
                  {instance.account.initials}
                </span>
              </button>
            }
          />
        </div>
      </div>
      <Content sections="page" />
      <Dock />
    </div>
  );
}

/** The shelf as a dock: Home and Inbox keep the first two places, blocks take the rest. */
function Dock() {
  const blocks = useBlocks();
  const place = usePlace();
  const { workspace } = useWorkspace();
  const settingsOpen = useProto((s) => s.settings !== null);
  const { unread, needsYou } = useInbox();
  const { fit } = useShelfTweaks();
  const { labels, look } = useTileTweaks();
  const { shown, rest } = useShelved(4);
  const [sheet, setSheet] = useState(false);
  const scroll = fit === "scroll" && blocks.length > 0;
  const tile = { labels, look, size: "sm" } as const;

  const places = (
    <>
      <PlaceTile
        block={HOME_TILE}
        active={place.kind === "home" && !settingsOpen}
        onClick={() => go("home")}
        {...tile}
      />
      <PlaceTile
        block={{ ...INBOX_TILE, unread: unread > 0 ? unread : needsYou.length }}
        active={place.kind === "inbox" && !settingsOpen}
        onClick={() => go("inbox")}
        {...tile}
      />
    </>
  );

  return (
    <nav
      aria-label="Main"
      className="shrink-0 border-t bg-sidebar px-1.5 pt-1 pb-[max(env(safe-area-inset-bottom),0.25rem)]"
    >
      {scroll ? (
        <div className="flex gap-1">
          <div className="grid w-1/3 shrink-0 grid-cols-2 gap-1">{places}</div>
          <ScrollRow visible={4} className="flex-1 border-l border-sidebar-border pl-1">
            {blocks.map((block) => (
              <BlockTile key={block.id} block={block} {...tile} className={SLIDE} />
            ))}
            <AddTile labels={labels} size="sm" onClick={addBlock} className={SLIDE} />
          </ScrollRow>
        </div>
      ) : (
        <div className="grid grid-cols-6 gap-1">
          {places}
          {shown.map((block) => (
            <BlockTile key={block.id} block={block} {...tile} />
          ))}
          {rest.length > 0 ? (
            <FolderTile
              name="More"
              blocks={rest}
              open={sheet}
              onClick={() => setSheet(true)}
              {...tile}
            />
          ) : (
            <AddTile labels={labels} size="sm" onClick={addBlock} />
          )}
        </div>
      )}
      <Sheet open={sheet} onOpenChange={setSheet}>
        <SheetContent side="bottom" className="max-h-[82dvh] gap-0 rounded-t-2xl">
          <SheetHeader className="pb-2">
            <SheetTitle>All blocks</SheetTitle>
            <SheetDescription>In {workspace.name}</SheetDescription>
          </SheetHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 pb-4">
            <AllBlocks size="md" onPick={() => setSheet(false)} />
          </div>
        </SheetContent>
      </Sheet>
    </nav>
  );
}

/** Home or Inbox as a tile. `BlockTile` only knows blocks, so the current place is marked here. */
function PlaceTile({
  block,
  active,
  look,
  ...props
}: {
  block: Block;
  active: boolean;
  labels: boolean;
  look: "soft" | "card";
  size: "sm";
  onClick: () => void;
}) {
  return (
    <BlockTile
      block={block}
      look={look}
      aria-current={active ? "page" : undefined}
      className={cn(
        active && "[&>span:nth-child(2)]:font-medium [&>span:nth-child(2)]:text-foreground",
        active &&
          (look === "card"
            ? "border-foreground/50 ring-1 ring-foreground/50"
            : "bg-sidebar-accent text-sidebar-accent-foreground"),
      )}
      {...props}
    />
  );
}
