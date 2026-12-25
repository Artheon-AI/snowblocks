import { ContextMenu } from "@base-ui/react/context-menu";
import {
  ArrowRight,
  CircleMinus,
  Ellipsis,
  Folder as FolderIcon,
  Pencil,
  Plus,
  RotateCw,
  Share2,
  Trash2,
  TriangleAlert,
  UserRound,
} from "lucide-react";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
} from "react";

import { MenuItem, MenuRule, MenuSurface } from "@/components/menu";
import { BlockMark, OpensOutside } from "@/features/blocks/block-mark";
import { hostOf, progressNames } from "@/features/blocks/catalog";
import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import type { Navigation } from "@/features/tabs/use-navigation";
import { blockIn, blockPlace } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { Shown } from "@/sync/edits";
import { blocksIn, dropped, folderOf, foldersIn, idOf, perform, type Folder } from "@/sync/layout";
import {
  countOf,
  FolderItems,
  FolderSubmenu,
  MoveSubmenu,
  ResetItem,
  type Arrange,
} from "./arrange";
import { tileIn, useRailDrag } from "./rail-drag";

// Every measure is a variable, see RAIL in globals.css.
export const tile =
  "press grid size-(--rail-tile) shrink-0 place-items-center rounded-(--rail-r) text-icon hover:bg-(--wash-on) hover:text-foreground [&_svg]:size-[1.125rem]";
/** A page of its own among the tiles, when it is the one open now. */
export const currentTile =
  "relative aria-[current=page]:bg-(--wash-press) aria-[current=page]:text-foreground aria-[current=page]:before:absolute aria-[current=page]:before:left-(--rail-bar-x) aria-[current=page]:before:h-(--rail-bar) aria-[current=page]:before:w-[3px] aria-[current=page]:before:rounded-full aria-[current=page]:before:bg-foreground";
/** A tile with the whole width of the rail to press, and a pill for the place open now. */
const row =
  "press group relative grid w-full shrink-0 place-items-center outline-none select-none before:absolute before:left-[3px] before:w-[3px] before:rounded-full before:bg-foreground aria-[current=page]:before:h-(--rail-bar-block) aria-[current=true]:before:h-(--rail-bar)";
const mark =
  "rail-mark size-(--rail-tile) rounded-(--rail-r) group-focus-visible:outline-2 group-focus-visible:outline-offset-(--rail-focus)";
const glyphSize = "[&_svg]:size-(--rail-glyph)";
/** On the corner of a tile, a little outside it. */
const badge =
  "absolute right-[calc((var(--rail-w)-var(--rail-tile))/2-var(--rail-badge-out))] grid size-(--rail-badge) place-items-center rounded-full bg-frame [&_svg]:size-(--rail-badge-glyph)";

function ProgressBadge({ progress, id }: { progress: Shown["progress"]; id: string }) {
  if (!progress) return null;
  return (
    <span className={cn(badge, "bottom-[calc(-1*var(--rail-badge-out))] text-foreground")}>
      {progress === "saving" ? <Ellipsis /> : <TriangleAlert />}
      <span id={id} hidden>
        {progressNames[progress]}
      </span>
    </span>
  );
}

/** The part of the rail that is this person's own: their blocks, in their order and folders. */
export function RailBlocks({
  nav,
  pick,
  oneTab,
  list,
  arrange,
  add,
  addTitle,
  scroller,
}: {
  nav: Navigation;
  pick: Navigation["go"];
  /** Nothing in it opens a new tab. */
  oneTab: boolean;
  list: WorkspaceBlocks;
  arrange: Arrange;
  add: () => void;
  addTitle: string;
  scroller: RefObject<HTMLElement | null>;
}) {
  const { blocks, failed, checking, refresh, arranging } = list;
  const { isOpen, show } = arrange;
  const { entries: rail } = arrange.rail;
  const progressId = useId();
  const place = blockIn(nav.tab.place);
  const byId = new Map(blocks?.map((b) => [b.block_id, b]));
  const folders = foldersIn(rail);
  const { dragged, press } = useRailDrag({
    scroller,
    rail: list.rail,
    open: folders.filter((f) => isOpen(f.folder_id)).map((f) => f.folder_id),
    moves: (id, to) =>
      !!blocks && perform(arrange.rail, dropped(rail, id, to), blocks) !== arrange.rail,
    drop: arrange.drop,
  });

  /** The tile that has the keyboard, or had it before it went elsewhere in the rail. */
  const used = useRef<{ id: string; element: Element }>(undefined);
  /** Its tile, or that of the closed folder it is in now. */
  const tileFor = (id: string) =>
    tileIn(scroller.current, id) ??
    tileIn(scroller.current, folderOf(rail, id)?.folder_id ?? id) ??
    null;
  /** The blocks beside one that was just taken off, nearest first. They get its keyboard. */
  const beside = useRef<string[]>([]);
  const nextTo = () => beside.current.map(tileFor).find(Boolean) ?? null;
  useLayoutEffect(() => {
    if (used.current?.element.isConnected === false && document.activeElement === document.body)
      (tileFor(used.current.id) ?? nextTo())?.focus();
  });
  function takeOff(id: string) {
    const all = blocksIn(rail);
    const at = all.indexOf(id);
    beside.current = [...all.slice(at + 1), ...all.slice(0, at).toReversed()];
    arrange.takeOff(id);
  }

  // One menu for all tiles, so that it stays while what it is about changes place.
  const [menu, setMenu] = useState<{ id: string | undefined; open: boolean }>({
    id: undefined,
    open: false,
  });
  const about = useRef<string>(undefined);
  /** A finger that opened the menu does not also press the tile when it lets go. */
  const held = useRef(false);
  const block = menu.id === undefined ? undefined : byId.get(menu.id);
  const folder = folders.find((f) => f.folder_id === menu.id);
  if (menu.open && menu.id !== undefined && !block && !folder) setMenu({ ...menu, open: false });
  const home = block && folderOf(rail, block.block_id);
  function note({ target }: SyntheticEvent) {
    held.current = false;
    about.current = (target as Element).closest<HTMLElement>("[data-drag]")?.dataset.drag;
  }

  /** The badge of a tile whose own place is not known to be saved. */
  function unsaved(id: string): Shown["progress"] {
    const own = arranging.filter(
      ({ act }) =>
        ("place" in act && act.place === id) ||
        ("group" in act && [act.group, act.folder].includes(id)) ||
        ("dress" in act && act.dress === id) ||
        ("back" in act && act.back === id),
    );
    if (own.some((a) => a.state === "unknown")) return "unconfirmed";
    return own.some((a) => a.slow && a.state === "sending") ? "saving" : undefined;
  }
  const dragging = (id: string) => ({
    "data-drag": id,
    "data-flip": id,
    "data-lifted": dragged?.id === id ? "" : undefined,
    "data-drop-into": dragged?.into === id ? "" : undefined,
    draggable: false,
    onFocus: ({ currentTarget }: { currentTarget: Element }) => {
      used.current = { id, element: currentTarget };
    },
    onPointerDown: (event: PointerEvent<HTMLElement>) => press(id, event),
  });

  function blockTile(id: string) {
    const block = byId.get(id);
    // Both come from one snapshot, so this never happens.
    if (!block) return null;
    const progress = block.progress ?? unsaved(id);
    return (
      <button
        key={id}
        type="button"
        {...dragging(id)}
        title={[
          block.name,
          hostOf(block),
          block.personal && "personal",
          progress && progressNames[progress],
        ]
          .filter(Boolean)
          .join(", ")}
        aria-label={`${block.name}, opens ${hostOf(block)} outside Snowblocks${block.personal ? ", personal" : ""}`}
        aria-describedby={progress && progressId + id}
        aria-current={place === id ? "page" : undefined}
        onClick={(event) => pick(blockPlace(id), event.metaKey || event.ctrlKey)}
        className={row}
      >
        <BlockMark
          block={{ ...block, ...(progress && { progress }) }}
          className={cn(
            "tile-rail text-(length:--rail-letter) leading-[1.45] [--plate-zoom:1]",
            mark,
            glyphSize,
          )}
        />
        <span className={cn(badge, "top-[calc(-1*var(--rail-badge-out))] text-icon")}>
          {/* One mark, never two. Whoever added it knows that it opens outside. */}
          {block.personal ? <UserRound className="[--icon-stroke:2]" /> : <OpensOutside />}
        </span>
        <ProgressBadge progress={progress} id={progressId + id} />
      </button>
    );
  }
  function folderTiles(folder: Folder) {
    const { folder_id: id, name, blocks: inside } = folder;
    const open = isOpen(id);
    const holds = !open && !!place && inside.includes(place);
    const within = open ? [] : inside.map((one) => byId.get(one)?.progress ?? unsaved(one));
    const progress = unsaved(id) ?? within.find((p) => p === "unconfirmed") ?? within.find(Boolean);
    const paint = folder.paint ?? undefined;
    return (
      <div
        key={id}
        data-folder={open ? id : undefined}
        data-flip={open ? `tray:${id}` : undefined}
        role={open ? "group" : undefined}
        aria-label={open ? name : undefined}
        className={cn(
          "relative flex w-full shrink-0 flex-col items-center gap-(--rail-gap)",
          open && "py-1",
        )}
      >
        {open && (
          <span
            aria-hidden
            data-c={paint}
            data-receiving={dragged?.tray === id ? "" : undefined}
            className="rail-tray absolute inset-y-0 left-1/2 w-[calc(var(--rail-tile)+8px)] -translate-x-1/2 rounded-[calc(var(--rail-r)+4px)]"
          />
        )}
        <button
          type="button"
          {...dragging(id)}
          title={open ? `${name}, close folder` : `${name}, ${countOf(folder)}`}
          aria-label={open ? `${name}, close folder` : `${name}, folder of ${countOf(folder)}`}
          aria-expanded={open}
          aria-describedby={progress && progressId + id}
          aria-current={holds ? "true" : undefined}
          onClick={() => show([id], !open)}
          className={row}
        >
          {open ? (
            <span
              data-c={paint}
              className={cn("rail-open grid place-items-center", mark, glyphSize)}
            >
              <FolderIcon aria-hidden />
            </span>
          ) : (
            <span
              data-c={paint}
              className={cn(
                "rail-folder grid grid-cols-2 grid-rows-2 gap-(--rail-mini-gap) p-(--rail-mini-p)",
                mark,
              )}
            >
              {inside.slice(0, 4).map((one) => {
                const { name, app, paint, glyph } = byId.get(one)!;
                return (
                  <BlockMark
                    key={one}
                    block={{ name, app: app ?? null, paint, glyph: glyph ?? null }}
                    className="size-full text-(length:--rail-mini-letter) [&_svg]:size-[1.25em]"
                  />
                );
              })}
            </span>
          )}
          <ProgressBadge progress={progress} id={progressId + id} />
        </button>
        {open && inside.map(blockTile)}
      </div>
    );
  }

  // The menu is gone by the time a window that it opened closes.
  const here: Arrange = {
    ...arrange,
    settings: (folder) => arrange.settings(folder, tileFor(folder)),
    reset: arrange.reset && (() => arrange.reset!(menu.id ? tileFor(menu.id) : null)),
  };
  /** Someone quick may already be using another control, which then keeps the keyboard. */
  function finalFocus() {
    const now = document.activeElement;
    if (now && now !== document.body && !now.closest('[role="menu"]')) return false;
    return (menu.id && tileFor(menu.id)) || nextTo() || true;
  }
  let items: ReactNode = null;
  if (block) {
    const id = block.block_id;
    const edit = arrange.change("edit", id);
    const share = arrange.change("share", id);
    const remove = arrange.change("remove", id);
    items = (
      <>
        <ContextMenu.Group aria-label={block.name}>
          <MenuItem onClick={() => pick(blockPlace(id))}>
            <ArrowRight />
            Open
          </MenuItem>
          {!oneTab && (
            <MenuItem onClick={() => pick(blockPlace(id), true)}>
              <Plus />
              Open in a new tab
            </MenuItem>
          )}
        </ContextMenu.Group>
        <MenuRule />
        <MoveSubmenu id={id} arrange={here} />
        {home && <FolderSubmenu folder={home} arrange={here} />}
        <MenuRule />
        <ContextMenu.Group aria-label="Change">
          {edit && (
            <MenuItem onClick={() => edit(tileFor(id))}>
              <Pencil />
              Edit…
            </MenuItem>
          )}
          {share && (
            <MenuItem onClick={() => share(tileFor(id))}>
              <Share2 />
              Share with everyone…
            </MenuItem>
          )}
          {/* A personal block is on no other rail, so it is removed and not taken off. */}
          {!block.personal && (
            <MenuItem onClick={() => takeOff(id)}>
              <CircleMinus />
              Remove from my rail
            </MenuItem>
          )}
          {remove && (
            <MenuItem onClick={() => remove(tileFor(id))}>
              <Trash2 />
              {block.personal ? "Remove…" : "Remove from workspace…"}
            </MenuItem>
          )}
        </ContextMenu.Group>
        <MenuRule />
      </>
    );
  } else if (folder)
    items = (
      <>
        <FolderItems folder={folder} arrange={here} />
        <MenuRule />
      </>
    );

  return (
    <>
      {!blocks && !failed && (
        <>
          <p role="status" className="sr-only">
            Loading blocks…
          </p>
          {[0, 1, 2].map((index) => (
            <span
              key={index}
              aria-hidden
              className="skeleton size-(--rail-tile) shrink-0 rounded-(--rail-r)"
            />
          ))}
        </>
      )}
      {!!blocks?.length && (
        <ContextMenu.Root
          open={menu.open}
          onOpenChange={(open) => {
            held.current = open;
            setMenu((now) => (open ? { id: about.current, open } : { ...now, open }));
          }}
        >
          <ContextMenu.Trigger
            className="flex w-full shrink-0 flex-col items-center gap-(--rail-gap)"
            onPointerDownCapture={note}
            onContextMenuCapture={(event: MouseEvent) => {
              if (!held.current) note(event);
            }}
            onClickCapture={(event: MouseEvent) => {
              if (!held.current) return;
              held.current = false;
              event.preventDefault();
              event.stopPropagation();
            }}
            onKeyDownCapture={(event) => {
              note(event);
              // Safari and the Mac have no key for it.
              if (event.key !== "F10" || !event.shiftKey) return;
              event.preventDefault();
              const { left, bottom, width } = (event.target as Element).getBoundingClientRect();
              event.target.dispatchEvent(
                new window.MouseEvent("contextmenu", {
                  bubbles: true,
                  cancelable: true,
                  clientX: left + width / 2,
                  clientY: bottom,
                }),
              );
            }}
          >
            {rail.map((entry) =>
              "block" in entry ? blockTile(idOf(entry)) : folderTiles(entry.folder),
            )}
          </ContextMenu.Trigger>
          <ContextMenu.Portal>
            <ContextMenu.Positioner collisionPadding={8}>
              <MenuSurface
                aria-label={block?.name ?? folder?.name ?? "Your rail"}
                finalFocus={finalFocus}
              >
                {items}
                <ResetItem arrange={here} />
              </MenuSurface>
            </ContextMenu.Positioner>
          </ContextMenu.Portal>
        </ContextMenu.Root>
      )}
      {failed && (
        <button
          type="button"
          title="Could not check blocks. Retry"
          aria-label="Could not check blocks. Retry"
          disabled={checking}
          className={cn(tile, "disabled:opacity-40")}
          onClick={refresh}
        >
          <RotateCw />
        </button>
      )}
      {blocks && (
        <button
          type="button"
          title={addTitle}
          aria-label={addTitle}
          onClick={add}
          className={cn(
            tile,
            blocks.length
              ? "border border-dashed border-hair-3 hover:border-solid"
              : "bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground",
          )}
        >
          <Plus />
        </button>
      )}
    </>
  );
}
