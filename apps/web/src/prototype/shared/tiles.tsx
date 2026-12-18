// PROTOTYPE ONLY. A block drawn as a square tile, and the lists of a block's pages that go with
// it. Shared by the three shells that show blocks as tiles (grid, shelf, tiles) so a tile
// looks the same wherever it sits.
import { PageIcon } from "./page-icon";
import { Plus } from "lucide-react";
import type { ComponentProps, CSSProperties, MouseEvent, ReactNode } from "react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import { openBlock, openSection, useCurrentBlock, usePlace } from "../nav";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { BlockIcon, OpensOutside } from "./identity";

export type TileLook = "soft" | "card";
/** "xs" is a bare 32px button for a collapsed rail, "sm" suits three columns, "md" two. */
export type TileSize = "xs" | "sm" | "md" | "lg";

/** The tile tweaks every tile shell shares. */
export function useTileTweaks(): { labels: boolean; look: TileLook; cols: 2 | 3 } {
  const labels = useTweak("tile-labels") !== "off";
  const look = useTweak("tile-look") === "card" ? "card" : "soft";
  const cols = useTweak("grid-cols") === "3" ? 3 : 2;
  return { labels, look, cols };
}

/** True when this block is the one the person is in (and settings is not covering it). */
export function useBlockActive(block: Block): boolean {
  const place = usePlace();
  const settingsOpen = useProto((s) => s.settings !== null);
  return place.kind === "block" && place.block === block.id && !settingsOpen;
}

const ICON: Record<TileSize, string> = {
  xs: "size-6 rounded-md text-[11px] [&_svg]:size-3.5",
  sm: "size-8 rounded-[9px] text-xs [&_svg]:size-4",
  md: "size-9 rounded-[10px] text-sm [&_svg]:size-[18px]",
  lg: "size-11 rounded-xl text-base [&_svg]:size-5",
};

const FOLDER: Record<TileSize, string> = {
  xs: "size-6 gap-px rounded-md p-[3px]",
  sm: "size-8 gap-0.5 rounded-[9px] p-1",
  md: "size-9 gap-0.5 rounded-[10px] p-1",
  lg: "size-11 gap-1 rounded-xl p-1.5",
};

/** The frame every tile shares: a block, a folder of blocks, the "add" tile. */
function tileFrame({
  labels,
  look,
  size,
  active,
  open,
}: {
  labels: boolean;
  look: TileLook;
  size: TileSize;
  active: boolean;
  open: boolean;
}): string {
  return cn(
    "group/tile relative flex min-w-0 flex-col items-center text-center outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-sidebar-ring",
    size === "xs"
      ? "size-8 justify-center rounded-md"
      : labels
        ? size === "sm"
          ? "gap-1 rounded-xl px-0.5 pt-1.5 pb-1"
          : "gap-1 rounded-xl px-1 pt-2 pb-1.5"
        : "aspect-square justify-center rounded-xl",
    look === "card" && size !== "xs"
      ? cn(
          "border bg-background",
          active
            ? "border-foreground/50 ring-1 ring-foreground/50"
            : open
              ? "border-foreground/30"
              : "border-sidebar-border hover:border-foreground/30",
        )
      : active
        ? "bg-sidebar-accent text-sidebar-accent-foreground"
        : open
          ? "bg-sidebar-accent/60"
          : "hover:bg-sidebar-accent/70",
  );
}

function TileLabel({
  active,
  wrap,
  children,
}: {
  active: boolean;
  wrap: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "w-full text-[11px] leading-[14px] group-hover/tile:text-foreground",
        wrap ? "line-clamp-2 text-balance" : "truncate",
        active ? "font-medium text-foreground" : "text-sidebar-foreground/75",
      )}
    >
      {children}
    </span>
  );
}

/** An unread count on the corner of a tile's icon. */
export function TileCount({ count, dot = false }: { count: number; dot?: boolean }) {
  if (count <= 0) return null;
  if (dot) {
    return (
      <span
        aria-label={`${String(count)} unread`}
        className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-foreground ring-2 ring-sidebar"
      />
    );
  }
  return (
    <span
      aria-label={`${String(count)} unread`}
      className="absolute -top-1.5 -right-2 grid h-4 min-w-4 place-items-center rounded-full bg-foreground px-1 text-[10px] leading-none font-medium text-background tabular-nums ring-2 ring-sidebar"
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

type TileButtonProps = Omit<ComponentProps<"button">, "onClick" | "children" | "className">;

/**
 * One block as a tile: a tinted square icon with the name under it.
 * - `labels={false}` drops the name and shows it in a tooltip instead.
 * - `look="card"` draws the whole tile as an outlined card; "soft" leaves only the tinted icon.
 * - `wrap` lets a long name take a second line instead of being cut.
 * - `open` marks a tile whose pages or menu are showing without it being the current block.
 * - `children` are drawn below the name (for a number, a status).
 * Other button props are passed on, so a tile can be the trigger of a menu or a popover.
 */
export function BlockTile({
  block,
  labels = true,
  look = "soft",
  size = "md",
  wrap = false,
  open = false,
  tooltip = true,
  onClick,
  className,
  children,
  ...rest
}: {
  block: Block;
  labels?: boolean;
  look?: TileLook;
  size?: TileSize;
  wrap?: boolean;
  open?: boolean;
  /** Pass false when the tile already opens something on hover, such as a menu. */
  tooltip?: boolean;
  /** Defaults to opening the block where the person last was in it. */
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  className?: string;
  children?: ReactNode;
} & TileButtonProps) {
  const active = useBlockActive(block);
  const justOpened = useProto((s) => s.handoff?.block === block.id);
  const external = block.kind === "external";
  const named = labels && size !== "xs";
  const title = external ? `${block.name}, opens outside Snowblocks` : block.name;
  const tile = (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      aria-label={title}
      {...rest}
      onClick={onClick ?? (() => openBlock(block))}
      className={cn(tileFrame({ labels: named, look, size, active, open }), className)}
    >
      <span className="relative">
        <BlockIcon block={block} variant="tile" className={ICON[size]} />
        <TileCount count={block.unread ?? 0} dot={size === "xs"} />
      </span>
      {named && (
        <TileLabel active={active} wrap={wrap}>
          {block.name}
        </TileLabel>
      )}
      {external && size !== "xs" && (
        <OpensOutside
          className={cn(
            "absolute top-1 right-1 size-3",
            justOpened ? "text-foreground" : "text-muted-foreground/70",
          )}
        />
      )}
      {children}
    </button>
  );
  if (named || !tooltip) return tile;
  return (
    <Tooltip>
      <TooltipTrigger render={tile} />
      <TooltipContent side="right">{title}</TooltipContent>
    </Tooltip>
  );
}

/**
 * A group of blocks as one tile, phone-home-screen style: up to four of its blocks in miniature.
 * The shell decides what opening it shows.
 */
export function FolderTile({
  name,
  blocks,
  labels = true,
  look = "soft",
  size = "md",
  open = false,
  onClick,
  className,
  ...rest
}: {
  name: string;
  blocks: Block[];
  labels?: boolean;
  look?: TileLook;
  size?: TileSize;
  open?: boolean;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  className?: string;
} & TileButtonProps) {
  const unread = blocks.reduce((sum, block) => sum + (block.unread ?? 0), 0);
  const named = labels && size !== "xs";
  const tile = (
    <button
      type="button"
      aria-expanded={open}
      aria-label={`${name}, ${String(blocks.length)} blocks`}
      {...rest}
      onClick={onClick}
      className={cn(tileFrame({ labels: named, look, size, active: false, open }), className)}
    >
      <span className="relative">
        <span
          className={cn(
            "grid grid-cols-2 grid-rows-2 bg-background ring-1 ring-sidebar-border",
            FOLDER[size],
          )}
        >
          {blocks.slice(0, 4).map((block) => (
            <BlockIcon
              key={block.id}
              block={block}
              variant="tile"
              className="size-full rounded-[3px] text-[7px] leading-none [&_svg]:size-2"
            />
          ))}
        </span>
        {!open && <TileCount count={unread} dot={size === "xs"} />}
      </span>
      {named && (
        <TileLabel active={open} wrap>
          {name}
        </TileLabel>
      )}
    </button>
  );
  if (named) return tile;
  return (
    <Tooltip>
      <TooltipTrigger render={tile} />
      <TooltipContent side="right">{name}</TooltipContent>
    </Tooltip>
  );
}

/** The dashed "add a block" tile that takes the next free place in a grid. */
export function AddTile({
  label = "Add",
  labels = true,
  size = "md",
  onClick,
  className,
}: {
  label?: string;
  labels?: boolean;
  size?: TileSize;
  onClick: () => void;
  className?: string;
}) {
  const named = labels && size !== "xs";
  return (
    <button
      type="button"
      aria-label="Add a block"
      title="Add a block"
      onClick={onClick}
      className={cn(
        tileFrame({ labels: named, look: "soft", size, active: false, open: false }),
        "text-muted-foreground hover:text-foreground",
        className,
      )}
    >
      <span
        className={cn("grid place-items-center border border-dashed border-current/50", ICON[size])}
      >
        <Plus />
      </span>
      {named && (
        <TileLabel active={false} wrap={false}>
          {label}
        </TileLabel>
      )}
    </button>
  );
}

/** A grid of tiles. `cols` is the number of columns the sidebar gives it. */
export function TileGrid({
  cols,
  className,
  children,
}: {
  cols: 1 | 2 | 3 | 4 | 5;
  className?: string;
  children: ReactNode;
}) {
  const columns = {
    1: "grid-cols-1",
    2: "grid-cols-2",
    3: "grid-cols-3",
    4: "grid-cols-4",
    5: "grid-cols-5",
  }[cols];
  return <div className={cn("grid gap-1", columns, className)}>{children}</div>;
}

/**
 * A tray that opens under a row of a `TileGrid` and belongs to one tile in that row: the pages
 * of the open block, or the blocks of an open folder. `col` is the tile's column, from 0, so the
 * notch points at it.
 */
export function TileTray({
  col,
  cols,
  tone = "raised",
  className,
  children,
}: {
  col: number;
  cols: number;
  /** "raised" is a paper tray on the sidebar. "sunk" is a quiet well, for a tray inside a tray. */
  tone?: "raised" | "sunk";
  className?: string;
  children: ReactNode;
}) {
  const style: CSSProperties = { left: `${String(((col + 0.5) / cols) * 100)}%` };
  return (
    <div
      className={cn(
        "relative col-span-full mt-1 rounded-xl p-1",
        tone === "raised" ? "bg-background ring-1 ring-sidebar-border" : "bg-sidebar",
        className,
      )}
    >
      <span
        aria-hidden
        style={style}
        className={cn(
          "absolute -top-[5px] size-2.5 -translate-x-1/2 rotate-45 rounded-tl-[3px]",
          tone === "raised"
            ? "border-t border-l border-sidebar-border bg-background"
            : "bg-sidebar",
        )}
      />
      {children}
    </div>
  );
}

/** The pages of one block as a plain list (Companies, People, Deals). */
export function BlockPages({
  block,
  className,
  size = "md",
  onNavigate,
}: {
  block: Block;
  className?: string;
  /** "sm" is a 28px row for trays and menus, "md" the 32px navigation row. */
  size?: "sm" | "md";
  /** Called after a page is opened, e.g. to close a menu or a drawer. */
  onNavigate?: () => void;
}) {
  const place = usePlace();
  const active = useBlockActive(block);
  return (
    <ul className={cn("flex flex-col", className)}>
      {block.sections.map((section) => {
        const current =
          active &&
          place.kind === "block" &&
          (place.section ?? block.sections[0]?.id) === section.id;
        return (
          <li key={section.id}>
            <button
              type="button"
              aria-current={current ? "page" : undefined}
              onClick={() => {
                openSection(block, section.id);
                onNavigate?.();
              }}
              className={cn(
                "flex w-full items-center gap-2 rounded-md px-2 text-left text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                size === "sm" ? "h-7" : "h-8",
                current
                  ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                  : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
              )}
            >
              <PageIcon id={section.id} />
              <span className="truncate">{section.name}</span>
              {section.count !== undefined && (
                <span
                  className={cn(
                    "ml-auto text-xs font-normal tabular-nums",
                    !current && "text-muted-foreground",
                  )}
                >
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

/** "Second column": the open block's pages in their own column between sidebar and content. */
export function PagesColumn({ className }: { className?: string }) {
  const block = useCurrentBlock();
  const settingsOpen = useProto((s) => s.settings !== null);
  if (!block || block.sections.length === 0 || settingsOpen) return null;
  return (
    <nav
      aria-label={`${block.name} pages`}
      className={cn(
        "flex w-48 shrink-0 flex-col gap-2 overflow-y-auto border-r bg-background p-2",
        className,
      )}
    >
      <div className="flex h-8 items-center gap-2 px-2">
        <BlockIcon block={block} variant="tile" size="sm" />
        <span className="truncate text-sm font-semibold">{block.name}</span>
      </div>
      <BlockPages block={block} />
    </nav>
  );
}
