// PROTOTYPE ONLY. The rail of blocks: where Discord keeps its servers.
// Home and Inbox come first and scroll with the rest, as Discord's Home tile does. While first-run
// onboarding is within reach, "Get started" is a tile of its own above them. Then square
// tiles with a pill on the left edge that grows from unread (short) through hover to selected
// (full height), a count where something needs you, folders, and drag to reorder.
import { ArrowDown, ArrowUp, Check, Flag, Folder, Home, Inbox, Plus } from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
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
import { OpensOutside } from "../shared/identity";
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

const tone = (hue: number) => (hue === 0 ? "var(--foreground)" : `oklch(0.58 0.16 ${String(hue)})`);

/**
 * A solid tile in the block's colour. A stand-in: each block is meant to get artwork of its own,
 * the way a Discord server has an icon.
 */
function fillOf(hue: number): CSSProperties {
  return { background: tone(hue), color: hue === 0 ? "var(--background)" : "white" };
}

/** A block's glyph, or the first letter of an external app. */
function Glyph({ block, small = false }: { block: Block; small?: boolean }) {
  const Icon = block.icon;
  if (block.kind === "external" || !Icon) {
    return (
      <span className={cn("leading-none font-semibold", small ? "text-[8px]" : "text-[15px]")}>
        {block.name.charAt(0)}
      </span>
    );
  }
  return <Icon aria-hidden className={small ? "size-2.5" : "size-5"} />;
}

// ---------------------------------------------------------------- drag and drop

type Dnd = {
  dragging: string | null;
  over: Drop | null;
  start: (id: string) => void;
  hover: (drop: Drop | null) => void;
  finish: (commit: boolean) => void;
};
const DndContext = createContext<Dnd>({
  dragging: null,
  over: null,
  start: () => undefined,
  hover: () => undefined,
  finish: () => undefined,
});

/** Handlers that make a tile draggable and a drop target. `into` allows "drop onto". */
function useDrag(id: string, options: { into: boolean }) {
  const dnd = useContext(DndContext);
  const over = dnd.over?.target === id ? dnd.over.zone : null;
  return {
    over,
    lifted: dnd.dragging === id,
    handlers: {
      draggable: true,
      onDragStart: (event: DragEvent<HTMLElement>) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", id);
        dnd.start(id);
      },
      onDragEnd: () => dnd.finish(false),
      onDragOver: (event: DragEvent<HTMLElement>) => {
        if (!dnd.dragging || dnd.dragging === id) return;
        event.preventDefault();
        const box = event.currentTarget.getBoundingClientRect();
        const y = (event.clientY - box.top) / box.height;
        const draggingFolder = dnd.dragging.startsWith("f:");
        const zone: Drop["zone"] =
          options.into && !draggingFolder && y > 0.28 && y < 0.72
            ? "into"
            : y < 0.5
              ? "before"
              : "after";
        if (dnd.over?.target !== id || dnd.over.zone !== zone) dnd.hover({ target: id, zone });
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        event.preventDefault();
        dnd.finish(true);
      },
    },
  };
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

const TILE =
  "relative grid size-10 shrink-0 place-items-center rounded-xl outline-none transition-[filter,box-shadow,opacity,transform] duration-150 hover:brightness-[0.96] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-(--rail) active:translate-y-px dark:hover:brightness-110";
const NEUTRAL = "bg-foreground/[0.07] text-muted-foreground hover:text-foreground";

function Row({
  label,
  hint,
  active = false,
  unread = false,
  over = null,
  menu,
  children,
}: {
  /** The name, shown beside the tile on hover. */
  label: string;
  /** Tooltip text when it should say more than the label. */
  hint?: string;
  active?: boolean;
  unread?: boolean;
  over?: Drop["zone"] | null;
  /** Items of the right-click menu. */
  menu?: ReactNode;
  children: ReactElement;
}) {
  const dragging = useContext(DndContext).dragging !== null;
  const row = (
    <div className="group/row relative flex w-full flex-col items-center">
      <span
        aria-hidden
        className="pointer-events-none absolute top-0 left-0 flex h-10 items-center"
      >
        <span
          className={cn(
            "w-1 rounded-r-full bg-foreground transition-[height,opacity] duration-200 ease-out",
            active
              ? "h-10"
              : unread
                ? "h-2 group-hover/row:h-5"
                : "h-0 opacity-0 group-hover/row:h-5 group-hover/row:opacity-100",
          )}
        />
      </span>
      {over === "before" && <DropLine className="-top-[5px]" />}
      {dragging ? (
        children
      ) : (
        <Tooltip>
          <TooltipTrigger render={children} />
          <TooltipContent side="right" sideOffset={10}>
            {hint ?? label}
          </TooltipContent>
        </Tooltip>
      )}
      {over === "after" && <DropLine className="-bottom-[5px]" />}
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

function DropLine({ className }: { className: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute z-10 h-1 w-10 rounded-full bg-success",
        className,
      )}
    />
  );
}

/** The count on the lower right corner of a tile. */
function Count({ children }: { children: ReactNode }) {
  return (
    <span className="absolute -right-1 -bottom-1 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums ring-[2.5px] ring-(--rail)">
      {children}
    </span>
  );
}

function Rule() {
  return <span aria-hidden className="h-px w-8 shrink-0 rounded-full bg-foreground/10" />;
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
      over={drag.over === "into" ? null : drag.over}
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
        onClick={(event: MouseEvent) =>
          openBlock(block, { newTab: event.metaKey || event.ctrlKey })
        }
        {...drag.handlers}
        className={cn(
          TILE,
          // Every tile is solid, so the open one also gets a ring; the pill alone is easy to miss.
          active && "ring-2 ring-foreground/80 ring-offset-2 ring-offset-(--rail)",
          drag.lifted && "opacity-40",
          drag.over === "into" &&
            "scale-110 ring-2 ring-success ring-offset-2 ring-offset-(--rail)",
        )}
        style={fillOf(block.hue)}
      >
        <Glyph block={block} />
        {external && (
          <span className="absolute -top-1 -right-1 grid size-4 place-items-center rounded-full bg-(--rail)">
            <OpensOutside className={cn("size-3", justOpened && "text-foreground")} />
          </span>
        )}
        {needsYou > 0 && <Count>{needsYou}</Count>}
      </button>
    </Row>
  );
}

const FOLDER_HUES: (number | undefined)[] = [undefined, 25, 60, 145, 200, 255, 300, 340];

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
                  className="grid size-8 place-items-center rounded-lg text-white outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  style={
                    option === undefined
                      ? {
                          background: "color-mix(in oklab, var(--foreground) 12%, transparent)",
                          color: "var(--foreground)",
                        }
                      : { background: tone(option) }
                  }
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
  const members = entry.blocks.flatMap((id) => {
    const block = blocks.find((candidate) => candidate.id === id);
    return block ? [block] : [];
  });
  const holdsCurrent = place.kind === "block" && entry.blocks.includes(place.block);
  const needsYou = inbox.needsYou.filter((item) => entry.blocks.includes(item.block)).length;
  const unread = members.some((block) => (block.unread ?? 0) > 0) || needsYou > 0;
  const onToggle = () => save(toggleFolder(entries, entry.id));
  const tint = (share: number): CSSProperties =>
    entry.hue === undefined
      ? { background: "color-mix(in oklab, var(--foreground) 7%, transparent)" }
      : { background: `color-mix(in oklab, ${tone(entry.hue)} ${String(share)}%, transparent)` };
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
  const dropRing =
    drag.over === "into" && "scale-110 ring-2 ring-success ring-offset-2 ring-offset-(--rail)";

  if (!entry.open) {
    return (
      <>
        <Row
          label={entry.name}
          hint={`${entry.name}, ${String(members.length)} blocks`}
          active={holdsCurrent}
          unread={unread}
          over={drag.over === "into" ? null : drag.over}
          menu={menu}
        >
          <button
            type="button"
            aria-label={`${entry.name}, folder of ${String(members.length)} blocks`}
            aria-expanded={false}
            data-needs={needsYou > 0 ? needsYou : undefined}
            onClick={onToggle}
            {...drag.handlers}
            className={cn(
              TILE,
              "grid-cols-2 grid-rows-2 gap-[3px] p-[6px]",
              drag.lifted && "opacity-40",
              dropRing,
            )}
            style={tint(holdsCurrent ? 34 : 22)}
          >
            {members.slice(0, 4).map((block) => (
              <span
                key={block.id}
                aria-hidden
                className="grid size-full place-items-center rounded-[4px]"
                style={fillOf(block.hue)}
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
    <div data-folder={entry.id} className="relative flex w-full flex-col items-center gap-2 py-1">
      <span
        aria-hidden
        className="absolute inset-y-0 left-1/2 w-12 -translate-x-1/2 rounded-2xl"
        style={tint(13)}
      />
      <Row
        label={entry.name}
        hint={`${entry.name}, close folder`}
        over={drag.over === "into" ? null : drag.over}
        menu={menu}
      >
        <button
          type="button"
          aria-label={`${entry.name}, close folder`}
          aria-expanded
          onClick={onToggle}
          {...drag.handlers}
          className={cn(
            TILE,
            entry.hue === undefined ? "text-muted-foreground hover:text-foreground" : "text-white",
            drag.lifted && "opacity-40",
            dropRing,
          )}
          style={entry.hue === undefined ? undefined : { background: tone(entry.hue) }}
        >
          <Folder className="size-5" />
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
 * Home and Inbox: the two places that belong to the workspace, not to a block. They head the
 * list and scroll away with it, the way Discord's Home tile does. "Get started" sits above them
 * at the very top of the rail until first-run onboarding is finished or skipped.
 */
function TopTiles({ inbox }: { inbox: boolean }) {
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
            className={cn(TILE, atStart ? "bg-primary text-primary-foreground" : NEUTRAL)}
          >
            <Flag className="size-5" />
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
          className={cn(TILE, atHome ? "bg-primary text-primary-foreground" : NEUTRAL)}
        >
          <Home className="size-5" />
        </button>
      </Row>
      {inbox && (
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
            className={cn(TILE, atInbox ? "bg-primary text-primary-foreground" : NEUTRAL)}
          >
            <Inbox className="size-5" />
            {needsYou.length > 0 && <Count>{needsYou.length}</Count>}
          </button>
        </Row>
      )}
      <Rule />
    </>
  );
}

// ---------------------------------------------------------------- the rail

export function Rail({
  foot,
  inbox = true,
  className,
}: {
  /** Drawn under the list, fixed. */
  foot?: ReactNode;
  /** False where the Inbox has a place of its own outside the rail: a phone's bottom bar. */
  inbox?: boolean;
  className?: string;
}) {
  const blocks = useBlocks();
  const { key, entries } = useRail();
  const at = useProto((s) => s.at);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<Drop | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scroller.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [at]);

  const dnd = useMemo<Dnd>(
    () => ({
      dragging,
      over,
      start: setDragging,
      hover: setOver,
      finish: (commit) => {
        if (commit && dragging && over) saveRail(key, applyDrop(entries, dragging, over));
        setDragging(null);
        setOver(null);
      },
    }),
    [dragging, over, key, entries],
  );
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
      <DndContext.Provider value={dnd}>
        <nav
          aria-label="Blocks"
          className={cn("flex w-[4.5rem] shrink-0 flex-col", className)}
          onDragOver={(event) => {
            // Keep the drop allowed between tiles, so a slow drag does not flash "forbidden".
            if (dragging) event.preventDefault();
          }}
        >
          <div className="relative flex min-h-0 flex-1 flex-col">
            <div
              ref={scroller}
              className="hover-scrollbar min-h-0 flex-1 overflow-x-hidden overflow-y-auto"
            >
              <div className="flex w-[4.5rem] flex-col items-center gap-2 pt-1 pb-3">
                <TopTiles inbox={inbox} />
                <RailEntries entries={entries} blocks={blocks} />
                {blocks.length > 0 && <Rule />}
                <Row label="Add a block">
                  <button
                    type="button"
                    aria-label="Add a block"
                    onClick={() => openOverlay("catalogue")}
                    className={cn(
                      TILE,
                      "rounded-full",
                      blocks.length === 0
                        ? "bg-primary text-primary-foreground"
                        : "bg-foreground/[0.07] text-muted-foreground hover:bg-primary hover:text-primary-foreground hover:brightness-100",
                    )}
                  >
                    <Plus className="size-5" />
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
      </DndContext.Provider>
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
        "absolute left-1/2 z-10 flex h-5 -translate-x-1/2 items-center gap-0.5 rounded-full bg-primary pr-2 pl-1.5 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
        edge === "above" ? "top-1" : "bottom-1.5",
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
