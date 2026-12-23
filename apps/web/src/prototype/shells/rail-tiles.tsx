// PROTOTYPE ONLY. The rail of blocks: where Discord keeps its servers.
// Home and Inbox are fixed at the top and your account at the foot; the blocks between them
// scroll. While first-run onboarding is within reach, "Get started" is a tile of its own above
// Home. Blocks are square tiles with a pill on the left edge that grows from unread (short)
// through hover to selected (full height), a count where something needs you, and folders.
// Drag to reorder is in rail-drag.tsx.
import { ArrowDown, ArrowUp, Check, Flag, Folder, Home, Inbox, Plus } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import {
  go,
  openBlock,
  openOverlay,
  openSettings,
  openTab,
  useBlocks,
  useInbox,
  usePlace,
  useSettingsForm,
  useWorkspace,
} from "../nav";
import { START_NAME, useStart, useSteps } from "../pages/start-model";
import { OpensOutside, paletteColor, paletteProps } from "../shared/identity";
import { useProto, type RailEntry } from "../state";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "../ui/context-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { Button } from "../ui/button";
import { DndProvider, useDrag, useDragging, useRailDrag, useReceiving } from "./rail-drag";
import {
  applyDrop,
  closeAllFolders,
  editFolder,
  moveTo,
  saveRail,
  toggleFolder,
  ungroup,
  useRail,
  type Drop,
  type Move,
} from "./rail-model";

// ---------------------------------------------------------------- colour

/**
 * A tile carries its block's hue, and theme.css paints it in the nearest palette colour.
 * A stand-in: each block is meant to get artwork of its own, the way a Discord server has an icon.
 */

/** A block's glyph, or the first letter of an external app. */
function Glyph({ block, small = false }: { block: Block; small?: boolean }) {
  const Icon = block.icon;
  if (block.kind === "external" || !Icon) {
    return (
      <span
        className={cn(
          "font-semibold",
          small
            ? "text-[8px] leading-none"
            : "rail-letter text-(length:--rail-letter) leading-[1.45]",
        )}
      >
        {block.name.charAt(0)}
      </span>
    );
  }
  return <Icon aria-hidden className={small ? "size-2.5" : "size-(--rail-glyph)"} />;
}

/** The arrangement of the rail and a way to change it, for the right-click menus. */
const RailContext = createContext<{ entries: RailEntry[]; save: (next: RailEntry[]) => void }>({
  entries: [],
  save: () => undefined,
});

/** Discord's "Move to": every move a drag can make, from the right-click menu. */
function MoveMenu({ id, folder = false }: { id: string; folder?: boolean }) {
  const { entries, save } = useContext(RailContext);
  const folders = entries.filter(
    (entry): entry is Extract<RailEntry, { kind: "folder" }> => entry.kind === "folder",
  );
  const home = folders.find((entry) => entry.blocks.includes(id));
  const move = (to: Move) => save(moveTo(entries, id, to));
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger>Move to</ContextMenuSubTrigger>
      <ContextMenuSubContent className="w-48">
        {!folder && (
          <>
            <ContextMenuGroup>
              <ContextMenuItem
                disabled={!home}
                onClick={() => move({ to: "folder", folder: null })}
              >
                No folder
              </ContextMenuItem>
              {folders
                .filter((entry) => entry.id !== home?.id)
                .map((entry) => (
                  <ContextMenuItem
                    key={entry.id}
                    onClick={() => move({ to: "folder", folder: entry.id })}
                  >
                    <span className="truncate">{entry.name}</span>
                  </ContextMenuItem>
                ))}
              <ContextMenuItem onClick={() => move({ to: "folder", folder: "new" })}>
                A new folder
              </ContextMenuItem>
            </ContextMenuGroup>
            <ContextMenuSeparator />
          </>
        )}
        <ContextMenuGroup>
          <ContextMenuItem onClick={() => move({ to: "first" })}>
            {home ? "First in the folder" : "First in the list"}
          </ContextMenuItem>
          <ContextMenuItem onClick={() => move({ to: "last" })}>
            {home ? "Last in the folder" : "Last in the list"}
          </ContextMenuItem>
        </ContextMenuGroup>
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
}

// ---------------------------------------------------------------- one row of the rail

// Every measure is a token of the rail's size: section 6b of theme.css.
const TILE =
  "press relative grid size-(--rail-tile) shrink-0 place-items-center rounded-(--rail-r) outline-none [--icon-stroke:var(--rail-stroke)] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-(--rail-focus) focus-visible:outline-ring";
/** Home, Inbox and the like are places, not blocks, so they are bare icons and not tiles. */
const PLACE = "size-(--rail-place) text-icon hover:bg-wash-on hover:text-foreground";
const PLACE_ON = "size-(--rail-place) bg-wash-press text-foreground";

function Row({
  label,
  hint,
  active = false,
  unread = false,
  id,
  menu,
  children,
}: {
  /** The name, shown beside the tile on hover. */
  label: string;
  /** Tooltip text when it should say more than the label. */
  hint?: string;
  active?: boolean;
  unread?: boolean;
  /** Names the row, so it can slide to its new place when a drop rearranges the rail. */
  id?: string;
  /** Items of the right-click menu. */
  menu?: ReactNode;
  children: ReactElement;
}) {
  const dragging = useDragging();
  const row = (
    <div data-flip={id} className="rail-row group/row relative flex w-full flex-col items-center">
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-(--rail-mark-x) flex items-center"
      >
        {/* One mark, three lengths: a dot for something new, longer under the pointer, longest
            for where you are. */}
        <span
          className={cn(
            "rail-mark w-(--rail-mark-w) rounded-(--rail-mark-r) transition-[height,opacity,background-color] duration-200",
            active
              ? "h-(--rail-mark-on) bg-foreground"
              : unread
                ? "h-(--rail-mark-unread) bg-text-3 group-hover/row:h-(--rail-mark-hover) group-hover/row:bg-foreground"
                : "h-0 bg-foreground opacity-0 group-hover/row:h-(--rail-mark-hover) group-hover/row:opacity-100",
          )}
        />
      </span>
      {/* The tile stays where it is in the tree while something is dragged. Taking it out of
          its tooltip then would redraw it, and a redrawn tile drops whatever it was doing. */}
      <Tooltip disabled={dragging}>
        <TooltipTrigger render={children} />
        <TooltipContent side="right" sideOffset={10}>
          {hint ?? label}
        </TooltipContent>
      </Tooltip>
    </div>
  );
  if (!menu) return row;
  return (
    <ContextMenu>
      <ContextMenuTrigger render={row} />
      <ContextMenuContent className="w-52">{menu}</ContextMenuContent>
    </ContextMenu>
  );
}

/** The count on the lower right corner of a tile. */
function Count({ children }: { children: ReactNode }) {
  return (
    <span className="rail-count absolute right-(--rail-count-x) bottom-(--rail-count-y) grid h-(--rail-count) min-w-(--rail-count) place-items-center rounded-full bg-acc-fill px-(--rail-count-px) text-[10px] leading-none font-semibold text-on-acc tabular-nums">
      {children}
    </span>
  );
}

function Rule() {
  return (
    <span
      aria-hidden
      className="my-(--rail-rule-m) h-px w-(--rail-rule) shrink-0 rounded-full bg-hair-2"
    />
  );
}

// ---------------------------------------------------------------- blocks

function BlockTile({ block, nested = false }: { block: Block; nested?: boolean }) {
  const place = usePlace();
  const settings = useSettingsForm();
  const { workspace } = useWorkspace();
  const needsYou = useInbox().needsYou.filter((item) => item.block === block.id).length;
  const justOpened = useProto((s) => s.handoff?.block === block.id);
  const drag = useDrag(block.id, { into: !nested });
  const external = block.kind === "external";
  const active = place.kind === "block" && place.block === block.id && settings !== "page";
  const hint = [
    block.name,
    external ? "opens outside Snowblocks" : null,
    needsYou > 0 ? `${String(needsYou)} ${needsYou === 1 ? "needs" : "need"} you` : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <Row
      label={block.name}
      hint={hint}
      active={active}
      unread={(block.unread ?? 0) > 0 || needsYou > 0}
      id={block.id}
      menu={
        <>
          <ContextMenuGroup>
            <ContextMenuItem onClick={() => openBlock(block)}>Open</ContextMenuItem>
            <ContextMenuItem onClick={() => go(`b/${block.id}`, { newTab: true })}>
              Open in a new tab
            </ContextMenuItem>
          </ContextMenuGroup>
          <ContextMenuSeparator />
          <ContextMenuGroup>
            <MoveMenu id={block.id} />
          </ContextMenuGroup>
          <ContextMenuSeparator />
          <ContextMenuGroup>
            <ContextMenuItem onClick={() => openSettings("you/notifications")}>
              Notifications from {block.name}
            </ContextMenuItem>
            <ContextMenuItem
              onClick={() => openSettings(external ? "workspace/connections" : "workspace/blocks")}
            >
              {external ? "Connection" : "Block settings"}
            </ContextMenuItem>
          </ContextMenuGroup>
          <ContextMenuSeparator />
          <ContextMenuGroup>
            <ContextMenuItem variant="destructive" onClick={() => openSettings("workspace/blocks")}>
              Remove from {workspace.name}
            </ContextMenuItem>
          </ContextMenuGroup>
        </>
      }
    >
      <button
        type="button"
        aria-label={hint}
        aria-current={active ? "page" : undefined}
        data-block={block.id}
        data-needs={needsYou > 0 ? needsYou : undefined}
        data-on={active ? "" : undefined}
        onClick={(event: MouseEvent) =>
          openBlock(block, { newTab: event.metaKey || event.ctrlKey })
        }
        {...drag}
        {...paletteProps(block.hue)}
        className={cn(TILE, "tile tile-rail")}
      >
        <Glyph block={block} />
        {external && (
          <span className="absolute top-(--rail-out-at) right-(--rail-out-at) grid size-(--rail-out) place-items-center rounded-full bg-frame">
            <OpensOutside
              className={cn("size-(--rail-out-glyph) text-faint", justOpened && "text-foreground")}
            />
          </span>
        )}
        {needsYou > 0 && <Count>{needsYou}</Count>}
      </button>
    </Row>
  );
}

const FOLDER_HUES: (number | undefined)[] = [undefined, 27, 50, 84, 152, 200, 250, 292, 345];

/** Discord's Folder Settings: a name and a colour, both optional. */
function FolderSettings({
  entry,
  onClose,
}: {
  entry: Extract<RailEntry, { kind: "folder" }>;
  onClose: () => void;
}) {
  const { entries, save } = useContext(RailContext);
  const [name, setName] = useState(entry.name);
  const [hue, setHue] = useState(entry.hue);
  const done = () => {
    save(editFolder(entries, entry.id, { name, hue }));
    onClose();
  };
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Folder settings</DialogTitle>
          <DialogDescription>Only you see how your rail is arranged.</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            done();
          }}
        >
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Folder name
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Folder"
              autoFocus
            />
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Folder colour</span>
            <div role="radiogroup" aria-label="Folder colour" className="flex flex-wrap gap-2">
              {FOLDER_HUES.map((option) => (
                <button
                  key={option ?? "none"}
                  type="button"
                  role="radio"
                  aria-checked={hue === option}
                  aria-label={option === undefined ? "No colour" : `Colour ${String(option)}`}
                  onClick={() => setHue(option)}
                  className={cn(
                    "press grid size-8 place-items-center rounded-lg outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring",
                    option === undefined ? "bg-wash-press text-foreground" : "swatch",
                  )}
                  {...(option === undefined ? {} : paletteProps(option))}
                >
                  {hue === option && <Check className="size-4" />}
                </button>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Done</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FolderRows({
  entry,
  blocks,
}: {
  entry: Extract<RailEntry, { kind: "folder" }>;
  blocks: Block[];
}) {
  const place = usePlace();
  const inbox = useInbox();
  const { entries, save } = useContext(RailContext);
  const [editing, setEditing] = useState(false);
  const drag = useDrag(entry.id, { into: true });
  const receiving = useReceiving(entry.id);
  const members = entry.blocks.flatMap((id) => {
    const block = blocks.find((candidate) => candidate.id === id);
    return block ? [block] : [];
  });
  const holdsCurrent = place.kind === "block" && entry.blocks.includes(place.block);
  const needsYou = inbox.needsYou.filter((item) => entry.blocks.includes(item.block)).length;
  const unread = members.some((block) => (block.unread ?? 0) > 0) || needsYou > 0;
  const onToggle = () => save(toggleFolder(entries, entry.id));
  // A folder is a tray: a wash of its colour, or of the ink when it has none.
  const tint = (share: number): CSSProperties =>
    entry.hue === undefined
      ? { background: "var(--wash-on)" }
      : {
          background: `color-mix(in oklab, ${paletteColor(entry.hue)} ${String(share)}%, transparent)`,
        };
  const menu = (
    <>
      <ContextMenuGroup>
        <ContextMenuItem onClick={onToggle}>
          {entry.open ? "Close folder" : "Open folder"}
        </ContextMenuItem>
        <MoveMenu id={entry.id} folder />
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ContextMenuItem onClick={() => setEditing(true)}>Folder settings</ContextMenuItem>
        <ContextMenuItem onClick={() => save(closeAllFolders(entries))}>
          Close all folders
        </ContextMenuItem>
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ContextMenuItem onClick={() => save(ungroup(entries, entry.id))}>
          Remove the folder
        </ContextMenuItem>
      </ContextMenuGroup>
    </>
  );
  const settings = editing ? (
    <FolderSettings entry={entry} onClose={() => setEditing(false)} />
  ) : null;
  if (!entry.open) {
    return (
      <>
        <Row
          label={entry.name}
          hint={`${entry.name}, ${String(members.length)} blocks`}
          active={holdsCurrent}
          unread={unread}
          id={entry.id}
          menu={menu}
        >
          <button
            type="button"
            aria-label={`${entry.name}, folder of ${String(members.length)} blocks`}
            aria-expanded={false}
            data-needs={needsYou > 0 ? needsYou : undefined}
            onClick={onToggle}
            {...drag}
            className={cn(TILE, "grid-cols-2 grid-rows-2 gap-(--rail-mini-gap) p-(--rail-mini-p)")}
            style={tint(holdsCurrent ? 30 : 18)}
          >
            {members.slice(0, 4).map((block) => (
              <span
                key={block.id}
                aria-hidden
                className="rail-mini tile grid size-full place-items-center rounded-(--rail-mini-r)"
                {...paletteProps(block.hue)}
              >
                <Glyph block={block} small />
              </span>
            ))}
            {needsYou > 0 && <Count>{needsYou}</Count>}
          </button>
        </Row>
        {settings}
      </>
    );
  }

  return (
    <div
      data-folder={entry.id}
      data-flip={`tray:${entry.id}`}
      className="relative my-(--rail-tray-m) flex w-full flex-col items-center gap-(--rail-gap) py-(--rail-tray)"
    >
      <span
        aria-hidden
        data-receiving={receiving ? "" : undefined}
        className="rail-tray absolute inset-y-0 left-1/2 w-[calc(var(--rail-tile)+2*var(--rail-tray))] -translate-x-1/2 rounded-[calc(var(--rail-r)+var(--rail-tray))] fade-in"
        style={tint(11)}
      />
      <Row label={entry.name} hint={`${entry.name}, close folder`} id={entry.id} menu={menu}>
        <button
          type="button"
          aria-label={`${entry.name}, close folder`}
          aria-expanded
          onClick={onToggle}
          {...drag}
          className={cn(TILE, "text-icon hover:text-foreground")}
          style={entry.hue === undefined ? undefined : { color: paletteColor(entry.hue) }}
        >
          <Folder className="size-(--rail-glyph)" />
        </button>
      </Row>
      {members.map((block) => (
        <BlockTile key={block.id} block={block} nested />
      ))}
      {settings}
    </div>
  );
}

// ---------------------------------------------------------------- the tiles above the blocks

/**
 * Home and Inbox: the two places that belong to the workspace, not to a block. They are fixed
 * at the top of the rail and the blocks scroll under them. "Get started" sits above them at the
 * very top until first-run onboarding is finished or skipped.
 */
function TopTiles() {
  const place = usePlace();
  const settings = useSettingsForm();
  const start = useStart();
  const steps = useSteps();
  const { unread, needsYou } = useInbox();
  const inShell = settings !== "page";
  const atHome = place.kind === "home" && inShell;
  const atInbox = place.kind === "inbox" && inShell;
  const atStart = place.kind === "start" && inShell;
  const startTile = atStart || start.showing;
  const open = (at: string) => (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey) openTab(at);
    else go(at);
  };

  return (
    <>
      {startTile && (
        <Row
          label={START_NAME}
          hint={`${START_NAME}, ${String(steps.resolved)} of ${String(steps.total)} steps`}
          active={atStart}
        >
          <button
            type="button"
            aria-label={START_NAME}
            aria-current={atStart ? "page" : undefined}
            data-rail="start"
            onClick={open("start")}
            className={cn(TILE, atStart ? PLACE_ON : PLACE)}
          >
            <Flag className="size-(--rail-place-glyph)" />
          </button>
        </Row>
      )}
      <Row label="Home" active={atHome}>
        <button
          type="button"
          aria-label="Home"
          aria-current={atHome ? "page" : undefined}
          data-rail="home"
          onClick={open("home")}
          className={cn(TILE, atHome ? PLACE_ON : PLACE)}
        >
          <Home className="size-(--rail-place-glyph)" />
        </button>
      </Row>
      <Row
        label="Inbox"
        hint={needsYou.length > 0 ? `Inbox, ${String(needsYou.length)} need you` : "Inbox"}
        active={atInbox}
        unread={unread > 0 || needsYou.length > 0}
      >
        <button
          type="button"
          aria-label="Inbox"
          aria-current={atInbox ? "page" : undefined}
          data-rail="inbox"
          onClick={open("inbox")}
          className={cn(TILE, atInbox ? PLACE_ON : PLACE)}
        >
          <Inbox className="size-(--rail-place-glyph)" />
          {needsYou.length > 0 && <Count>{needsYou.length}</Count>}
        </button>
      </Row>
      <Rule />
    </>
  );
}

// ---------------------------------------------------------------- the rail

export function Rail({
  foot,
  className,
}: {
  /** Drawn under the list, fixed. */
  foot?: ReactNode;
  className?: string;
}) {
  const blocks = useBlocks();
  const { key, entries } = useRail();
  const at = useProto((s) => s.at);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scroller.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [at]);

  const onDrop = useCallback(
    (dragged: string, to: Drop) => saveRail(key, applyDrop(entries, dragged, to)),
    [key, entries],
  );
  // A drop that would leave the rail as it is shows no mark and does nothing.
  const moves = useCallback(
    (dragged: string, to: Drop) =>
      JSON.stringify(applyDrop(entries, dragged, to)) !== JSON.stringify(entries),
    [entries],
  );
  const dnd = useRailDrag({ scroller, entries, moves, onDrop });
  const arrangement = useMemo(
    () => ({ entries, save: (next: RailEntry[]) => saveRail(key, next) }),
    [entries, key],
  );

  // Discord's "NEW" pills: what needs you but has scrolled out of sight, above or below.
  const [hidden, setHidden] = useState({ above: 0, below: 0 });
  const needs = useInbox().needsYou.length;
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const measure = () => {
      const view = box.getBoundingClientRect();
      let above = 0;
      let below = 0;
      for (const tile of box.querySelectorAll<HTMLElement>("[data-needs]")) {
        const rect = tile.getBoundingClientRect();
        const count = Number(tile.dataset.needs);
        if (rect.bottom < view.top + 8) above += count;
        else if (rect.top > view.bottom - 12) below += count;
      }
      setHidden((was) => (was.above === above && was.below === below ? was : { above, below }));
    };
    measure();
    box.addEventListener("scroll", measure, { passive: true });
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => {
      box.removeEventListener("scroll", measure);
      watch.disconnect();
    };
  }, [entries, needs]);
  const reveal = (edge: "above" | "below") => {
    const tiles = [...(scroller.current?.querySelectorAll<HTMLElement>("[data-needs]") ?? [])];
    const view = scroller.current?.getBoundingClientRect();
    if (!view) return;
    const target =
      edge === "above"
        ? tiles.findLast((tile) => tile.getBoundingClientRect().bottom < view.top + 8)
        : tiles.find((tile) => tile.getBoundingClientRect().top > view.bottom - 12);
    target?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  return (
    <RailContext.Provider value={arrangement}>
      <DndProvider value={dnd}>
        <nav aria-label="Blocks" className={cn("flex w-(--rail-w) shrink-0 flex-col", className)}>
          {/* Home and Inbox stay put at the top, as your account does at the foot. Only the
              blocks between them scroll. */}
          <div className="flex shrink-0 flex-col items-center gap-(--rail-gap) pt-(--rail-top)">
            <TopTiles />
          </div>
          <div className="relative flex min-h-0 flex-1 flex-col">
            <div
              ref={scroller}
              // The blocks fade out under the rule above and at the foot instead of being cut off.
              className="hover-scrollbar min-h-0 flex-1 overflow-x-hidden overflow-y-auto [scrollbar-width:var(--rail-scrollbar)] [mask-image:linear-gradient(to_bottom,transparent,black_var(--rail-list-top),black_calc(100%-1.25rem),transparent)]"
            >
              <div className="flex w-(--rail-w) flex-col items-center gap-(--rail-gap) pt-(--rail-list-top) pb-3">
                <RailEntries entries={entries} blocks={blocks} />
                {blocks.length > 0 && <Rule />}
                <Row label="Add a block" id="add">
                  <button
                    type="button"
                    aria-label="Add a block"
                    onClick={() => openOverlay("catalogue")}
                    className={cn(
                      TILE,
                      // An empty slot: the outline of a tile that is not there yet.
                      blocks.length === 0
                        ? "bg-primary text-primary-foreground"
                        : "border border-dashed border-hair-3 text-icon hover:border-solid hover:bg-wash-on hover:text-foreground",
                    )}
                  >
                    <Plus className="size-(--rail-glyph)" />
                  </button>
                </Row>
              </div>
            </div>
            {hidden.above > 0 && (
              <Waiting edge="above" count={hidden.above} onClick={() => reveal("above")} />
            )}
            {hidden.below > 0 && (
              <Waiting edge="below" count={hidden.below} onClick={() => reveal("below")} />
            )}
          </div>
          {foot}
        </nav>
      </DndProvider>
    </RailContext.Provider>
  );
}

/** A pill at the edge of the rail for what needs you beyond it. Click to scroll there. */
function Waiting({
  edge,
  count,
  onClick,
}: {
  edge: "above" | "below";
  count: number;
  onClick: () => void;
}) {
  const Arrow = edge === "above" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      aria-label={`${String(count)} ${count === 1 ? "needs" : "need"} you ${edge}`}
      onClick={onClick}
      className={cn(
        "press absolute left-1/2 z-10 flex h-5 -translate-x-1/2 items-center gap-0.5 rounded-full bg-acc-fill pr-2 pl-1.5 text-[10px] leading-none font-semibold text-on-acc tabular-nums shadow-(--sh-lift) outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring",
        edge === "above" ? "top-2.5" : "bottom-1.5",
      )}
    >
      <Arrow className="size-3" />
      {count}
    </button>
  );
}

function RailEntries({ entries, blocks }: { entries: RailEntry[]; blocks: Block[] }) {
  const byId = new Map(blocks.map((block) => [block.id, block]));
  return entries.map((entry) => {
    if (entry.kind === "folder") {
      return <FolderRows key={entry.id} entry={entry} blocks={blocks} />;
    }
    const block = byId.get(entry.id);
    return block ? <BlockTile key={block.id} block={block} /> : null;
  });
}
