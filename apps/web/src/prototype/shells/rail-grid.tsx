// PROTOTYPE ONLY. Multi-column (2–4 col) variant of Shell 2, "Rail and panel".
// Full-width regular rows for workspace, shell places and account, with a compact scrollable
// grid of block tiles in the middle (optionally grouped under section headings).
import { Home, Inbox, ListChecks, Plus, Search, Settings } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import {
  go,
  groupBlocks,
  openBlock,
  openOverlay,
  openSettings,
  useBlocks,
  useInbox,
  usePlace,
  useWorkspace,
} from "../nav";
import { START_NAME, useStart } from "../pages/start-model";
import { BlockIcon, OpensOutside } from "../shared/identity";
import { StartCard } from "../shared/start";
import { useTweak } from "../tweaks";
import { UserMenu } from "../shared/menus";
import { WorkspaceButton } from "../shared/workspace-menu";
import { useProto } from "../state";
import { Kbd } from "../ui/kbd";
import { Separator } from "../ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { CornerMark, RailScroller, useRailContext, type Target } from "./rail";

export type GridRailCols = 2 | 3 | 4;

const GRID_COLS: Record<GridRailCols, string> = {
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
};

const ICON_SIZE: Record<GridRailCols, string> = {
  2: "size-9 rounded-[10px] text-sm [&_svg]:size-[18px]",
  3: "size-8 rounded-lg text-xs [&_svg]:size-4",
  4: "size-7 rounded-lg text-[11px] [&_svg]:size-3.5",
};

const COMPACT_TILE: Record<GridRailCols, string> = {
  2: "h-12",
  3: "h-11",
  4: "h-10",
};

const ROW =
  "flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-[13px] text-sidebar-foreground ring-sidebar-ring outline-none transition-colors duration-150 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 [&>svg]:size-4 [&>svg]:shrink-0";

export function GridRail({ cols, grouped }: { cols: GridRailCols; grouped: boolean }) {
  const { peek, peeked } = useRailContext();
  const place = usePlace();
  const blocks = useBlocks();
  const settingsOpen = useProto((s) => s.settings !== null);
  const { unread, needsYou } = useInbox();
  const { instance } = useWorkspace();
  const start = useStart();
  const onboarding = useTweak("onboarding");

  const clearPeek = peek ? () => peek(null) : undefined;
  const peekTarget = (target: Target) => (peek ? () => peek(target) : undefined);

  return (
    <>
      <div className="w-full shrink-0 px-2" onPointerEnter={clearPeek}>
        <WorkspaceButton className="w-full" />
      </div>

      <div className="flex w-full shrink-0 flex-col gap-0.5 px-2">
        <RailRow
          icon={<Search />}
          label="Search"
          quiet
          onClick={() => openOverlay("palette")}
          onHover={clearPeek}
          end={<Kbd className="ml-auto">⌘K</Kbd>}
        />
        {start.showing && (onboarding === "page" || onboarding === "steps") && (
          <RailRow
            icon={<ListChecks />}
            label={START_NAME}
            active={place.kind === "start" && !settingsOpen}
            onClick={() => go("start")}
            onHover={clearPeek}
            end={
              <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                {start.resolved}/{start.total}
              </span>
            }
          />
        )}
        <RailRow
          icon={<Home />}
          label="Home"
          active={place.kind === "home" && !settingsOpen}
          peeked={peeked === "home"}
          onClick={() => go("home")}
          onHover={peekTarget("home")}
        />
        <RailRow
          icon={<Inbox />}
          label="Inbox"
          active={place.kind === "inbox" && !settingsOpen}
          peeked={peeked === "inbox"}
          onClick={() => go("inbox")}
          onHover={peekTarget("inbox")}
          end={
            unread > 0 || needsYou.length > 0 ? (
              <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                {needsYou.length > 0 && (
                  <span
                    className="size-1.5 rounded-full bg-warning"
                    aria-label={`${String(needsYou.length)} need you`}
                  />
                )}
                {unread > 0 ? unread : null}
              </span>
            ) : undefined
          }
        />
      </div>

      <div className="w-full shrink-0 px-2">
        <Separator className="bg-sidebar-border" />
      </div>

      <RailScroller className="flex-1 items-stretch gap-0 px-2">
        {blocks.length === 0 ? (
          <EmptyBlockGrid cols={cols} />
        ) : grouped ? (
          <div className="flex flex-col gap-1.5 pb-1">
            {groupBlocks(blocks).map(({ group, blocks: members }, index) => (
              <section key={group} className="flex flex-col">
                <div
                  className={cn(
                    "flex items-center gap-1 px-1 pb-1 text-[11px] font-medium text-sidebar-foreground/60",
                    index === 0 ? "pt-0.5" : "pt-2",
                  )}
                >
                  <span className="truncate">{group}</span>
                  {index === 0 && (
                    <Tooltip>
                      <TooltipTrigger
                        render={
                          <button
                            type="button"
                            aria-label="Add a block"
                            onClick={() => openOverlay("catalogue")}
                            onPointerEnter={clearPeek}
                            className="ml-auto grid size-5 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                          >
                            <Plus className="size-3.5" />
                          </button>
                        }
                      />
                      <TooltipContent side="right">Add a block</TooltipContent>
                    </Tooltip>
                  )}
                </div>
                <div className={cn("grid gap-1", GRID_COLS[cols])}>
                  {members.map((block) => (
                    <BlockGridTile key={block.id} block={block} cols={cols} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className={cn("grid gap-1 pb-1", GRID_COLS[cols])}>
            {blocks.map((block) => (
              <BlockGridTile key={block.id} block={block} cols={cols} />
            ))}
            <AddGridTile cols={cols} />
          </div>
        )}
      </RailScroller>

      <div className="w-full shrink-0 px-2">
        <Separator className="bg-sidebar-border" />
      </div>

      <div className="flex w-full shrink-0 flex-col gap-0.5 px-2" onPointerEnter={clearPeek}>
        <StartCard collapsible={false} />
        <RailRow
          icon={<Settings />}
          label="Settings"
          active={settingsOpen}
          onClick={() => openSettings()}
        />
        <UserMenu
          side="right"
          align="end"
          trigger={
            <button
              type="button"
              className="flex h-10 w-full min-w-0 items-center gap-2 rounded-md px-1.5 text-left ring-sidebar-ring outline-none transition-colors duration-150 hover:bg-sidebar-accent focus-visible:ring-2 aria-expanded:bg-sidebar-accent"
            >
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-sidebar-accent text-[11px] font-medium text-foreground">
                {instance.account.initials}
              </span>
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="truncate text-[13px] font-medium text-sidebar-foreground">
                  {instance.account.name}
                </span>
                <span className="truncate text-[11px] text-muted-foreground">
                  {instance.account.email}
                </span>
              </span>
            </button>
          }
        />
      </div>
    </>
  );
}

function RailRow({
  icon,
  label,
  end,
  active = false,
  peeked = false,
  quiet = false,
  onClick,
  onHover,
}: {
  icon: ReactNode;
  label: string;
  end?: ReactNode | undefined;
  active?: boolean;
  peeked?: boolean;
  quiet?: boolean;
  onClick: () => void;
  onHover?: (() => void) | undefined;
}) {
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      onPointerEnter={onHover}
      onFocus={onHover}
      className={cn(
        ROW,
        quiet && "text-muted-foreground",
        active
          ? "bg-background font-medium text-foreground ring-1 ring-border hover:bg-background"
          : peeked && "bg-sidebar-accent text-sidebar-accent-foreground",
      )}
    >
      {icon}
      <span className="truncate">{label}</span>
      {end}
    </button>
  );
}

function BlockGridTile({ block, cols }: { block: Block; cols: GridRailCols }) {
  const { labels, peek, peeked } = useRailContext();
  const place = usePlace();
  const settingsOpen = useProto((s) => s.settings !== null);
  const justOpened = useProto((s) => s.handoff?.block === block.id);
  const external = block.kind === "external";
  const target: Target = `b:${block.id}`;
  const active = place.kind === "block" && place.block === block.id && !settingsOpen;
  const isPeeked = peeked === target;
  const title = external ? `${block.name}, opens outside Snowblocks` : block.name;
  const rest = peek ? () => peek(target) : undefined;

  const tile = (
    <button
      type="button"
      aria-label={title}
      aria-current={active ? "page" : undefined}
      onClick={() => openBlock(block)}
      onPointerEnter={rest}
      onFocus={rest}
      className={cn(
        "group/tile relative flex min-w-0 flex-col items-center justify-center rounded-xl text-center outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        labels
          ? cols === 4
            ? "gap-1 px-0.5 py-1.5"
            : "gap-1 px-1 py-1.5"
          : cn("p-1", COMPACT_TILE[cols]),
        active
          ? "bg-background text-foreground ring-1 ring-border"
          : isPeeked
            ? "bg-sidebar-accent text-foreground"
            : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-foreground",
      )}
    >
      <span className="relative">
        <BlockIcon block={block} variant="tile" className={ICON_SIZE[cols]} />
        {external ? (
          <CornerMark
            className={cn(
              "-top-1 -right-1 size-3.5 min-w-0 px-0",
              active ? "bg-background ring-background" : "bg-sidebar",
            )}
          >
            <OpensOutside className={cn("size-2.5", justOpened && "text-foreground")} />
          </CornerMark>
        ) : block.unread ? (
          <CornerMark
            className={cn(
              "-top-1 -right-1.5 bg-foreground text-background",
              active && "ring-background",
            )}
          >
            {block.unread > 99 ? "99+" : block.unread}
          </CornerMark>
        ) : null}
      </span>
      {labels && (
        <span
          className={cn(
            "w-full truncate leading-tight",
            cols === 4 ? "text-[10px]" : "text-[11px]",
            active
              ? "font-medium text-foreground"
              : "text-sidebar-foreground/75 group-hover/tile:text-foreground",
          )}
        >
          {block.name}
        </span>
      )}
    </button>
  );

  if (peek) return tile;
  return (
    <Tooltip>
      <TooltipTrigger render={tile} />
      <TooltipContent side="right">{title}</TooltipContent>
    </Tooltip>
  );
}

function AddGridTile({ cols, prominent = false }: { cols: GridRailCols; prominent?: boolean }) {
  const { labels, peek } = useRailContext();
  const clearPeek = peek ? () => peek(null) : undefined;
  const tile = (
    <button
      type="button"
      aria-label="Add a block"
      onClick={() => openOverlay("catalogue")}
      onPointerEnter={clearPeek}
      className={cn(
        "group/tile flex min-w-0 flex-col items-center justify-center rounded-xl text-center text-muted-foreground outline-none transition-colors duration-150 hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        labels
          ? cols === 4
            ? "gap-1 px-0.5 py-1.5"
            : "gap-1 px-1 py-1.5"
          : cn("p-1", COMPACT_TILE[cols]),
      )}
    >
      <span
        className={cn(
          "grid place-items-center border border-dashed",
          ICON_SIZE[cols],
          prominent ? "border-foreground/40 text-foreground" : "border-current/45",
        )}
      >
        <Plus />
      </span>
      {labels && (
        <span
          className={cn(
            "w-full truncate leading-tight",
            cols === 4 ? "text-[10px]" : "text-[11px]",
          )}
        >
          Add
        </span>
      )}
    </button>
  );
  if (labels) return tile;
  return (
    <Tooltip>
      <TooltipTrigger render={tile} />
      <TooltipContent side="right">Add a block</TooltipContent>
    </Tooltip>
  );
}

function EmptyBlockGrid({ cols }: { cols: GridRailCols }) {
  const { labels } = useRailContext();
  return (
    <div className="flex flex-col gap-2.5 pt-0.5">
      <div className={cn("grid gap-1", GRID_COLS[cols])}>
        <AddGridTile cols={cols} prominent />
        {Array.from({ length: cols - 1 }, (_, slot) => (
          <div
            key={slot}
            aria-hidden
            className={cn(
              "rounded-xl border border-dashed border-sidebar-border",
              !labels && COMPACT_TILE[cols],
            )}
          />
        ))}
      </div>
      <p className="px-1 text-xs leading-relaxed text-muted-foreground">
        Add your first block to place it here.
      </p>
    </div>
  );
}
