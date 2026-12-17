// PROTOTYPE ONLY. Shell 7, "Dock" (macOS Dock, Arc, Raycast).
// Content fills the window. A small floating dock and the keyboard do the navigating; the only
// other chrome is the workspace at the start of every page header and search and the account at
// its end. A block's sections are tabs in the page, and a hover on its tile jumps straight to one.
// With many blocks the dock keeps tiles for the first groups and folds the later groups into
// stacks, so it never grows past what the window can hold.
// Tweaks: dock at the bottom or on the left, icons alone or with labels.
// Phone form: a fixed bottom bar with Home, Inbox, the blocks used most and "All".
import {
  ChevronsUpDown,
  Home,
  Inbox,
  LayoutGrid,
  Pin,
  Plus,
  Search,
  Settings,
  type LucideIcon,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  type RefObject,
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
  useDevice,
  useInbox,
  usePinned,
  usePlace,
  useResume,
  useWorkspace,
  parseAt,
} from "../nav";
import { Content } from "../shared/content";
import { BlockIcon, OpensOutside, WorkspaceAvatar } from "../shared/identity";
import { UserMenu } from "../shared/menus";
import { WorkspaceButton, WorkspaceMenu } from "../shared/workspace-menu";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "../ui/hover-card";
import { Kbd } from "../ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";

/** Tiles past this many stop being readable at a glance, however wide the window is. */
const MOST_TILES = 8;

export default function DockShell() {
  const phone = useDevice() === "phone";
  const left = useTweak("dock-side") === "left";
  const labels = useTweak("dock-style") === "labels";
  const frame = useRef<HTMLDivElement>(null);
  const room = useRoom(frame, left, !phone);

  if (phone) return <PhoneDock />;

  // The dock floats over a margin of its own, so nothing in the page hides behind it.
  const clearance = left
    ? labels
      ? "pl-24"
      : "pl-[4.5rem]"
    : labels
      ? "pb-[5.75rem]"
      : "pb-[4.5rem]";
  return (
    <div ref={frame} className="relative flex h-full min-h-0 flex-col bg-background">
      <Content leading={<WorkspaceCrumb />} trailing={<HeaderEnd />} className={clearance} />
      <Dock left={left} labels={labels} room={room} />
    </div>
  );
}

/** Length of the shell along the dock, so the dock knows how much it may hold. */
function useRoom(frame: RefObject<HTMLDivElement | null>, left: boolean, mounted: boolean): number {
  const [room, setRoom] = useState(1200);
  useEffect(() => {
    const element = frame.current;
    if (!element || !mounted) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setRoom(left ? entry.contentRect.height : entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [frame, left, mounted]);
  return room;
}

// ---------------------------------------------------------------- page header slots

/** The workspace, at the start of every page header: identity first, then the place. */
function WorkspaceCrumb({ compact }: { compact?: boolean }) {
  const { workspace } = useWorkspace();
  return (
    <>
      <WorkspaceMenu
        trigger={
          <button
            type="button"
            aria-label={`${workspace.name}, switch workspace`}
            className="-ml-1 flex h-8 shrink-0 items-center gap-2 rounded-lg px-1.5 text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-muted"
          >
            <WorkspaceAvatar workspace={workspace} />
            {!compact && (
              <>
                <span className="max-w-44 truncate font-medium">{workspace.name}</span>
                <ChevronsUpDown className="size-3.5 text-muted-foreground" />
              </>
            )}
          </button>
        }
      />
      {!compact && (
        <span aria-hidden className="text-border">
          /
        </span>
      )}
    </>
  );
}

function HeaderEnd({ compact }: { compact?: boolean }) {
  const { instance } = useWorkspace();
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size={compact ? "icon" : "sm"}
              aria-label="Search and commands"
              className="text-muted-foreground"
              onClick={() => openOverlay("palette")}
            >
              <Search />
              {!compact && <Kbd>⌘K</Kbd>}
            </Button>
          }
        />
        <TooltipContent>Search and commands</TooltipContent>
      </Tooltip>
      <UserMenu
        side="bottom"
        align="end"
        trigger={
          <button
            type="button"
            aria-label={`${instance.account.name}, account`}
            className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-[10px] font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            {ME.initials}
          </button>
        }
      />
    </>
  );
}

// ---------------------------------------------------------------- what the dock holds

type Entry = { kind: "tile"; block: Block } | { kind: "stack"; group: string; blocks: Block[] };

/**
 * Tiles while they fit, stacks for the rest. Whole navigation groups stay together: the first
 * groups keep their tiles, the later ones fold into one stack each.
 */
function planDock(blocks: Block[], slots: number): Entry[] {
  const groups = groupBlocks(blocks);
  const plan = (open: number): { entries: Entry[]; tiles: number } => {
    const entries = groups.flatMap(({ group, blocks: members }, index): Entry[] =>
      index < open || members.length === 1
        ? members.map((block) => ({ kind: "tile", block }))
        : [{ kind: "stack", group, blocks: members }],
    );
    return { entries, tiles: entries.filter((entry) => entry.kind === "tile").length };
  };
  for (let open = groups.length; open > 0; open -= 1) {
    const { entries, tiles } = plan(open);
    if (tiles <= MOST_TILES && entries.length <= slots) return entries;
  }
  return plan(0).entries;
}

// ---------------------------------------------------------------- the dock

function Dock({ left, labels, room }: { left: boolean; labels: boolean; room: number }) {
  const blocks = useBlocks();
  const place = usePlace();
  const pins = usePinned();
  const { unread, needsYou } = useInbox();
  const settingsOpen = useProto((s) => s.settings !== null);
  const current = place.kind === "block" && !settingsOpen ? place.block : null;

  // Along the dock: four fixed items, two dividers, the dock's own padding and its margins.
  const unit = labels ? (left ? 56 : 66) : 42;
  const slots = Math.max(3, Math.floor((room - 4 * unit - 18 - 14 - 24) / unit));
  const entries = planDock(blocks, slots);
  const side = left ? "right" : "top";
  const shape = { left, labels };

  return (
    <nav
      aria-label="Dock"
      className={cn(
        "absolute z-20 flex items-center gap-0.5 rounded-2xl border bg-popover p-1.5 text-popover-foreground shadow-md",
        left
          ? "top-1/2 left-3 max-h-[calc(100%-1.5rem)] -translate-y-1/2 flex-col"
          : "bottom-3 left-1/2 max-w-[calc(100%-1.5rem)] -translate-x-1/2",
      )}
    >
      {pins.length > 0 ? (
        <HoverCard>
          <HoverCardTrigger
            delay={250}
            closeDelay={120}
            render={
              <DockButton
                {...shape}
                label="Home"
                active={place.kind === "home" && !settingsOpen}
                onClick={() => go("home")}
              >
                <Glyph icon={Home} />
              </DockButton>
            }
          />
          <HoverCardContent side={side} sideOffset={10} className="w-60 p-1.5">
            <p className="flex items-center px-2 py-1 text-xs font-medium">
              Home
              <Kbd className="ml-auto">G H</Kbd>
            </p>
            <p className="px-2 pt-1 pb-0.5 text-xs text-muted-foreground">Pinned</p>
            {pins.map((pin) => (
              <button
                key={pin.label}
                type="button"
                onClick={() => go(pin.at, { peek: pin.peek ?? null })}
                className={JUMP}
              >
                <Pin className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{pin.label}</span>
              </button>
            ))}
          </HoverCardContent>
        </HoverCard>
      ) : (
        <Hint label="Home" keys="G H" side={side}>
          <DockButton
            {...shape}
            label="Home"
            active={place.kind === "home" && !settingsOpen}
            onClick={() => go("home")}
          >
            <Glyph icon={Home} />
          </DockButton>
        </Hint>
      )}
      <Hint
        label="Inbox"
        keys="G I"
        note={
          needsYou.length > 0
            ? `${String(needsYou.length)} need you`
            : unread > 0
              ? `${String(unread)} unread`
              : undefined
        }
        side={side}
      >
        <DockButton
          {...shape}
          label="Inbox"
          active={place.kind === "inbox" && !settingsOpen}
          onClick={() => go("inbox")}
        >
          <span className="relative">
            <Glyph icon={Inbox} />
            {unread > 0 ? (
              <span className="absolute -top-0.5 -right-1 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] leading-none font-medium text-primary-foreground tabular-nums ring-2 ring-popover">
                {unread}
              </span>
            ) : needsYou.length > 0 ? (
              <span className="absolute top-1 right-1 size-2 rounded-full bg-warning ring-2 ring-popover" />
            ) : null}
          </span>
        </DockButton>
      </Hint>

      <Divider left={left} />

      {blocks.length === 0 ? (
        <FirstBlock left={left} />
      ) : (
        <div
          className={cn(
            "flex items-center gap-0.5 no-scrollbar",
            // The scroller reaches over the dock's padding so marks at a tile's edge stay whole.
            left
              ? "-mx-1.5 min-h-0 flex-col overflow-y-auto px-1.5"
              : "-my-1.5 min-w-0 overflow-x-auto py-1.5",
          )}
        >
          {entries.map((entry) =>
            entry.kind === "tile" ? (
              <BlockTile
                key={entry.block.id}
                block={entry.block}
                active={current === entry.block.id}
                {...shape}
              />
            ) : (
              <Stack
                key={entry.group}
                group={entry.group}
                blocks={entry.blocks}
                current={current}
                {...shape}
              />
            ),
          )}
        </div>
      )}

      <Divider left={left} />

      {blocks.length > 0 && (
        <Hint label="Add a block" side={side}>
          <DockButton {...shape} label="Add" onClick={() => openOverlay("catalogue")}>
            <Glyph icon={Plus} />
          </DockButton>
        </Hint>
      )}
      <Hint label="Settings" keys="⌘," side={side}>
        <DockButton
          {...shape}
          label="Settings"
          active={settingsOpen}
          onClick={() => openSettings()}
        >
          <Glyph icon={Settings} />
        </DockButton>
      </Hint>
    </nav>
  );
}

const JUMP =
  "flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring";

function Divider({ left }: { left: boolean }) {
  return (
    <span
      aria-hidden
      className={cn("shrink-0 bg-border", left ? "my-1 h-px w-6" : "mx-1 h-6 w-px")}
    />
  );
}

function Glyph({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="grid size-8 shrink-0 place-items-center">
      <Icon className="size-[18px]" />
    </span>
  );
}

type Shape = { left: boolean; labels: boolean };

/** One place in the dock: a 32px mark, an optional label under it and a dot when it is current. */
function DockButton({
  label,
  active = false,
  left,
  labels,
  children,
  className,
  ...props
}: Shape & {
  label: string;
  active?: boolean;
  children: ReactNode;
} & Omit<ComponentProps<"button">, "children">) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-current={active ? "page" : undefined}
      {...props}
      className={cn(
        "relative flex shrink-0 flex-col items-center rounded-xl outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-accent",
        labels ? (left ? "w-16 gap-0.5 py-1" : "w-16 gap-1 py-1.5") : "size-10 justify-center",
        active ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
        className,
      )}
    >
      {children}
      {labels ? (
        <span
          className={cn(
            "max-w-full truncate text-[10px] leading-3",
            active ? "font-medium text-foreground" : "text-muted-foreground",
          )}
        >
          {label}
        </span>
      ) : (
        active && (
          <span
            aria-hidden
            className={cn(
              "absolute size-1 rounded-full bg-foreground",
              left
                ? "top-1/2 -left-[3px] -translate-y-1/2"
                : "-bottom-[3px] left-1/2 -translate-x-1/2",
            )}
          />
        )
      )}
    </button>
  );
}

function Hint({
  label,
  note,
  keys,
  side,
  children,
}: {
  label: string;
  note?: string | undefined;
  keys?: string;
  side: "top" | "right";
  children: ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side={side} sideOffset={10}>
        {label}
        {note && <span className="opacity-70">{note}</span>}
        {keys && <Kbd>{keys}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
}

/** The corner mark of an external block. */
function OutsideCorner() {
  return (
    <span className="absolute -top-1 -right-1 grid size-3.5 place-items-center rounded-full bg-popover ring-1 ring-border">
      <OpensOutside className="size-2.5 text-foreground" />
    </span>
  );
}

function BlockTile({ block, active, left, labels }: Shape & { block: Block; active: boolean }) {
  const side = left ? "right" : "top";
  const external = block.kind === "external";
  const button = (
    <DockButton
      left={left}
      labels={labels}
      label={block.name}
      active={active}
      onClick={() => openBlock(block)}
    >
      <span className="relative">
        <BlockIcon block={block} variant="tile" />
        {external && <OutsideCorner />}
      </span>
    </DockButton>
  );

  if (block.sections.length === 0) {
    return (
      <Hint label={block.name} note={external ? "opens outside Snowblocks" : undefined} side={side}>
        {button}
      </Hint>
    );
  }
  return (
    <HoverCard>
      <HoverCardTrigger delay={250} closeDelay={120} render={button} />
      <HoverCardContent side={side} sideOffset={10} className="w-52 p-1.5">
        <p className="flex items-center gap-2 px-2 py-1 text-xs font-medium">
          {block.name}
          {block.unread ? (
            <span className="ml-auto font-normal text-muted-foreground tabular-nums">
              {block.unread} new
            </span>
          ) : null}
        </p>
        <Sections block={block} />
      </HoverCardContent>
    </HoverCard>
  );
}

function Sections({ block }: { block: Block }) {
  const place = usePlace();
  return (
    <ul className="flex flex-col">
      {block.sections.map((section) => {
        const here =
          place.kind === "block" && place.block === block.id && place.section === section.id;
        return (
          <li key={section.id}>
            <button
              type="button"
              onClick={() => openSection(block, section.id)}
              aria-current={here ? "page" : undefined}
              className={cn(JUMP, here && "bg-accent font-medium")}
            >
              <span className="truncate">{section.name}</span>
              {section.count !== undefined && (
                <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums">
                  {section.count}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** A navigation group folded into one place. It fans out on hover or click. */
function Stack({
  group,
  blocks,
  current,
  left,
  labels,
}: Shape & { group: string; blocks: Block[]; current: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        openOnHover
        delay={120}
        closeDelay={160}
        render={
          <DockButton
            left={left}
            labels={labels}
            label={group}
            active={blocks.some((block) => block.id === current)}
          >
            <span className="grid size-8 grid-cols-2 place-items-center gap-0.5 rounded-lg bg-muted p-1">
              {blocks.slice(0, 4).map((block) => (
                <BlockIcon
                  key={block.id}
                  block={block}
                  variant="tile"
                  size="sm"
                  className="size-[11px] rounded-[3px] text-[7px] [&_svg]:size-2"
                />
              ))}
            </span>
          </DockButton>
        }
      />
      <PopoverContent side={left ? "right" : "top"} sideOffset={10} className="w-60 gap-0 p-1.5">
        <p className="px-2 py-1 text-xs font-medium">
          {group}
          <span className="ml-1.5 font-normal text-muted-foreground tabular-nums">
            {blocks.length}
          </span>
        </p>
        {blocks.map((block) => (
          <div key={block.id} className="flex flex-col">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openBlock(block);
              }}
              aria-current={current === block.id ? "page" : undefined}
              className={cn(JUMP, "gap-2.5", current === block.id && "bg-accent font-medium")}
            >
              <BlockIcon block={block} variant="tile" size="sm" />
              <span className="truncate">{block.name}</span>
              {block.kind === "external" && <OpensOutside className="ml-auto" />}
            </button>
            {block.sections.length > 0 && (
              <div className="flex flex-wrap gap-x-3 gap-y-1 pt-0.5 pr-2 pb-1.5 pl-[2.625rem]">
                {block.sections.map((section) => (
                  <button
                    key={section.id}
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      openSection(block, section.id);
                    }}
                    className="rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {section.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}

/** First visit: the dock has one job, so it says it in words. */
function FirstBlock({ left }: { left: boolean }) {
  if (!left) {
    return (
      <button
        type="button"
        onClick={() => openOverlay("catalogue")}
        className="flex h-10 shrink-0 items-center gap-2 rounded-xl bg-primary pr-3.5 pl-2.5 text-[13px] font-medium text-primary-foreground outline-none hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Plus className="size-4" />
        Add your first block
      </button>
    );
  }
  return (
    <span className="relative">
      <button
        type="button"
        aria-label="Add your first block"
        onClick={() => openOverlay("catalogue")}
        className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground outline-none hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Plus className="size-[18px]" />
      </button>
      <span
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-full ml-4 -translate-y-1/2 rounded-md bg-foreground px-2.5 py-1.5 text-xs whitespace-nowrap text-background"
      >
        Add your first block
      </span>
    </span>
  );
}

// ---------------------------------------------------------------- phone

function PhoneDock() {
  const blocks = useBlocks();
  const place = usePlace();
  const resume = useResume();
  const { workspace } = useWorkspace();
  const { unread, needsYou } = useInbox();
  const settingsOpen = useProto((s) => s.settings !== null);
  const [sheet, setSheet] = useState(false);

  // "Most used" stands in for real usage: the blocks with work left open, then navigation order.
  const recent = resume.flatMap((item) => {
    const at = parseAt(item.at);
    return at.kind === "block" ? [at.block] : [];
  });
  const ranked = [
    ...recent.flatMap((id) => blocks.find((block) => block.id === id) ?? []),
    ...blocks.filter((block) => block.kind !== "external"),
    ...blocks,
  ];
  const favourites = ranked.filter((block, index) => ranked.indexOf(block) === index).slice(0, 3);
  const current = place.kind === "block" && !settingsOpen ? place.block : null;
  const elsewhere = current !== null && !favourites.some((block) => block.id === current);
  const pick = (action: () => void) => () => {
    setSheet(false);
    action();
  };

  const tab = (active: boolean) =>
    cn(
      "relative flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 px-0.5 text-[10px] outline-none focus-visible:bg-accent",
      active ? "font-medium text-foreground" : "text-muted-foreground",
    );

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <Content leading={<WorkspaceCrumb compact />} trailing={<HeaderEnd compact />} />

      <nav
        aria-label="Dock"
        className="flex shrink-0 border-t bg-background px-1 pb-[env(safe-area-inset-bottom)]"
      >
        <button
          type="button"
          onClick={() => go("home")}
          aria-current={place.kind === "home" && !settingsOpen ? "page" : undefined}
          className={tab(place.kind === "home" && !settingsOpen)}
        >
          <Home className="size-5" />
          Home
        </button>
        <button
          type="button"
          onClick={() => go("inbox")}
          aria-current={place.kind === "inbox" && !settingsOpen ? "page" : undefined}
          className={tab(place.kind === "inbox" && !settingsOpen)}
        >
          <span className="relative">
            <Inbox className="size-5" />
            {unread > 0 ? (
              <span className="absolute -top-1.5 left-3 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] leading-none font-medium text-primary-foreground tabular-nums">
                {unread}
              </span>
            ) : needsYou.length > 0 ? (
              <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-warning ring-2 ring-background" />
            ) : null}
          </span>
          Inbox
        </button>
        {favourites.map((block) => (
          <button
            key={block.id}
            type="button"
            onClick={() => openBlock(block)}
            aria-current={current === block.id ? "page" : undefined}
            className={tab(current === block.id)}
          >
            <span className="relative">
              <BlockIcon block={block} variant="tile" size="sm" className="size-5 rounded-[5px]" />
              {block.kind === "external" && <OutsideCorner />}
            </span>
            <span className="max-w-full truncate">{block.name}</span>
          </button>
        ))}
        {blocks.length === 0 ? (
          <button type="button" onClick={() => openOverlay("catalogue")} className={tab(true)}>
            <span className="grid size-5 place-items-center rounded-[5px] bg-primary text-primary-foreground">
              <Plus className="size-3.5" />
            </span>
            Add a block
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setSheet(true)}
          aria-current={elsewhere ? "page" : undefined}
          className={tab(elsewhere)}
        >
          <LayoutGrid className="size-5" />
          All
        </button>
      </nav>

      <Sheet open={sheet} onOpenChange={setSheet}>
        <SheetContent side="bottom" className="max-h-[86dvh] gap-0 overflow-y-auto p-2 pb-4">
          <SheetTitle className="sr-only">Everything in {workspace.name}</SheetTitle>
          <WorkspaceButton className="mr-10 hover:bg-muted aria-expanded:bg-muted" />
          {groupBlocks(blocks).map(({ group, blocks: members }) => (
            <section key={group} aria-label={group} className="flex flex-col pt-3">
              <h2 className="px-2 pb-1.5 text-xs text-muted-foreground">{group}</h2>
              <div className="grid grid-cols-4 gap-y-1">
                {members.map((block) => (
                  <button
                    key={block.id}
                    type="button"
                    onClick={pick(() => openBlock(block))}
                    aria-current={current === block.id ? "page" : undefined}
                    className={cn(
                      "flex min-w-0 flex-col items-center gap-1.5 rounded-xl px-1 py-2 text-xs outline-none active:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                      current === block.id && "bg-accent font-medium",
                    )}
                  >
                    <span className="relative">
                      <BlockIcon block={block} variant="tile" size="lg" />
                      {block.kind === "external" && <OutsideCorner />}
                    </span>
                    <span className="max-w-full truncate">{block.name}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
          <div className="mt-3 flex flex-col border-t pt-2">
            <button
              type="button"
              onClick={pick(() => openOverlay("catalogue"))}
              className={JUMP_TALL}
            >
              <Plus className="size-4 text-muted-foreground" />
              {blocks.length === 0 ? "Add your first block" : "Add a block"}
            </button>
            <button type="button" onClick={pick(() => openSettings())} className={JUMP_TALL}>
              <Settings className="size-4 text-muted-foreground" />
              Settings
            </button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

const JUMP_TALL = cn(JUMP, "h-11 gap-3 text-sm");
