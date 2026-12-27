// PROTOTYPE ONLY. The rail of blocks: where Discord keeps its servers.
// Home, Inbox and CRM are fixed at the top and your account at the foot; the blocks between them
// scroll. While first-run onboarding is within reach, "Get started" is a tile of its own above
// Home. Blocks are square tiles with a pill on the left edge that grows from unread (short)
// through hover to selected (full height), a count where something needs you, and folders.
// Drag to reorder is in rail-drag.tsx.
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowRight,
  ArrowUp,
  ArrowUpToLine,
  Bell,
  CircleMinus,
  Flag,
  Folder,
  FolderMinus,
  FolderOutput,
  FolderPlus,
  FoldVertical,
  Home,
  Inbox,
  Move as MoveIcon,
  Pencil,
  Plus,
  RotateCcw,
  Share2,
  Trash2,
  UnfoldVertical,
  UserRound,
} from "lucide-react";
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
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { useTweak } from "../tweaks";
import { Sign, useArtwork } from "../artwork";
import type { Block } from "../data";
import {
  everyoneHas,
  go,
  openBlock,
  openOverlay,
  openSettings,
  openTab,
  putOnRail,
  takeOffRail,
  useBlocks,
  useDevice,
  useInbox,
  useManages,
  usePlace,
  useRailBlocks,
} from "../nav";
import { START_NAME, useStart } from "../pages/start-model";
import {
  Choice,
  Choices,
  FormWindow,
  PICKED_COLOUR,
  Question,
  TextField,
} from "../shared/form-window";
import { PAINTS } from "../shared/glyphs";
import { Logo, logoAppOf, OpensOutside, paletteColor, paletteProps } from "../shared/identity";
import { useProto, type RailEntry } from "../state";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "../ui/context-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { DndProvider, useDrag, useDragging, useRailDrag, useReceiving } from "./rail-drag";
import {
  applyDrop,
  closeAllFolders,
  editFolder,
  moveTo,
  resetRail,
  saveRail,
  standing,
  toggleFolder,
  ungroup,
  useRail,
  type Drop,
  type Move,
} from "./rail-model";

// ---------------------------------------------------------------- colour

/** The logo of the app it opens, a block's icon, or the first letter of its name. */
function Glyph({ block, small = false }: { block: Block; small?: boolean }) {
  const art = useArtwork(block);
  if (art) return art;
  const app = logoAppOf(block);
  if (app) return <Logo app={app} />;
  const Icon = block.icon;
  if (!Icon) {
    return (
      <span
        className={cn(
          "font-semibold",
          small
            ? "text-(length:--rail-mini-letter) leading-none"
            : "rail-letter text-(length:--rail-letter) leading-[1.45]",
        )}
      >
        {Array.from(block.name)[0]?.toUpperCase()}
      </span>
    );
  }
  return <Icon aria-hidden className={small ? "size-[1.25em]" : "size-(--rail-glyph)"} />;
}

/** The arrangement of the rail and the ways to change it, for the right-click menus. */
const RailContext = createContext<{
  entries: RailEntry[];
  save: (next: RailEntry[]) => void;
  /** Ask whether to go back to the rail of a new member. Missing on a rail that is like it. */
  reset: (() => void) | undefined;
}>({ entries: [], save: () => undefined, reset: undefined });

type FolderEntry = Extract<RailEntry, { kind: "folder" }>;
const isFolder = (entry: RailEntry): entry is FolderEntry => entry.kind === "folder";

/** Every move a drag can make, from the right-click menu. A step leaves it open for the next. */
function MoveMenu({ id, folder = false }: { id: string; folder?: boolean }) {
  const { entries, save } = useContext(RailContext);
  const folders = entries.filter(isFolder);
  const home = folder ? undefined : folders.find((entry) => entry.blocks.includes(id));
  const { at, of } = standing(entries, id);
  const move = (to: Move) => save(moveTo(entries, id, to));
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger>
        <MoveIcon />
        Move to
      </ContextMenuSubTrigger>
      <ContextMenuSubContent className="w-56">
        <ContextMenuGroup>
          <ContextMenuLabel className="font-normal wrap-anywhere text-text-2">
            {at} of {of} in {home ? home.name : "your rail"}
          </ContextMenuLabel>
          <ContextMenuItem
            closeOnClick={false}
            disabled={at === 1}
            onClick={() => move({ to: "up" })}
          >
            <ArrowUp />
            Move up
          </ContextMenuItem>
          <ContextMenuItem
            closeOnClick={false}
            disabled={at === of}
            onClick={() => move({ to: "down" })}
          >
            <ArrowDown />
            Move down
          </ContextMenuItem>
          <ContextMenuItem disabled={at === 1} onClick={() => move({ to: "first" })}>
            <ArrowUpToLine />
            Move to the top
          </ContextMenuItem>
          <ContextMenuItem disabled={at === of} onClick={() => move({ to: "last" })}>
            <ArrowDownToLine />
            Move to the bottom
          </ContextMenuItem>
        </ContextMenuGroup>
        {!folder && (
          <>
            <ContextMenuSeparator />
            <ContextMenuGroup>
              {home && (
                <ContextMenuItem onClick={() => move({ to: "folder", folder: null })}>
                  <FolderOutput />
                  No folder
                </ContextMenuItem>
              )}
              {folders
                .filter((entry) => entry.id !== home?.id)
                .map((entry) => (
                  <ContextMenuItem
                    key={entry.id}
                    onClick={() => move({ to: "folder", folder: entry.id })}
                  >
                    <Folder />
                    <span className="min-w-0 wrap-anywhere">{entry.name}</span>
                  </ContextMenuItem>
                ))}
              {!(home && of === 1) && (
                <ContextMenuItem onClick={() => move({ to: "folder", folder: "new" })}>
                  <FolderPlus />
                  Create a folder
                </ContextMenuItem>
              )}
            </ContextMenuGroup>
          </>
        )}
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
}

/** What someone can do with a folder, in its own menu and in those of its blocks. */
function FolderItems({ entry, settings }: { entry: FolderEntry; settings: () => void }) {
  const { entries, save } = useContext(RailContext);
  return (
    <>
      <ContextMenuGroup>
        <ContextMenuItem onClick={() => save(toggleFolder(entries, entry.id))}>
          {entry.open ? <FoldVertical /> : <UnfoldVertical />}
          {entry.open ? "Close folder" : "Open folder"}
        </ContextMenuItem>
        <MoveMenu id={entry.id} folder />
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ContextMenuItem onClick={settings}>
          <Pencil />
          Folder settings
        </ContextMenuItem>
        <ContextMenuItem onClick={() => save(closeAllFolders(entries))}>
          <FoldVertical />
          Close all folders
        </ContextMenuItem>
        <ContextMenuItem onClick={() => save(ungroup(entries, entry.id))}>
          <FolderMinus />
          Remove the folder
        </ContextMenuItem>
      </ContextMenuGroup>
    </>
  );
}

function ResetItem() {
  const { reset } = useContext(RailContext);
  return (
    <ContextMenuItem disabled={!reset} onClick={() => reset?.()}>
      <RotateCcw />
      Reset your rail…
    </ContextMenuItem>
  );
}

// ---------------------------------------------------------------- one row of the rail

// The measures are tokens of the look, in section 6b of theme.css.
const TILE =
  "press relative grid size-(--rail-tile) shrink-0 place-items-center rounded-(--rail-r) outline-none [--icon-stroke:var(--rail-stroke)] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-(--rail-focus) focus-visible:outline-ring";
/** Home, Inbox and the like are places, not blocks, so they are bare icons and not tiles. */
const PLACE = "size-(--rail-tile) text-icon hover:bg-wash-on hover:text-foreground";
const PLACE_ON = "size-(--rail-tile) bg-wash-press text-foreground";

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
    <div
      data-flip={id}
      onKeyDown={
        menu
          ? (event) => {
              // The Mac has no key for this menu.
              if (event.key !== "F10" || !event.shiftKey) return;
              event.preventDefault();
              const { left, bottom, width } = event.currentTarget.getBoundingClientRect();
              event.currentTarget.dispatchEvent(
                new window.MouseEvent("contextmenu", {
                  bubbles: true,
                  cancelable: true,
                  clientX: left + width / 2,
                  clientY: bottom,
                }),
              );
            }
          : undefined
      }
      className="rail-row group/row relative flex w-full flex-col items-center"
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-(--rail-mark-x) flex items-center"
      >
        {/* One mark, three lengths: a dot for something new, longer under the pointer, longest
            for where you are. */}
        <span
          className={cn(
            "rail-mark w-[3px] rounded-full transition-[height,opacity,background-color] duration-200",
            active
              ? "h-(--rail-bar) bg-foreground"
              : unread
                ? "h-1.5 bg-text-3 group-hover/row:h-(--rail-mark-hover) group-hover/row:bg-foreground"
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
      <ContextMenuContent className="w-56">
        {menu}
        <ContextMenuSeparator />
        <ResetItem />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The count on the lower right corner of a tile. */
function Count({ children }: { children: ReactNode }) {
  return (
    <span className="rail-count absolute -right-1 bottom-(--rail-count-y) grid h-4 min-w-4 place-items-center rounded-full bg-acc-fill px-1 text-[10px] leading-none font-semibold text-on-acc tabular-nums">
      {children}
    </span>
  );
}

// ---------------------------------------------------------------- blocks

function BlockTile({ block, nested = false }: { block: Block; nested?: boolean }) {
  const place = usePlace();
  const manages = useManages();
  const phone = useDevice() === "phone";
  const blocks = useBlocks();
  const { entries } = useContext(RailContext);
  const home = entries.filter(isFolder).find((entry) => entry.blocks.includes(block.id));
  const [editing, setEditing] = useState(false);
  const needsYou = useInbox().needsYou.filter((item) => item.block === block.id).length;
  const justOpened = useProto((s) => s.handoff?.block === block.id);
  const drag = useDrag(block.id, { into: !nested });
  const external = block.kind === "external";
  const { personal = false } = block;
  const active = place.kind === "block" && place.block === block.id;
  const takeOff = () => {
    takeOffRail(block.id);
    toast(`${block.name} is off your rail`, {
      description: "The plus in the rail brings it back.",
      action: { label: "Undo", onClick: () => putOnRail(block.id) },
      id: "off-rail",
    });
  };
  const hint = [
    block.name,
    external ? block.external?.host : null,
    personal ? "personal" : null,
    needsYou > 0 ? `${String(needsYou)} ${needsYou === 1 ? "needs" : "need"} you` : null,
  ]
    .filter(Boolean)
    .join(", ");

  const row = (
    <Row
      label={block.name}
      hint={hint}
      active={active}
      unread={(block.unread ?? 0) > 0 || needsYou > 0}
      id={block.id}
      menu={
        <>
          <ContextMenuGroup>
            <ContextMenuItem onClick={() => go(`b/${block.id}`)}>
              <ArrowRight />
              Open
            </ContextMenuItem>
            {!phone && (
              <ContextMenuItem onClick={() => go(`b/${block.id}`, { newTab: true })}>
                <Plus />
                Open in a new tab
              </ContextMenuItem>
            )}
          </ContextMenuGroup>
          <ContextMenuSeparator />
          <ContextMenuGroup>
            <MoveMenu id={block.id} />
            {home && (
              <ContextMenuSub>
                <ContextMenuSubTrigger>
                  <Folder />
                  <span className="min-w-0 truncate">Folder {home.name}</span>
                </ContextMenuSubTrigger>
                <ContextMenuSubContent className="w-56">
                  <FolderItems entry={home} settings={() => setEditing(true)} />
                </ContextMenuSubContent>
              </ContextMenuSub>
            )}
          </ContextMenuGroup>
          <ContextMenuSeparator />
          <ContextMenuGroup>
            {!external && (
              <ContextMenuItem onClick={() => openSettings("you/notifications")}>
                <Bell />
                Notifications
              </ContextMenuItem>
            )}
            {external && (manages || personal) && (
              <ContextMenuItem onClick={() => openOverlay(`edit-block:${block.id}`)}>
                <Pencil />
                Edit…
              </ContextMenuItem>
            )}
            {personal && manages && !everyoneHas(block, blocks) && (
              <ContextMenuItem onClick={() => openOverlay(`share-block:${block.id}`)}>
                <Share2 />
                Share with everyone…
              </ContextMenuItem>
            )}
            {!personal && (
              <ContextMenuItem onClick={takeOff}>
                <CircleMinus />
                Remove from my rail
              </ContextMenuItem>
            )}
            {(manages || personal) && (
              <ContextMenuItem onClick={() => openOverlay(`remove-block:${block.id}`)}>
                <Trash2 />
                <span className="min-w-0 truncate">
                  {personal ? "Remove…" : "Remove from workspace…"}
                </span>
              </ContextMenuItem>
            )}
          </ContextMenuGroup>
        </>
      }
    >
      <button
        type="button"
        aria-label={
          external
            ? `${block.name}, opens ${block.external?.host ?? ""} outside Snowblocks${personal ? ", personal" : ""}`
            : hint
        }
        aria-current={active ? "page" : undefined}
        data-block={block.id}
        data-needs={needsYou > 0 ? needsYou : undefined}
        data-on={active ? "" : undefined}
        onClick={(event: MouseEvent) =>
          openBlock(block, { newTab: event.metaKey || event.ctrlKey })
        }
        {...drag}
        {...paletteProps(block.hue)}
        className={cn(TILE, "tile-rail", logoAppOf(block) ? "plate" : "tile")}
      >
        <Glyph block={block} />
        {/* One small mark, never two: whoever put it there knows that it opens outside. */}
        {external && (
          <span className="absolute top-(--rail-badge-out) right-(--rail-badge-out) grid size-(--rail-badge) place-items-center rounded-full bg-frame">
            {personal ? (
              <UserRound
                aria-hidden
                className="size-(--rail-badge-glyph) text-text-2 [--icon-stroke:2]"
              />
            ) : (
              <OpensOutside
                className={cn(
                  "size-(--rail-badge-glyph) text-faint",
                  justOpened && "text-foreground",
                )}
              />
            )}
          </span>
        )}
        {needsYou > 0 && <Count>{needsYou}</Count>}
      </button>
    </Row>
  );
  return (
    <>
      {row}
      {editing && home && <FolderSettings entry={home} onClose={() => setEditing(false)} />}
    </>
  );
}

/** The name and the colour of a folder. Nobody else sees either. */
function FolderSettings({ entry, onClose }: { entry: FolderEntry; onClose: () => void }) {
  const { entries, save } = useContext(RailContext);
  const [name, setName] = useState(entry.name);
  const [hue, setHue] = useState(entry.hue);
  const [invalid, setInvalid] = useState(false);
  return (
    <FormWindow
      title="Folder settings"
      description="Only you see this folder."
      submit="Save"
      close={onClose}
      onSubmit={() => {
        if (!name.trim() || name.trim().length > 100) return setInvalid(true);
        save(editFolder(entries, entry.id, { name, hue }));
        onClose();
      }}
    >
      <TextField
        label="Folder name"
        value={name}
        onChange={(next) => {
          setName(next);
          setInvalid(false);
        }}
        error={invalid && "Use 1 to 100 characters."}
        autoFocus
      />
      <Choices legend="Folder colour">
        <Choice
          name="folder-colour"
          label="No colour"
          checked={hue === undefined}
          onPick={() => setHue(undefined)}
        >
          <span aria-hidden className={cn("border border-dashed border-hair-3", PICKED_COLOUR)} />
        </Choice>
        {PAINTS.map((paint) => (
          <Choice
            key={paint.label}
            name="folder-colour"
            label={paint.label}
            checked={hue === paint.hue}
            onPick={() => setHue(paint.hue)}
          >
            <span aria-hidden className={cn("tile", PICKED_COLOUR)} {...paletteProps(paint.hue)} />
          </Choice>
        ))}
      </Choices>
    </FormWindow>
  );
}

const countOf = (count: number) => `${String(count)} ${count === 1 ? "block" : "blocks"}`;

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
  const menu = <FolderItems entry={entry} settings={() => setEditing(true)} />;
  const settings = editing ? (
    <FolderSettings entry={entry} onClose={() => setEditing(false)} />
  ) : null;
  if (!entry.open) {
    return (
      <>
        <Row
          label={entry.name}
          hint={`${entry.name}, ${countOf(members.length)}`}
          active={holdsCurrent}
          unread={unread}
          id={entry.id}
          menu={menu}
        >
          <button
            type="button"
            aria-label={`${entry.name}, folder of ${countOf(members.length)}`}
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
                className={cn(
                  "rail-mini grid size-full place-items-center rounded-(--r-xs) [--plate-zoom:1.35]",
                  logoAppOf(block) ? "plate" : "tile",
                )}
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
      className="relative flex w-full flex-col items-center gap-(--rail-gap) py-(--rail-tray)"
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
 * Home, Inbox and CRM stay above the scrolling list. Get started sits above Home during setup.
 */
function TopTiles() {
  const filled = useTweak("navigation") === "filled";
  const plain = useTweak("crmRail") === "plain";
  const crm = useBlocks().find((block) => block.id === "crm");
  const place = usePlace();
  const manages = useManages();
  const start = useStart();
  const { unread, needsYou } = useInbox();
  const atCrm = place.kind === "block" && place.block === "crm";
  const atHome = place.kind === "home";
  const atInbox = place.kind === "inbox";
  const atStart = place.kind === "start";
  const startTile = manages && (atStart || start.showing);
  const open = (at: string) => (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey) openTab(at);
    else go(at);
  };

  return (
    <>
      {startTile && (
        <Row label={START_NAME} active={atStart}>
          <button
            type="button"
            aria-label={START_NAME}
            aria-current={atStart ? "page" : undefined}
            data-rail="start"
            onClick={open("start")}
            className={cn(TILE, atStart ? PLACE_ON : PLACE)}
          >
            <Flag className="size-[1.125rem]" />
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
          {filled ? <Sign name="home" /> : <Home className="size-[1.125rem]" />}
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
          {filled ? <Sign name="inbox" /> : <Inbox className="size-[1.125rem]" />}
          {needsYou.length > 0 && <Count>{needsYou.length}</Count>}
        </button>
      </Row>
      {crm && (
        <Row
          label={crm.name}
          active={atCrm}
          menu={
            <>
              <ContextMenuItem onClick={() => openBlock(crm)}>Open</ContextMenuItem>
              <ContextMenuItem onClick={() => openBlock(crm, { newTab: true })}>
                Open in a new tab
              </ContextMenuItem>
              <ContextMenuItem onClick={() => openSettings("you/notifications")}>
                Notifications
              </ContextMenuItem>
              <ContextMenuItem onClick={() => openSettings("blocks/crm")}>Settings</ContextMenuItem>
            </>
          }
        >
          <button
            type="button"
            aria-label={crm.name}
            aria-current={atCrm ? "page" : undefined}
            data-block="crm"
            data-on={atCrm ? "" : undefined}
            onClick={(event) => openBlock(crm, { newTab: event.metaKey || event.ctrlKey })}
            className={cn(TILE, plain ? (atCrm ? PLACE_ON : PLACE) : "tile-rail tile")}
          >
            {plain ? <Sign name="crm" /> : <Glyph block={crm} />}
          </button>
        </Row>
      )}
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
  const { on: blocks } = useRailBlocks();
  const { key, entries, fresh, arranged } = useRail();
  const manages = useManages();
  const plus = manages ? "Add a block" : "Add to your rail";
  const [resetting, setResetting] = useState(false);
  const at = useProto((s) => s.at);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scroller.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [at]);

  // A block that lands in the rail is brought into view, or adding it would look like nothing.
  const ids = blocks.map((block) => block.id).join(" ");
  const seen = useRef(ids);
  useEffect(() => {
    const before = new Set(seen.current.split(" "));
    const landed = ids.split(" ").findLast((id) => !before.has(id));
    seen.current = ids;
    if (landed)
      scroller.current
        ?.querySelector(`[data-block="${CSS.escape(landed)}"]`)
        ?.scrollIntoView({ block: "center" });
  }, [ids]);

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
    () => ({
      entries,
      save: (next: RailEntry[]) => saveRail(key, next),
      reset: arranged ? () => setResetting(true) : undefined,
    }),
    [entries, key, arranged],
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
        <nav
          aria-label="Workspace navigation"
          className={cn("flex w-(--rail-w) shrink-0 flex-col", className)}
        >
          {/* Home, Inbox and CRM stay put at the top, as your account does at the foot. Only the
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
                <Row label={plus} id="add">
                  <button
                    type="button"
                    aria-label={plus}
                    data-rail="add"
                    onClick={() => openOverlay("add")}
                    className={cn(
                      TILE,
                      // An empty slot: the outline of a tile that is not there yet.
                      "border border-dashed border-hair-3 text-icon hover:border-solid hover:bg-wash-on hover:text-foreground",
                    )}
                  >
                    <Plus className="size-[1.125rem]" />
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
          {resetting && (
            <Question
              title="Reset your rail?"
              text={
                blocks.some((block) => block.personal)
                  ? "Blocks you took off come back and your folders go, as on the rail of a new member. Your personal blocks stay, at the end."
                  : "Blocks you took off come back and your folders go, as on the rail of a new member."
              }
              action="Reset"
              destructive
              close={() => setResetting(false)}
              onConfirm={() => {
                resetRail(key, fresh);
                setResetting(false);
              }}
            />
          )}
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
