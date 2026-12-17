// PROTOTYPE ONLY. Navigation for the "Tabbed" shell: the sidebar under the tab strip, the Blocks
// menu that replaces it when there is no sidebar, and the row of blocks on the new-tab page.
import {
  ChevronDown,
  ChevronRight,
  Home,
  Inbox,
  LayoutGrid,
  Pin,
  Plus,
  Settings,
  SquarePlus,
} from "lucide-react";
import { useState, type MouseEvent, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import {
  go,
  groupBlocks,
  openBlock,
  openOverlay,
  openSettings,
  openTab,
  useBlocks,
  useInbox,
  usePinned,
  usePlace,
} from "../nav";
import { BlockIcon, OpensOutside } from "../shared/identity";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";

/** ⌘-click, Ctrl-click and middle-click mean "in a new tab", as they do in a browser. */
export const wantsNewTab = (event: MouseEvent) => event.metaKey || event.ctrlKey;

/** True when a tab can be any page, so "open in new tab" means something. */
export function usePageTabs(): boolean {
  return useTweak("tab-unit") !== "block";
}

// ---------------------------------------------------------------- rows

const ROW =
  "flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-[13px] ring-sidebar-ring outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 [&>svg]:size-4 [&>svg]:shrink-0";
const ROW_ACTIVE = "bg-sidebar-accent font-medium text-sidebar-accent-foreground";
const ACTION =
  "absolute top-1.5 grid size-5 place-items-center rounded-md text-sidebar-foreground ring-sidebar-ring outline-none hover:bg-background focus-visible:ring-2 [&>svg]:size-3.5";

/**
 * A navigation row. With `onNewTab` it opens in a new tab on ⌘-click or middle-click, and shows
 * a small button for the same on hover and keyboard focus.
 */
function NavRow({
  icon,
  label,
  end,
  active = false,
  strong = false,
  sub = false,
  onOpen,
  onNewTab,
  action,
}: {
  icon?: ReactNode;
  label: string;
  /** A count or mark at the end. It makes room for the new-tab button on hover. */
  end?: ReactNode;
  active?: boolean;
  /** Medium weight without the active background: an open block whose section is the active row. */
  strong?: boolean;
  /** A section nested under a block. */
  sub?: boolean;
  onOpen: () => void;
  onNewTab?: (() => void) | undefined;
  /** A second control that is always visible at the far end (the expand chevron). */
  action?: ReactNode;
}) {
  return (
    <div className="group/row relative">
      <button
        type="button"
        aria-current={active ? "page" : undefined}
        onClick={(event) => (onNewTab && wantsNewTab(event) ? onNewTab() : onOpen())}
        onAuxClick={(event) => {
          if (event.button === 1) onNewTab?.();
        }}
        className={cn(
          ROW,
          sub && "h-7",
          action && "pr-7",
          strong && "font-medium",
          active && (sub ? "bg-sidebar-accent text-sidebar-accent-foreground" : ROW_ACTIVE),
        )}
      >
        {icon}
        <span className="truncate">{label}</span>
        {end && (
          <span
            className={cn(
              "ml-auto flex shrink-0 items-center",
              onNewTab && "group-focus-within/row:invisible group-hover/row:invisible",
            )}
          >
            {end}
          </span>
        )}
      </button>
      {onNewTab && (
        <button
          type="button"
          aria-label={`Open ${label} in a new tab`}
          title="Open in a new tab"
          onClick={onNewTab}
          className={cn(
            ACTION,
            "opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100",
            sub && "top-1",
            action ? "right-7" : "right-1",
          )}
        >
          <SquarePlus />
        </button>
      )}
      {action}
    </div>
  );
}

function GroupLabel({ children, end }: { children: ReactNode; end?: ReactNode }) {
  return (
    <div className="flex h-8 items-center px-2 text-xs font-medium text-sidebar-foreground/70">
      <span className="truncate">{children}</span>
      {end && <span className="-mr-1 ml-auto flex items-center">{end}</span>}
    </div>
  );
}

const COUNT = "text-xs text-muted-foreground tabular-nums";

export function AddFirstBlock({ className }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={() => openOverlay("catalogue")}
      className={cn(
        "flex w-full flex-col gap-1 rounded-lg border border-dashed p-3 text-left text-[13px] outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        className,
      )}
    >
      <span className="flex items-center gap-2 font-medium">
        <Plus className="size-4" />
        Add your first block
      </span>
      <span className="text-xs text-muted-foreground">
        A block is an app in this workspace: one of ours, or a tool you already use.
      </span>
    </button>
  );
}

// ---------------------------------------------------------------- sidebar

export function TabbedSidebar() {
  const place = usePlace();
  const blocks = useBlocks();
  const pins = usePinned();
  const pageTabs = usePageTabs();
  const at = useProto((s) => s.at);
  const peek = useProto((s) => s.peek);
  const settingsOpen = useProto((s) => s.settings !== null);
  const { unread, needsYou } = useInbox();

  return (
    <nav
      aria-label="Workspace"
      className="flex w-[236px] shrink-0 flex-col text-sidebar-foreground"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2.5 pb-3">
        <div className="flex flex-col">
          <NavRow
            icon={<Home />}
            label="Home"
            active={place.kind === "home" && !settingsOpen}
            onOpen={() => go("home")}
            onNewTab={pageTabs ? () => openTab("home") : undefined}
          />
          <NavRow
            icon={<Inbox />}
            label="Inbox"
            active={place.kind === "inbox" && !settingsOpen}
            onOpen={() => go("inbox")}
            onNewTab={pageTabs ? () => openTab("inbox") : undefined}
            end={
              unread > 0 || needsYou.length > 0 ? (
                <span className="flex items-center gap-1.5 text-xs font-medium tabular-nums">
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
        {pins.length > 0 && (
          <div className="flex flex-col">
            <GroupLabel>Pinned</GroupLabel>
            {pins.map((pin) => {
              const block = blocks.find((entry) => entry.id === pin.block);
              return (
                <NavRow
                  key={pin.label}
                  icon={block ? <BlockIcon block={block} /> : <Pin />}
                  label={pin.label}
                  active={at === pin.at && pin.peek !== undefined && pin.peek === peek}
                  onOpen={() => go(pin.at, { peek: pin.peek ?? null })}
                  onNewTab={
                    pageTabs
                      ? () => go(pin.at, { peek: pin.peek ?? null, newTab: true })
                      : undefined
                  }
                />
              );
            })}
          </div>
        )}
        {blocks.length === 0 ? (
          <div className="flex flex-col">
            <GroupLabel>Blocks</GroupLabel>
            <AddFirstBlock />
          </div>
        ) : (
          groupBlocks(blocks).map(({ group, blocks: members }, index) => (
            <div key={group} className="flex flex-col">
              <GroupLabel
                end={
                  index === 0 ? (
                    <button
                      type="button"
                      aria-label="Add a block"
                      title="Add a block"
                      onClick={() => openOverlay("catalogue")}
                      className="grid size-5 place-items-center rounded-md text-sidebar-foreground ring-sidebar-ring outline-none hover:bg-sidebar-accent focus-visible:ring-2"
                    >
                      <Plus className="size-4" />
                    </button>
                  ) : undefined
                }
              >
                {group}
              </GroupLabel>
              {members.map((block) => (
                <BlockRows key={block.id} block={block} />
              ))}
            </div>
          ))
        )}
      </div>
      <div className="shrink-0 border-t border-sidebar-border px-2.5 py-2">
        <NavRow
          icon={<Settings />}
          label="Settings"
          active={settingsOpen}
          onOpen={() => openSettings()}
        />
      </div>
    </nav>
  );
}

function BlockRows({ block }: { block: Block }) {
  const place = usePlace();
  const pageTabs = usePageTabs();
  const settingsOpen = useProto((s) => s.settings !== null);
  const handsOff = useTweak("external") === "outside" && block.kind === "external";
  const [toggled, setToggled] = useState<boolean | null>(null);
  const active = place.kind === "block" && place.block === block.id && !settingsOpen;
  const hasSections = block.sections.length > 0;
  const expanded = hasSections && (toggled ?? active);
  return (
    <>
      <NavRow
        icon={<BlockIcon block={block} />}
        label={block.name}
        active={active && !expanded}
        strong={active && expanded}
        onOpen={() => openBlock(block)}
        onNewTab={pageTabs && !handsOff ? () => openBlock(block, { newTab: true }) : undefined}
        end={
          block.kind === "external" ? (
            <OpensOutside />
          ) : !hasSections && block.unread ? (
            <span className={COUNT}>{block.unread}</span>
          ) : undefined
        }
        action={
          hasSections ? (
            <button
              type="button"
              aria-label={expanded ? `Collapse ${block.name}` : `Expand ${block.name}`}
              onClick={() => setToggled(!expanded)}
              className={cn(ACTION, "right-1 hover:bg-sidebar-accent [&>svg]:size-4")}
            >
              <ChevronRight className={cn("transition-transform", expanded && "rotate-90")} />
            </button>
          ) : undefined
        }
      />
      {expanded && (
        <div className="mx-3.5 flex min-w-0 translate-x-px flex-col gap-1 border-l border-sidebar-border py-0.5 pr-0 pl-2.5">
          {block.sections.map((section) => (
            <NavRow
              key={section.id}
              sub
              label={section.name}
              active={active && place.kind === "block" && place.section === section.id}
              onOpen={() => go(`b/${block.id}/${section.id}`)}
              onNewTab={pageTabs ? () => openTab(`b/${block.id}/${section.id}`) : undefined}
              end={
                section.count !== undefined ? (
                  <span className={COUNT}>{section.count}</span>
                ) : undefined
              }
            />
          ))}
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- no sidebar

/** Tabs only: every place in the workspace behind one compact button at the start of the strip. */
export function BlocksMenu() {
  const blocks = useBlocks();
  const pageTabs = usePageTabs();
  const { unread } = useInbox();
  const open = (plain: () => void, inNewTab: () => void) => (event: MouseEvent) =>
    pageTabs && wantsNewTab(event) ? inNewTab() : plain();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            className="flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-sidebar-accent"
          />
        }
      >
        <LayoutGrid className="size-4" />
        Blocks
        <ChevronDown className="size-3.5 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-(--available-height) w-64">
        <DropdownMenuGroup>
          <DropdownMenuItem
            onClick={open(
              () => go("home"),
              () => openTab("home"),
            )}
          >
            <Home />
            Home
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={open(
              () => go("inbox"),
              () => openTab("inbox"),
            )}
          >
            <Inbox />
            Inbox
            {unread > 0 && <DropdownMenuShortcut>{unread}</DropdownMenuShortcut>}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        {groupBlocks(blocks).map(({ group, blocks: members }) => (
          <DropdownMenuGroup key={group}>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{group}</DropdownMenuLabel>
            {members.map((block) => (
              <DropdownMenuItem
                key={block.id}
                onClick={open(
                  () => openBlock(block),
                  () => openBlock(block, { newTab: true }),
                )}
              >
                <BlockIcon block={block} />
                {block.name}
                {block.kind === "external" && <OpensOutside className="ml-auto" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => openOverlay("catalogue")}>
            <Plus />
            {blocks.length === 0 ? "Add your first block" : "Add a block"}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => openSettings()}>
            <Settings />
            Settings
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Tabs only: Home doubles as the new-tab page, so it starts with every block of the workspace.
 * A plain click opens the block in this tab; ⌘-click opens it in a new one.
 */
export function NewTabBlocks() {
  const blocks = useBlocks();
  const pageTabs = usePageTabs();
  const tile =
    "group/tile flex w-[4.75rem] shrink-0 flex-col items-center gap-1.5 rounded-lg px-1 py-2 text-center outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring";
  if (blocks.length === 0) {
    return (
      <div className="shrink-0 border-b px-4 py-3">
        <AddFirstBlock className="max-w-sm hover:bg-accent" />
      </div>
    );
  }
  return (
    <nav
      aria-label="Blocks"
      className="flex shrink-0 flex-wrap items-start gap-x-1 gap-y-0.5 border-b px-3 py-2"
    >
      {blocks.map((block) => (
        <button
          key={block.id}
          type="button"
          title={block.about}
          onClick={(event) => openBlock(block, { newTab: pageTabs && wantsNewTab(event) })}
          onAuxClick={(event) => {
            if (event.button === 1 && pageTabs) openBlock(block, { newTab: true });
          }}
          className={tile}
        >
          <span className="relative">
            <BlockIcon block={block} variant="tile" size="lg" className="size-10 rounded-xl" />
            {block.kind === "external" && (
              <span className="absolute -top-1 -right-1 grid size-4 place-items-center rounded-full bg-background ring-1 ring-border">
                <OpensOutside className="size-3" />
              </span>
            )}
          </span>
          <span className="w-full truncate text-xs">{block.name}</span>
        </button>
      ))}
      <button type="button" onClick={() => openOverlay("catalogue")} className={tile}>
        <span className="grid size-10 place-items-center rounded-xl border border-dashed text-muted-foreground group-hover/tile:text-foreground">
          <Plus className="size-4" />
        </span>
        <span className="w-full truncate text-xs text-muted-foreground">Add a block</span>
      </button>
    </nav>
  );
}
