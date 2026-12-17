// PROTOTYPE ONLY. Shell 5, "Launcher" (Odoo, iPad home screen).
// Home is a grid of blocks (launcher-home.tsx). Inside a block the shell is one thin bar: a grid
// button back to the launcher, the workspace, the block and its sections, then Inbox, search and
// the account. Nothing else.
// Tweaks: icon grid or live cards on the launcher; a grid popover or a strip of recent blocks
// for moving between blocks.
// Phone form: the launcher is a home screen of tiles; inside a block the bar has a back chevron
// and the block's name, and sections show as page tabs.
import { ChevronLeft, Home, Inbox, LayoutGrid, Plus, Search, Settings } from "lucide-react";
import { useState, type ReactElement, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { ME, type Block } from "../data";
import {
  go,
  openBlock,
  openOverlay,
  openSection,
  useBlocks,
  useCurrentBlock,
  useDevice,
  useInbox,
  usePlace,
  useWorkspace,
} from "../nav";
import { Content } from "../shared/content";
import { BlockIcon, OpensOutside, WorkspaceAvatar } from "../shared/identity";
import { UserMenu } from "../shared/menus";
import { WorkspaceMenu } from "../shared/workspace-menu";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { Separator } from "../ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import LauncherHome from "./launcher-home";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring";
const ITEM = cn(
  "flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-[13px] whitespace-nowrap hover:bg-sidebar-accent",
  FOCUS,
);
const ITEM_ACTIVE = "bg-sidebar-accent font-medium text-sidebar-accent-foreground";
const ICON_BUTTON = cn(
  "grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground aria-expanded:bg-sidebar-accent aria-expanded:text-foreground",
  FOCUS,
);

export default function LauncherShell() {
  const place = usePlace();
  const phone = useDevice() === "phone";
  const blocks = useBlocks();
  const current = useCurrentBlock();
  const settingsOpen = useProto((s) => s.settings !== null);
  const settingsPage = useTweak("settings") === "page" && settingsOpen;
  const recent = useRecentBlocks(blocks, current?.id);

  if (place.kind === "home" && !settingsPage) return <LauncherHome />;

  const here: Here = settingsPage
    ? { icon: <Settings className="size-4" />, name: "Settings" }
    : place.kind === "inbox"
      ? { icon: <Inbox className="size-4" />, name: "Inbox" }
      : current
        ? { icon: <BlockIcon block={current} variant="tile" size="sm" />, name: current.name }
        : { icon: <Home className="size-4" />, name: "Home" };

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      {phone ? (
        <PhoneBar here={here} />
      ) : (
        <BlockBar here={here} block={settingsPage ? undefined : current} recent={recent} />
      )}
      <Content sections={phone ? "page" : "shell"} />
    </div>
  );
}

type Here = { icon: ReactNode; name: string };

// ---------------------------------------------------------------- recent blocks

type Recent = {
  /** Workspace and block set this list belongs to. */
  key: string;
  /** Block ids. A slot keeps its position; a newly used block replaces the stalest slot. */
  slots: string[];
  used: Record<string, number>;
  tick: number;
  last: string | null;
};

function seedRecent(key: string, blocks: Block[]): Recent {
  const slots = blocks.slice(0, 5).map((block) => block.id);
  return {
    key,
    slots,
    used: Object.fromEntries(slots.map((id, index) => [id, -index])),
    tick: 0,
    last: null,
  };
}

/** The five most recently used blocks, seeded from the first blocks. Positions stay put. */
function useRecentBlocks(blocks: Block[], current: string | undefined): Block[] {
  const ws = useProto((s) => s.ws);
  const key = `${ws}|${blocks.map((block) => block.id).join()}`;
  const [stored, setStored] = useState(() => seedRecent(key, blocks));
  let recent = stored.key === key ? stored : seedRecent(key, blocks);
  const now = current ?? null;
  if (recent.last !== now) {
    const tick = recent.tick + 1;
    let slots = recent.slots;
    if (now && slots.length > 0 && !slots.includes(now)) {
      const { used } = recent;
      const stalest = slots.reduce((a, b) => ((used[a] ?? 0) <= (used[b] ?? 0) ? a : b));
      slots = slots.map((id) => (id === stalest ? now : id));
    }
    recent = {
      ...recent,
      slots,
      tick,
      last: now,
      used: now ? { ...recent.used, [now]: tick } : recent.used,
    };
  }
  // Derived from the previous render and guarded, so this settles in one extra pass.
  if (recent !== stored) setStored(recent);
  return recent.slots.flatMap((id) => blocks.find((block) => block.id === id) ?? []);
}

// ---------------------------------------------------------------- the bar inside a block

function Hint({ label, children }: { label: ReactNode; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

function Divider() {
  return <span aria-hidden className="mx-1.5 h-4 w-px shrink-0 bg-border" />;
}

function BlockBar({
  here,
  block,
  recent,
}: {
  here: Here;
  block: Block | undefined;
  recent: Block[];
}) {
  const place = usePlace();
  const { workspace } = useWorkspace();
  const strip = useTweak("launch-switch") === "strip";
  return (
    <header className="@container/bar flex h-11 shrink-0 items-center gap-0.5 border-b bg-sidebar px-2">
      {strip ? (
        <Hint label="All blocks">
          <button
            type="button"
            aria-label="All blocks"
            onClick={() => go("home")}
            className={ICON_BUTTON}
          >
            <LayoutGrid className="size-4" />
          </button>
        </Hint>
      ) : (
        <BlockGrid current={block} />
      )}
      <WorkspaceMenu
        trigger={
          <button
            type="button"
            aria-label={`${workspace.name}, switch workspace`}
            title={workspace.name}
            className={cn(
              "grid size-8 shrink-0 place-items-center rounded-md hover:bg-sidebar-accent aria-expanded:bg-sidebar-accent",
              FOCUS,
            )}
          >
            <WorkspaceAvatar workspace={workspace} size="sm" />
          </button>
        }
      />
      <Divider />
      {block ? (
        <button
          type="button"
          onClick={() => openBlock(block)}
          className={cn(ITEM, "gap-2 pl-1 text-sm font-semibold")}
        >
          {here.icon}
          {here.name}
        </button>
      ) : (
        <span className="flex h-8 shrink-0 items-center gap-2 px-1 text-sm font-semibold">
          {here.icon}
          {here.name}
        </span>
      )}
      <nav
        aria-label={block ? `${block.name} sections` : undefined}
        className="flex h-full min-w-0 flex-1 items-center gap-0.5 overflow-x-auto px-1 no-scrollbar"
      >
        {block?.sections.map((section) => {
          const active = place.kind === "block" && place.section === section.id;
          return (
            <button
              key={section.id}
              type="button"
              onClick={() => openSection(block, section.id)}
              aria-current={active ? "page" : undefined}
              className={cn(
                ITEM,
                active ? ITEM_ACTIVE : "text-muted-foreground hover:text-foreground",
              )}
            >
              {section.name}
              {section.count !== undefined && (
                <span className="text-xs font-normal text-muted-foreground tabular-nums">
                  {section.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>
      {strip && recent.length > 1 && (
        <div className="hidden shrink-0 items-center gap-0.5 @[52rem]/bar:flex">
          {recent.map((entry) => (
            <Hint
              key={entry.id}
              label={
                entry.kind === "external" ? `${entry.name}, opens outside Snowblocks` : entry.name
              }
            >
              <button
                type="button"
                aria-label={entry.name}
                aria-current={entry.id === block?.id ? "page" : undefined}
                onClick={() => openBlock(entry)}
                className={cn(
                  "grid size-8 shrink-0 place-items-center rounded-md hover:bg-sidebar-accent",
                  FOCUS,
                  entry.id === block?.id && "bg-sidebar-accent ring-1 ring-border",
                )}
              >
                <BlockIcon block={entry} variant="tile" size="sm" />
              </button>
            </Hint>
          ))}
          <Divider />
        </div>
      )}
      <InboxButton />
      <Hint label="Search and commands">
        <button
          type="button"
          aria-label="Search"
          onClick={() => openOverlay("palette")}
          className={ICON_BUTTON}
        >
          <Search className="size-4" />
        </button>
      </Hint>
      <AccountButton />
    </header>
  );
}

function InboxButton({ compact = false }: { compact?: boolean }) {
  const place = usePlace();
  const { unread, needsYou } = useInbox();
  return (
    <button
      type="button"
      aria-label="Inbox"
      title="Inbox"
      onClick={() => go("inbox")}
      aria-current={place.kind === "inbox" ? "page" : undefined}
      className={cn(ITEM, compact && "h-9", place.kind === "inbox" && ITEM_ACTIVE)}
    >
      <Inbox className={compact ? "size-5" : "size-4"} />
      {(unread > 0 || needsYou.length > 0) && (
        <span className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground tabular-nums">
          {needsYou.length > 0 && (
            <span
              className="size-1.5 rounded-full bg-warning"
              aria-label={`${String(needsYou.length)} need you`}
            />
          )}
          {unread > 0 ? unread : null}
        </span>
      )}
    </button>
  );
}

function AccountButton() {
  return (
    <UserMenu
      side="bottom"
      align="end"
      trigger={
        <button
          type="button"
          aria-label="Account"
          className={cn(
            "ml-1 grid size-7 shrink-0 place-items-center rounded-full bg-sidebar-accent text-[11px] font-medium hover:ring-2 hover:ring-border",
            FOCUS,
          )}
        >
          {ME.initials}
        </button>
      }
    />
  );
}

/** Tweak "Grid button": every block one click away without leaving the page. */
function BlockGrid({ current }: { current: Block | undefined }) {
  const blocks = useBlocks();
  const { workspace } = useWorkspace();
  const [open, setOpen] = useState(false);
  const then = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<button type="button" aria-label="Blocks" title="Blocks" className={ICON_BUTTON} />}
      >
        <LayoutGrid className="size-4" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[21.5rem] gap-2 p-2">
        <div className="flex items-center gap-2 px-1.5 pt-1 text-xs font-medium text-muted-foreground">
          <WorkspaceAvatar workspace={workspace} size="xs" />
          {workspace.name}
        </div>
        <div className="grid grid-cols-4 gap-0.5">
          {blocks.map((block) => (
            <button
              key={block.id}
              type="button"
              onClick={then(() => openBlock(block))}
              aria-current={block.id === current?.id ? "page" : undefined}
              className={cn(
                "flex min-w-0 flex-col items-center gap-1.5 rounded-lg px-1 pt-2.5 pb-2 text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                block.id === current?.id && "bg-accent font-medium",
              )}
            >
              <BlockIcon block={block} variant="tile" size="lg" />
              <span className="line-clamp-2 max-w-full text-center leading-tight">
                {block.name}
                {block.kind === "external" && (
                  <OpensOutside className="ml-0.5 inline size-3 align-[-1px]" />
                )}
              </span>
            </button>
          ))}
        </div>
        <Separator />
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={then(() => go("home"))}
            className="flex h-8 flex-1 items-center gap-2 rounded-md px-2 text-[13px] outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <LayoutGrid className="size-4" />
            All blocks
          </button>
          <button
            type="button"
            onClick={then(() => openOverlay("catalogue"))}
            className="flex h-8 flex-1 items-center gap-2 rounded-md px-2 text-[13px] outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="size-4" />
            Add a block
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ---------------------------------------------------------------- phone

function PhoneBar({ here }: { here: Here }) {
  const { workspace } = useWorkspace();
  return (
    <header className="flex h-12 shrink-0 items-center gap-0.5 border-b bg-sidebar px-1.5">
      <button
        type="button"
        aria-label="All blocks"
        onClick={() => go("home")}
        className={cn(ICON_BUTTON, "size-9")}
      >
        <ChevronLeft className="size-5" />
      </button>
      <div className="flex min-w-0 items-center gap-2 pl-0.5">
        {here.icon}
        <span className="flex min-w-0 flex-col leading-tight">
          <span className="truncate text-sm font-semibold">{here.name}</span>
          <span className="truncate text-[11px] text-muted-foreground">{workspace.name}</span>
        </span>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-0.5">
        <InboxButton compact />
        <button
          type="button"
          aria-label="Search"
          onClick={() => openOverlay("palette")}
          className={cn(ICON_BUTTON, "size-9")}
        >
          <Search className="size-5" />
        </button>
        <WorkspaceMenu
          align="end"
          trigger={
            <button
              type="button"
              aria-label={`${workspace.name}, switch workspace`}
              className={cn(
                "grid size-9 shrink-0 place-items-center rounded-md hover:bg-sidebar-accent",
                FOCUS,
              )}
            >
              <WorkspaceAvatar workspace={workspace} />
            </button>
          }
        />
      </div>
    </header>
  );
}
