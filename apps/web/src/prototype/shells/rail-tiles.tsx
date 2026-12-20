// PROTOTYPE ONLY. The rail of blocks: where Discord keeps its servers.
// Square tiles with a pill on the left edge that grows from unread (short) through hover to
// selected (full height), a count where something needs you, folders, and drag to reorder.
import { ChevronsUpDown, Compass, Folder, Home, Inbox, Plus } from "lucide-react";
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
  tabsMode,
  useBlocks,
  useInbox,
  usePlace,
  useSettingsForm,
  useWorkspace,
} from "../nav";
import { OpensOutside } from "../shared/identity";
import { WorkspaceMenu } from "../shared/workspace-menu";
import { useProto, type RailEntry } from "../state";
import { useTweak } from "../tweaks";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "../ui/context-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import {
  applyDrop,
  saveRail,
  toggleFolder,
  ungroup,
  useRail,
  type Drop,
  type Grouping,
} from "./rail-model";

// ---------------------------------------------------------------- colour

type Fill = "tint" | "solid" | "plain";

const tone = (hue: number) => (hue === 0 ? "var(--foreground)" : `oklch(0.58 0.16 ${String(hue)})`);

function fillOf(hue: number, fill: Fill, active: boolean): CSSProperties {
  if (fill === "solid" || (fill === "plain" && active)) {
    return { background: tone(hue), color: hue === 0 ? "var(--background)" : "white" };
  }
  if (fill === "plain") {
    return {
      background: "color-mix(in oklab, var(--foreground) 7%, transparent)",
      color: "var(--muted-foreground)",
    };
  }
  return {
    background: `color-mix(in oklab, ${tone(hue)} ${active ? "22%" : "14%"}, var(--background))`,
    color: `color-mix(in oklab, ${tone(hue)} 74%, var(--foreground))`,
  };
}

function useFill(): Fill {
  const raw = useTweak("tile-fill");
  return raw === "solid" || raw === "plain" ? raw : "tint";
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
  showLabel = true,
  menu,
  children,
}: {
  label: string;
  /** Tooltip text when it should say more than the label. */
  hint?: string;
  active?: boolean;
  unread?: boolean;
  over?: Drop["zone"] | null;
  showLabel?: boolean;
  /** Items of the right-click menu. */
  menu?: ReactNode;
  children: ReactElement;
}) {
  const labels = useTweak("rail-labels") === "on" && showLabel;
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
      {labels || dragging ? (
        children
      ) : (
        <Tooltip>
          <TooltipTrigger render={children} />
          <TooltipContent side="right" sideOffset={10}>
            {hint ?? label}
          </TooltipContent>
        </Tooltip>
      )}
      {labels && (
        <span
          className={cn(
            "mt-1 w-full truncate px-1 text-center text-[10px] leading-none",
            active ? "font-medium text-foreground" : "text-muted-foreground",
          )}
        >
          {label}
        </span>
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
        "pointer-events-none absolute z-10 h-0.5 w-9 rounded-full bg-success",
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
  const fill = useFill();
  const { workspace } = useWorkspace();
  const tabs = useProto((s) => tabsMode(s) === "workspace");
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
            <ContextMenuItem onClick={() => openBlock(block)}>
              {external ? `Open ${block.name}` : "Open"}
            </ContextMenuItem>
            {tabs && !external && (
              <ContextMenuItem onClick={() => openBlock(block, { newTab: true })}>
                Open in a new tab
              </ContextMenuItem>
            )}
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
        onClick={(event: MouseEvent) =>
          openBlock(block, { newTab: event.metaKey || event.ctrlKey })
        }
        {...drag.handlers}
        className={cn(
          TILE,
          drag.lifted && "opacity-40",
          drag.over === "into" &&
            "scale-110 ring-2 ring-success ring-offset-2 ring-offset-(--rail)",
        )}
        style={fillOf(block.hue, fill, active)}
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

function FolderRows({
  entry,
  blocks,
  onToggle,
  onUngroup,
}: {
  entry: Extract<RailEntry, { kind: "folder" }>;
  blocks: Block[];
  onToggle: () => void;
  onUngroup: () => void;
}) {
  const place = usePlace();
  const fill = useFill();
  const inbox = useInbox();
  const drag = useDrag(entry.id, { into: true });
  const members = entry.blocks.flatMap((id) => {
    const block = blocks.find((candidate) => candidate.id === id);
    return block ? [block] : [];
  });
  const holdsCurrent = place.kind === "block" && entry.blocks.includes(place.block);
  const needsYou = inbox.needsYou.filter((item) => entry.blocks.includes(item.block)).length;
  const unread = members.some((block) => (block.unread ?? 0) > 0) || needsYou > 0;
  const menu = (
    <ContextMenuGroup>
      <ContextMenuItem onClick={onToggle}>
        {entry.open ? "Close folder" : "Open folder"}
      </ContextMenuItem>
      <ContextMenuItem onClick={onUngroup}>Ungroup</ContextMenuItem>
    </ContextMenuGroup>
  );
  const dropRing =
    drag.over === "into" && "scale-110 ring-2 ring-success ring-offset-2 ring-offset-(--rail)";

  if (!entry.open) {
    return (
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
          onClick={onToggle}
          {...drag.handlers}
          className={cn(
            TILE,
            "grid-cols-2 gap-[3px] bg-foreground/[0.07] p-[6px]",
            drag.lifted && "opacity-40",
            dropRing,
          )}
        >
          {members.slice(0, 4).map((block) => (
            <span
              key={block.id}
              aria-hidden
              className="grid size-full place-items-center rounded-[4px]"
              style={fillOf(block.hue, fill === "plain" ? "tint" : fill, false)}
            >
              <Glyph block={block} small />
            </span>
          ))}
          {needsYou > 0 && <Count>{needsYou}</Count>}
        </button>
      </Row>
    );
  }

  return (
    <div className="relative flex w-full flex-col items-center gap-2 py-1">
      <span
        aria-hidden
        className="absolute inset-y-0 left-1/2 w-12 -translate-x-1/2 rounded-2xl bg-foreground/[0.06]"
      />
      <Row
        label={entry.name}
        hint={`${entry.name}, close folder`}
        over={drag.over === "into" ? null : drag.over}
        showLabel={false}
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
            "text-muted-foreground hover:text-foreground",
            drag.lifted && "opacity-40",
            dropRing,
          )}
        >
          <Folder className="size-5" />
        </button>
      </Row>
      {members.map((block) => (
        <BlockTile key={block.id} block={block} nested />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- the tiles above the blocks

function WorkspaceMark({ className }: { className?: string }) {
  const { workspace } = useWorkspace();
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-full place-items-center rounded-[inherit] text-[13px] font-semibold tracking-tight text-white",
        className,
      )}
      style={{ background: `oklch(0.52 0.14 ${String(workspace.hue)})` }}
    >
      {workspace.short}
    </span>
  );
}

function TopTiles() {
  const top = useTweak("rail-top");
  const corner = useTweak("ws-menu") === "corner";
  const inboxTile = useTweak("inbox-at") === "rail";
  const { workspace } = useWorkspace();
  const place = usePlace();
  const settings = useSettingsForm();
  const { unread, needsYou } = useInbox();
  const inShell = settings !== "page";
  const atInbox = place.kind === "inbox" && inShell;
  const atHome =
    (place.kind === "home" || place.kind === "start" || (place.kind === "inbox" && !inboxTile)) &&
    inShell;
  const homeAsMark = top === "workspace" && !corner;
  const showHome = top !== "none";
  const openHome = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey) openTab("home");
    else go("home");
  };
  if (!corner && !showHome && !inboxTile) return <span className="h-1 shrink-0" />;

  return (
    <div className="flex shrink-0 flex-col items-center gap-2 pt-1 pb-2">
      {corner && (
        <Row label={workspace.name} hint={`${workspace.name}, switch workspace`}>
          <WorkspaceMenu
            side="right"
            trigger={
              <button
                type="button"
                aria-label={`${workspace.name}, switch workspace`}
                className={cn(TILE, "aria-expanded:brightness-95")}
              >
                <WorkspaceMark />
                <span className="absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full bg-(--rail) text-muted-foreground">
                  <ChevronsUpDown className="size-2.5" />
                </span>
              </button>
            }
          />
        </Row>
      )}
      {showHome && (
        <Row
          label="Home"
          hint={homeAsMark ? `Home, ${workspace.name}` : "Home"}
          active={atHome}
          unread={!inboxTile && (unread > 0 || needsYou.length > 0) && !atHome}
        >
          <button
            type="button"
            aria-label={homeAsMark ? `Home, ${workspace.name}` : "Home"}
            aria-current={atHome ? "page" : undefined}
            data-rail="home"
            onClick={openHome}
            className={cn(
              TILE,
              !homeAsMark && (atHome ? "bg-primary text-primary-foreground" : NEUTRAL),
            )}
          >
            {homeAsMark ? <WorkspaceMark /> : <Home className="size-5" />}
            {!inboxTile && needsYou.length > 0 && <Count>{needsYou.length}</Count>}
          </button>
        </Row>
      )}
      {inboxTile && (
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
            onClick={() => go("inbox")}
            className={cn(TILE, atInbox ? "bg-primary text-primary-foreground" : NEUTRAL)}
          >
            <Inbox className="size-5" />
            {needsYou.length > 0 && <Count>{needsYou.length}</Count>}
          </button>
        </Row>
      )}
      <Rule />
    </div>
  );
}

// ---------------------------------------------------------------- the rail

export function Rail({
  clear = 0,
  fade = false,
  foot,
  className,
}: {
  /** Room to leave under the last tile so it can scroll clear of a floating panel. */
  clear?: number;
  /** Fade the list out at its lower edge, where it passes behind a floating panel. */
  fade?: boolean;
  /** Drawn under the list, fixed. */
  foot?: ReactNode;
  className?: string;
}) {
  const blocks = useBlocks();
  const { key, entries, grouping } = useRail();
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

  return (
    <DndContext.Provider value={dnd}>
      <nav
        aria-label="Blocks"
        className={cn("flex w-[4.5rem] shrink-0 flex-col", className)}
        onDragOver={(event) => {
          // Keep the drop allowed between tiles, so a slow drag does not flash "forbidden".
          if (dragging) event.preventDefault();
        }}
      >
        <TopTiles />
        <div
          ref={scroller}
          className={cn(
            "hover-scrollbar min-h-0 flex-1 overflow-x-hidden overflow-y-auto",
            fade && "[mask-image:linear-gradient(to_bottom,black_calc(100%-1.25rem),transparent)]",
          )}
        >
          <div
            className="flex w-[4.5rem] flex-col items-center gap-2 pt-0.5"
            style={{ paddingBottom: clear + 8 }}
          >
            <RailEntries
              entries={entries}
              blocks={blocks}
              grouping={grouping}
              onToggle={(id) => saveRail(key, toggleFolder(entries, id))}
              onUngroup={(id) => saveRail(key, ungroup(entries, id))}
            />
            {blocks.length > 0 && <Rule />}
            <Row label="Add a block" showLabel={false}>
              <button
                type="button"
                aria-label="Add a block"
                onClick={() => openOverlay("catalogue")}
                className={cn(
                  TILE,
                  blocks.length === 0
                    ? "bg-primary text-primary-foreground"
                    : "bg-foreground/[0.07] text-muted-foreground hover:bg-primary hover:text-primary-foreground hover:brightness-100",
                )}
              >
                <Plus className="size-5" />
              </button>
            </Row>
            <Row label="Browse blocks" hint="Browse native and community blocks" showLabel={false}>
              <button
                type="button"
                aria-label="Browse blocks"
                onClick={() => openOverlay("catalogue")}
                className={cn(
                  TILE,
                  "bg-foreground/[0.07] text-muted-foreground hover:bg-primary hover:text-primary-foreground hover:brightness-100",
                )}
              >
                <Compass className="size-5" />
              </button>
            </Row>
          </div>
        </div>
        {foot}
      </nav>
    </DndContext.Provider>
  );
}

function RailEntries({
  entries,
  blocks,
  grouping,
  onToggle,
  onUngroup,
}: {
  entries: RailEntry[];
  blocks: Block[];
  grouping: Grouping;
  onToggle: (id: string) => void;
  onUngroup: (id: string) => void;
}) {
  const byId = new Map(blocks.map((block) => [block.id, block]));
  let previousGroup: string | null = null;
  return entries.map((entry) => {
    if (entry.kind === "folder") {
      previousGroup = null;
      return (
        <FolderRows
          key={entry.id}
          entry={entry}
          blocks={blocks}
          onToggle={() => onToggle(entry.id)}
          onUngroup={() => onUngroup(entry.id)}
        />
      );
    }
    const block = byId.get(entry.id);
    if (!block) return null;
    const divide =
      grouping === "dividers" && previousGroup !== null && previousGroup !== block.group;
    previousGroup = block.group;
    return (
      <div key={block.id} className="contents">
        {divide && <Rule />}
        <BlockTile block={block} />
      </div>
    );
  });
}
