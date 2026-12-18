// PROTOTYPE ONLY. A block drawn as a square tile, and the lists of a block's pages that go with
// it. Shared by the four shells that show blocks as tiles (grid, shelf, tiles, header) so a tile
// looks the same wherever it sits.
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import { openBlock, openSection, useCurrentBlock, usePlace } from "../nav";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { BlockIcon, OpensOutside } from "./identity";

/** The tile tweaks every tile shell shares. */
export function useTileTweaks(): { labels: boolean; look: "soft" | "card"; cols: 2 | 3 } {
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

/**
 * One block as a tile: a tinted square icon with the name under it.
 * - `labels={false}` drops the name and shows it in a tooltip instead.
 * - `look="card"` draws the whole tile as an outlined card; "soft" leaves only the tinted icon.
 * - `children` replaces the default click target content below the icon (for a number, a status).
 */
export function BlockTile({
  block,
  labels = true,
  look = "soft",
  size = "md",
  onClick,
  className,
  children,
}: {
  block: Block;
  labels?: boolean;
  look?: "soft" | "card";
  /** "sm" for dense shelves and three columns, "md" for two columns. */
  size?: "sm" | "md";
  /** Defaults to opening the block where the person last was in it. */
  onClick?: () => void;
  className?: string;
  children?: ReactNode;
}) {
  const active = useBlockActive(block);
  const justOpened = useProto((s) => s.handoff?.block === block.id);
  const external = block.kind === "external";
  const tile = (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      aria-label={external ? `${block.name}, opens outside Snowblocks` : block.name}
      onClick={onClick ?? (() => openBlock(block))}
      className={cn(
        "group/tile relative flex min-w-0 flex-col items-center gap-1.5 rounded-xl text-center outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        labels ? "px-1 pt-2.5 pb-2" : "aspect-square justify-center p-1.5",
        look === "card"
          ? "border bg-background hover:border-foreground/25"
          : "hover:bg-sidebar-accent",
        active &&
          (look === "card"
            ? "border-foreground/40 ring-1 ring-foreground/40"
            : "bg-sidebar-accent text-sidebar-accent-foreground"),
        className,
      )}
    >
      <span className="relative">
        <BlockIcon block={block} variant="tile" size={size === "sm" ? "md" : "lg"} />
        {block.unread ? (
          <span className="absolute -top-1.5 -right-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-foreground px-1 text-[10px] leading-none font-medium text-background tabular-nums">
            {block.unread}
          </span>
        ) : null}
      </span>
      {labels && (
        <span
          className={cn(
            "flex max-w-full items-center gap-0.5 text-[11px] leading-tight",
            active ? "font-medium text-foreground" : "text-muted-foreground",
            "group-hover/tile:text-foreground",
          )}
        >
          <span className="truncate">{block.name}</span>
          {external && <OpensOutside className={cn("size-3", justOpened && "text-foreground")} />}
        </span>
      )}
      {!labels && external && <OpensOutside className="absolute top-1 right-1 size-3" />}
      {children}
    </button>
  );
  if (labels) return tile;
  return (
    <Tooltip>
      <TooltipTrigger render={tile} />
      <TooltipContent side="right">
        {external ? `${block.name}, opens outside Snowblocks` : block.name}
      </TooltipContent>
    </Tooltip>
  );
}

/** A grid of tiles. `cols` is the number of columns the sidebar gives it. */
export function TileGrid({
  cols,
  className,
  children,
}: {
  cols: 2 | 3 | 4 | 5;
  className?: string;
  children: ReactNode;
}) {
  const columns = {
    2: "grid-cols-2",
    3: "grid-cols-3",
    4: "grid-cols-4",
    5: "grid-cols-5",
  }[cols];
  return <div className={cn("grid gap-1", columns, className)}>{children}</div>;
}

/** The pages of one block as a plain list (Companies, People, Deals). */
export function BlockPages({
  block,
  className,
  onNavigate,
}: {
  block: Block;
  className?: string;
  /** Called after a page is opened, e.g. to close a menu or a drawer. */
  onNavigate?: () => void;
}) {
  const place = usePlace();
  const active = useBlockActive(block);
  return (
    <ul className={cn("flex flex-col gap-0.5", className)}>
      {block.sections.map((section) => {
        const current = active && place.kind === "block" && place.section === section.id;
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
                "flex h-8 w-full items-center gap-2 rounded-md px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                current
                  ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                  : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
              )}
            >
              <span className="truncate">{section.name}</span>
              {section.count !== undefined && (
                <span className="ml-auto text-xs tabular-nums">{section.count}</span>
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
      className={cn("flex w-48 shrink-0 flex-col gap-3 border-r bg-background p-2", className)}
    >
      <div className="flex h-8 items-center gap-2 px-2 pt-1">
        <BlockIcon block={block} variant="tile" size="sm" />
        <span className="truncate text-sm font-semibold">{block.name}</span>
      </div>
      <BlockPages block={block} />
    </nav>
  );
}
