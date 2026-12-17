// PROTOTYPE ONLY. Shell 4, "Top bar" (HubSpot, HighLevel).
// Blocks run across the top and the whole width below belongs to the block. There is no sidebar.
// A workspace can hold more blocks than a bar can: the bar shows as many as fit, in navigation
// order, and puts the rest under "More" (or, with the "Blocks in the bar" tweak, shows the groups
// as menus). It measures itself, so it never clips at any width.
// Tweaks: where a block's sections sit, full or centred width, blocks or groups in the bar.
// Phone form: a compact bar and a menu button that opens a full-height sheet (topbar-phone.tsx).
import { ChevronDown, Home, Inbox, Pin, Plus, Search, Settings } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from "react";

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
  useDevice,
  useInbox,
  usePinned,
  usePlace,
} from "../nav";
import { Content, TabStrip } from "../shared/content";
import { BlockIcon, OpensOutside } from "../shared/identity";
import { SearchButton, UserMenu } from "../shared/menus";
import { WorkspaceButton } from "../shared/workspace-menu";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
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
import TopbarPhone from "./topbar-phone";

/** One item in the bar: 32px high, 13px text, the same row the Sidebar shell uses. */
const ITEM =
  "flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-[13px] whitespace-nowrap outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring aria-expanded:bg-sidebar-accent";
const ITEM_ACTIVE = "bg-sidebar-accent font-medium text-sidebar-accent-foreground";
const ICON_BUTTON =
  "grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring aria-expanded:bg-sidebar-accent aria-expanded:text-foreground";
/** Held width for the "Centred" tweak. */
const HELD = "mx-auto w-full max-w-[72rem]";
/** Space between items in the bar, in px (gap-0.5). */
const GAP = 2;

/** The current block, unless a settings page has taken the page area. */
function useShownBlock(): Block | undefined {
  const block = useCurrentBlock();
  const settingsPage = useSettingsPage();
  return settingsPage ? undefined : block;
}

function useSettingsPage(): boolean {
  const open = useProto((s) => s.settings !== null);
  const layout = useTweak("settings");
  return open && layout === "page";
}

export default function TopbarShell() {
  const phone = useDevice() === "phone";
  const sections = useTweak("top-sections");
  const centred = useTweak("top-width") === "center";
  if (phone) return <TopbarPhone />;

  return (
    <div className={cn("flex h-full min-h-0 min-w-0 flex-1 flex-col", centred && "bg-sidebar")}>
      <header className="shrink-0 border-b bg-sidebar">
        <div className={cn("@container/bar flex h-12 items-center gap-0.5 px-2", centred && HELD)}>
          <WorkspaceButton className="max-w-52 shrink-0 pr-2" />
          <Divider />
          <Places />
          <Divider />
          <BlockNav sectionMenus={sections === "menu"} />
          <Utilities />
        </div>
      </header>
      <div
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col bg-background",
          centred && [HELD, "border-x"],
        )}
      >
        {/* Workspace-wide tabs sit above the block's sections, which belong to the open tab. */}
        <TabStrip />
        {sections === "row" && <SectionRow />}
        <div className="flex min-h-0 flex-1">
          {sections === "side" && <SectionColumn />}
          <Content sections="shell" tabs={false} />
        </div>
      </div>
    </div>
  );
}

function Divider() {
  return <span aria-hidden className="mx-1.5 h-4 w-px shrink-0 bg-border" />;
}

// ---------------------------------------------------------------- home and inbox

function Places() {
  const place = usePlace();
  const settingsPage = useSettingsPage();
  const { unread, needsYou } = useInbox();
  return (
    <>
      <button
        type="button"
        onClick={() => go("home")}
        aria-current={place.kind === "home" && !settingsPage ? "page" : undefined}
        aria-label="Home"
        title="Home"
        className={cn(ITEM, place.kind === "home" && !settingsPage && ITEM_ACTIVE)}
      >
        <Home className="size-4" />
        <span className="hidden @[68rem]/bar:inline">Home</span>
      </button>
      <button
        type="button"
        onClick={() => go("inbox")}
        aria-current={place.kind === "inbox" && !settingsPage ? "page" : undefined}
        aria-label="Inbox"
        title="Inbox"
        className={cn(ITEM, place.kind === "inbox" && !settingsPage && ITEM_ACTIVE)}
      >
        <Inbox className="size-4" />
        <span className="hidden @[68rem]/bar:inline">Inbox</span>
        {(unread > 0 || needsYou.length > 0) && (
          <span className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground tabular-nums">
            {needsYou.length > 0 && (
              <span
                className="size-1.5 rounded-full bg-warning"
                aria-label={`${String(needsYou.length)} need you`}
              />
            )}
            {unread > 0 ? unread : null}
          </span>
        )}
      </button>
    </>
  );
}

// ---------------------------------------------------------------- blocks

/**
 * How many of the leading items fit in `available`, given that anything left over needs a
 * "More" button and that the pinned item (the current block) must stay visible either way.
 */
function fitCount(widths: number[], more: number, available: number, pinned: number): number {
  const total = widths.reduce((sum, width) => sum + width + GAP, -GAP);
  if (total <= available) return widths.length;
  const count = (budget: number, stopAt: number) => {
    let used = 0;
    let fits = 0;
    for (const width of widths.slice(0, stopAt)) {
      used += width + GAP;
      if (used > budget) break;
      fits += 1;
    }
    return fits;
  };
  const budget = available - more;
  const fits = count(budget, widths.length);
  if (pinned < fits) return fits;
  return count(budget - (widths[pinned] ?? 0) - GAP, pinned);
}

/**
 * Measures a hidden copy of the items (the ruler) against the space the bar really has.
 * Returns how many leading items to show; the rest go under "More".
 */
function useFit(count: number, pinned: number, key: string) {
  const outer = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(count);

  useLayoutEffect(() => {
    const box = outer.current;
    const copy = ruler.current;
    if (!box || !copy) return;
    const width = (selector: string) =>
      [...copy.querySelectorAll<HTMLElement>(selector)].map((node) => node.offsetWidth);
    const measure = () => {
      const extra = width("[data-fit=extra]").reduce((sum, value) => sum + value + GAP, 0);
      const more = width("[data-fit=more]")[0] ?? 0;
      setShown(fitCount(width("[data-fit=item]"), more, box.clientWidth - extra, pinned));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(copy);
    return () => observer.disconnect();
  }, [count, pinned, key]);

  return { outer, ruler, shown: Math.min(shown, count) };
}

function BlockLabel({ block, menu }: { block: Block; menu?: boolean }) {
  return (
    <>
      <BlockIcon block={block} />
      <span className="truncate">{block.name}</span>
      {block.kind === "external" && <OpensOutside className="size-3" />}
      {menu && <ChevronDown className="size-3 text-muted-foreground" aria-hidden />}
    </>
  );
}

const MoreLabel = () => (
  <>
    More
    <ChevronDown className="size-3 text-muted-foreground" aria-hidden />
  </>
);

function BlockNav({ sectionMenus }: { sectionMenus: boolean }) {
  const blocks = useBlocks();
  const current = useShownBlock();
  const byGroup = useTweak("top-blocks") === "groups";
  const groups = groupBlocks(blocks);
  const pinned = byGroup || !current ? -1 : blocks.indexOf(current);
  const hasMenu = (block: Block) => sectionMenus && block.sections.length > 0;
  const count = byGroup ? groups.length : blocks.length;
  const { outer, ruler, shown } = useFit(
    count,
    pinned,
    `${blocks.map((block) => block.id).join()}|${String(byGroup)}|${String(sectionMenus)}|${current?.id ?? ""}`,
  );

  if (blocks.length === 0) {
    return (
      <div className="flex min-w-0 flex-1 items-center">
        <button
          type="button"
          onClick={() => openOverlay("catalogue")}
          className={cn(ITEM, "border border-dashed text-muted-foreground hover:text-foreground")}
        >
          <Plus className="size-4" />
          Add your first block
        </button>
      </div>
    );
  }

  const pinnedLate = pinned >= shown;
  const rest = byGroup
    ? groups.slice(shown)
    : groupBlocks(blocks.filter((_, index) => index >= shown && index !== pinned));

  return (
    <nav
      ref={outer}
      aria-label="Blocks"
      className="relative -mx-1 flex min-w-0 flex-1 items-center gap-0.5 overflow-x-clip px-1"
    >
      {byGroup
        ? groups.slice(0, shown).map((entry) => (
            <DropdownMenu key={entry.group}>
              <DropdownMenuTrigger
                openOnHover
                delay={60}
                render={<button type="button" className={ITEM} />}
              >
                {entry.group}
                <ChevronDown className="size-3 text-muted-foreground" aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-60">
                <BlockMenuGroup blocks={entry.blocks} sectionMenus={sectionMenus} />
              </DropdownMenuContent>
            </DropdownMenu>
          ))
        : blocks
            .slice(0, shown)
            .map((block) => (
              <BlockItem
                key={block.id}
                block={block}
                active={block.id === current?.id}
                menu={hasMenu(block)}
              />
            ))}
      {!byGroup && pinnedLate && current && (
        <BlockItem block={current} active menu={hasMenu(current)} flexible />
      )}
      {rest.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger
            openOnHover={sectionMenus || byGroup}
            delay={60}
            render={<button type="button" className={ITEM} />}
          >
            <MoreLabel />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-60">
            {rest.map((entry, index) => (
              <BlockMenuGroup
                key={entry.group}
                label={entry.group}
                blocks={entry.blocks}
                sectionMenus={sectionMenus}
                separated={index > 0}
              />
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {byGroup && current && (
        <>
          <Divider />
          <BlockItem block={current} active menu={hasMenu(current)} flexible />
        </>
      )}

      {/* The ruler: the same items at their natural width, never seen and never focused. */}
      <div
        ref={ruler}
        aria-hidden
        inert
        className="pointer-events-none invisible absolute top-0 left-0 flex w-max gap-0.5 font-medium"
      >
        {byGroup
          ? groups.map((entry) => (
              <span key={entry.group} data-fit="item" className={ITEM}>
                {entry.group}
                <ChevronDown className="size-3" />
              </span>
            ))
          : blocks.map((block) => (
              <span key={block.id} data-fit="item" className={ITEM}>
                <BlockLabel block={block} menu={hasMenu(block)} />
              </span>
            ))}
        <span data-fit="more" className={ITEM}>
          <MoreLabel />
        </span>
        {byGroup && current && (
          <>
            <span data-fit="extra" className="mx-1.5 w-px" />
            <span data-fit="extra" className={ITEM}>
              <BlockLabel block={current} menu={hasMenu(current)} />
            </span>
          </>
        )}
      </div>
    </nav>
  );
}

/** A block in the bar. With `menu` it opens its sections on hover or click instead of going. */
function BlockItem({
  block,
  active,
  menu,
  flexible = false,
}: {
  block: Block;
  active: boolean;
  menu: boolean;
  /** The pinned current block may give way (and truncate) when the bar is very narrow. */
  flexible?: boolean;
}) {
  const place = usePlace();
  const className = cn(ITEM, active && ITEM_ACTIVE, flexible && "min-w-0 shrink");
  if (!menu) {
    return (
      <button
        type="button"
        onClick={() => openBlock(block)}
        aria-current={active ? "page" : undefined}
        title={block.kind === "external" ? `${block.name}, opens outside Snowblocks` : undefined}
        className={className}
      >
        <BlockLabel block={block} />
      </button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        openOnHover
        delay={60}
        render={<button type="button" className={className} />}
      >
        <BlockLabel block={block} menu />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-52">
        <SectionItems
          block={block}
          current={active && place.kind === "block" ? place.section : undefined}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SectionItems({ block, current }: { block: Block; current: string | undefined }) {
  return (
    <DropdownMenuGroup>
      {block.sections.map((section) => (
        <DropdownMenuItem
          key={section.id}
          onClick={() => openSection(block, section.id)}
          className={cn("text-[13px]", section.id === current && "bg-accent/60 font-medium")}
        >
          {section.name}
          {section.count !== undefined && (
            <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums">
              {section.count}
            </span>
          )}
        </DropdownMenuItem>
      ))}
    </DropdownMenuGroup>
  );
}

/** Blocks of one group as menu rows, for the group menus and for "More". */
function BlockMenuGroup({
  blocks,
  label,
  sectionMenus,
  separated = false,
}: {
  blocks: Block[];
  label?: string;
  sectionMenus: boolean;
  separated?: boolean;
}) {
  const current = useShownBlock();
  const place = usePlace();
  return (
    <DropdownMenuGroup>
      {separated && <DropdownMenuSeparator />}
      {label && <DropdownMenuLabel>{label}</DropdownMenuLabel>}
      {blocks.map((block) => {
        const active = block.id === current?.id;
        const row = cn("gap-2 text-[13px]", active && "bg-accent/60 font-medium");
        if (sectionMenus && block.sections.length > 0) {
          return (
            <DropdownMenuSub key={block.id}>
              <DropdownMenuSubTrigger className={row}>
                <BlockIcon block={block} />
                {block.name}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-48">
                <SectionItems
                  block={block}
                  current={active && place.kind === "block" ? place.section : undefined}
                />
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          );
        }
        return (
          <DropdownMenuItem key={block.id} onClick={() => openBlock(block)} className={row}>
            <BlockIcon block={block} />
            {block.name}
            {block.kind === "external" ? (
              <OpensOutside className="ml-auto" />
            ) : block.unread ? (
              <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums">
                {block.unread}
              </span>
            ) : null}
          </DropdownMenuItem>
        );
      })}
    </DropdownMenuGroup>
  );
}

// ---------------------------------------------------------------- search, add, settings, account

function Hint({ label, children }: { label: ReactNode; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

function Utilities() {
  const settingsOpen = useProto((s) => s.settings !== null);
  return (
    <div className="ml-2 flex shrink-0 items-center gap-0.5">
      <SearchButton className="mr-1 hidden w-48 @[96rem]/bar:flex" />
      <Hint label="Search and commands">
        <button
          type="button"
          aria-label="Search"
          onClick={() => openOverlay("palette")}
          className={cn(ICON_BUTTON, "@[96rem]/bar:hidden")}
        >
          <Search className="size-4" />
        </button>
      </Hint>
      <PinnedMenu />
      <Hint label="Add a block">
        <button
          type="button"
          aria-label="Add a block"
          onClick={() => openOverlay("catalogue")}
          className={ICON_BUTTON}
        >
          <Plus className="size-4" />
        </button>
      </Hint>
      <Hint label="Settings">
        <button
          type="button"
          aria-label="Settings"
          onClick={() => openSettings()}
          className={cn(ICON_BUTTON, settingsOpen && "bg-sidebar-accent text-foreground")}
        >
          <Settings className="size-4" />
        </button>
      </Hint>
      <UserMenu
        side="bottom"
        align="end"
        trigger={
          <button
            type="button"
            aria-label="Account"
            className="ml-1 grid size-8 shrink-0 place-items-center rounded-full bg-sidebar-accent text-xs font-medium outline-none hover:ring-2 hover:ring-border focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          >
            {ME.initials}
          </button>
        }
      />
    </div>
  );
}

/** Pins have no sidebar to live in here, so they sit behind one button, like bookmarks. */
function PinnedMenu() {
  const pins = usePinned();
  const blocks = useBlocks();
  if (pins.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<button type="button" aria-label="Pinned" title="Pinned" className={ICON_BUTTON} />}
      >
        <Pin className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Pinned</DropdownMenuLabel>
          {pins.map((pin) => {
            const block = blocks.find((entry) => entry.id === pin.block);
            return (
              <DropdownMenuItem
                key={pin.label}
                onClick={() => go(pin.at, { peek: pin.peek ?? null })}
                className="gap-2 text-[13px]"
              >
                {block ? <BlockIcon block={block} /> : <Pin />}
                <span className="truncate">{pin.label}</span>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ---------------------------------------------------------------- sections

const TAB =
  "relative flex h-10 shrink-0 items-center gap-1.5 px-2 text-[13px] outline-none after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full focus-visible:ring-2 focus-visible:ring-ring";

/** Tweak "Second row": the block's name and its sections in a row under the bar. */
function SectionRow() {
  const block = useShownBlock();
  const place = usePlace();
  if (!block || block.sections.length === 0 || place.kind !== "block") return null;
  return (
    <nav
      aria-label={`${block.name} sections`}
      className="flex h-10 shrink-0 items-center overflow-x-auto border-b px-3 no-scrollbar"
    >
      <button
        type="button"
        onClick={() => openBlock(block)}
        className="flex h-7 shrink-0 items-center gap-2 rounded-md pr-1 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <BlockIcon block={block} variant="tile" size="sm" />
        {block.name}
      </button>
      <span aria-hidden className="mx-3 h-4 w-px shrink-0 bg-border" />
      {block.sections.map((section) => {
        const active = place.section === section.id;
        return (
          <button
            key={section.id}
            type="button"
            onClick={() => openSection(block, section.id)}
            aria-current={active ? "page" : undefined}
            className={cn(
              TAB,
              active
                ? "font-medium text-foreground after:bg-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {section.name}
            {section.count !== undefined && (
              <span className="text-xs font-normal text-muted-foreground tabular-nums">
                {section.count}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

/** Tweak "Column in the page": the block's sections in a narrow column inside the page area. */
function SectionColumn() {
  const block = useShownBlock();
  const place = usePlace();
  if (!block || block.sections.length === 0 || place.kind !== "block") return null;
  return (
    <nav
      aria-label={`${block.name} sections`}
      className="flex w-48 shrink-0 flex-col gap-3 border-r bg-background p-2"
    >
      <div className="flex h-8 items-center gap-2 px-2 pt-1">
        <BlockIcon block={block} variant="tile" size="sm" />
        <span className="truncate text-sm font-semibold">{block.name}</span>
      </div>
      <ul className="flex flex-col gap-0.5">
        {block.sections.map((section) => {
          const active = place.section === section.id;
          return (
            <li key={section.id}>
              <button
                type="button"
                onClick={() => openSection(block, section.id)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-8 w-full items-center gap-2 rounded-md px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-accent font-medium text-accent-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                <span className="truncate">{section.name}</span>
                {section.count !== undefined && (
                  <span className="ml-auto text-xs font-normal tabular-nums">{section.count}</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
