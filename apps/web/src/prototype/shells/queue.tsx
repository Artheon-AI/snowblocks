// PROTOTYPE ONLY. Shell 6, "Queue first" (Superhuman, Linear Inbox, Things).
// The day is one queue of things that need the person: what waits for an answer, today's agenda,
// work left open and new updates. Blocks are where the queue takes you, and stay one move away
// in a slim strip under it.
// Tweaks: two or three panes, and how the queue is ordered.
// Phone form: the queue is the whole screen, a row opens full screen, a bottom bar holds the rest.
import {
  ArrowLeft,
  ArrowUpDown,
  LayoutGrid,
  ListTodo,
  Plus,
  Search,
  Settings,
  Undo2,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { findRecord, ME, type Block } from "../data";
import {
  closePeek,
  go,
  groupBlocks,
  markRead,
  openBlock,
  openOverlay,
  openSettings,
  tabsMode,
  useBlocks,
  useDevice,
  usePlace,
  useWorkspace,
} from "../nav";
import { Content, TabStrip } from "../shared/content";
import { BlockIcon, OpensOutside, WorkspaceAvatar } from "../shared/identity";
import { SearchButton, UserMenu } from "../shared/menus";
import { WorkspaceButton, WorkspaceMenu } from "../shared/workspace-menu";
import { isEmbedded, useProto } from "../state";
import { setTweak, TWEAKS, useTweak } from "../tweaks";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { ContextPane, openRow, QueueZero, RowView, SourceMark, StartOfDay } from "./queue-centre";
import {
  clearRow,
  isUnread,
  restoreRows,
  useQueue,
  waitsForYou,
  type Queue,
  type QueueGroup,
  type QueueRow,
} from "./queue-model";

const ORDERS = TWEAKS.find((tweak) => tweak.id === "queue-order")?.options ?? [];

/** True while a key press belongs to a field, a menu or a dialog. Works across the iframe. */
function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (typeof element?.closest !== "function") return false;
  return (
    element.isContentEditable ||
    element.closest(
      "input, textarea, select, [role='textbox'], [role='menu'], [role='dialog'], [role='listbox']",
    ) !== null
  );
}

export default function QueueShell() {
  const phone = useDevice() === "phone";
  const desktop = useDevice() === "desktop";
  const ws = useProto((s) => s.ws);
  const place = usePlace();
  const blocks = useBlocks();
  const queue = useQueue();
  const panes = useTweak("queue-panes");
  const peek = useProto((s) => s.peek);
  const overlayOpen = useProto((s) => s.overlay !== null);
  const settingsOpen = useProto((s) => s.settings !== null);
  const settingsLayout = useTweak("settings");
  const tabs = useProto((s) => tabsMode(s) === "workspace");

  // An Inbox place always wins, so links and the back button select the right row.
  const inboxKey = place.kind === "inbox" && place.item ? `inbox:${place.item}` : null;
  const [picked, setPicked] = useState<string | null>(inboxKey);
  if (inboxKey && picked !== inboxKey) setPicked(inboxKey);
  const selectedKey = inboxKey ?? picked;
  const index = queue.rows.findIndex((row) => row.key === selectedKey);
  const selected = queue.rows[index];
  const inBlock = place.kind === "block" || (settingsOpen && settingsLayout === "page");
  const firstVisit = blocks.length === 0;

  /** Select a row. `open` also follows agenda and left-open rows into their block. */
  const select = (row: QueueRow, open: boolean) => {
    setPicked(row.key);
    if (row.source === "inbox") {
      go(`inbox/${row.item.id}`);
      markRead(row.item.id);
    } else if (open) openRow(row, ws);
    else if (place.kind !== "home" || settingsOpen || peek) go("home");
  };
  const step = (by: number) => {
    const next = queue.rows[index === -1 ? (by > 0 ? 0 : queue.rows.length - 1) : index + by];
    if (next) select(next, false);
  };
  const deselect = () => {
    setPicked(null);
    go("home");
  };
  const done = () => {
    if (!selected || waitsForYou(selected)) return;
    const next = queue.rows[index + 1] ?? queue.rows[index - 1];
    clearRow(ws, selected.key);
    if (next) select(next, false);
    else deselect();
  };
  const backToQueue = () => go(selected?.source === "inbox" ? `inbox/${selected.item.id}` : "home");

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
    if (overlayOpen || (settingsOpen && settingsLayout !== "page")) return;
    const focused = event.target as HTMLElement | null;
    const onControl = typeof focused?.closest === "function" && focused.closest("button, a");
    // Inside a block the arrow keys belong to the page; J and K still walk the queue.
    if (event.key === "j" || (event.key === "ArrowDown" && !inBlock)) step(1);
    else if (event.key === "k" || (event.key === "ArrowUp" && !inBlock)) step(-1);
    else if (event.key === "e" && !inBlock) done();
    else if (event.key === "Enter" && !onControl && selected && !inBlock) openRow(selected, ws);
    else if (event.key === "Escape" && !peek && !inBlock && selected) deselect();
    else return;
    event.preventDefault();
  });
  useEffect(() => {
    if (phone) return;
    const listener = (event: KeyboardEvent) => onKey(event);
    // The app is drawn in an iframe. Listen on the outer page too, so J and K work straight
    // after the shell was picked in the prototype bar.
    const targets = isEmbedded ? [window, window.parent] : [window];
    for (const target of targets) target.addEventListener("keydown", listener);
    return () => {
      for (const target of targets) target.removeEventListener("keydown", listener);
    };
  }, [phone]);

  if (phone) {
    return (
      <PhoneQueue
        queue={queue}
        selected={place.kind === "inbox" ? selected : undefined}
        inBlock={inBlock}
        onSelect={(row) => select(row, true)}
        onDone={done}
        onBack={deselect}
      />
    );
  }

  const zero = firstVisit || queue.rows.length === 0;
  const restore = () => restoreRows(ws);
  return (
    <div className="flex h-full min-h-0 bg-sidebar">
      <QueueColumn
        queue={queue}
        selectedKey={selected?.key}
        onSelect={(row) => select(row, true)}
        onRestore={restore}
      />
      {inBlock ? (
        <Content leading={<BackToQueue onBack={backToQueue} />} />
      ) : (
        <>
          <div className="flex min-w-0 flex-1 flex-col bg-background">
            {tabs && <TabStrip />}
            {selected ? (
              <RowView
                key={selected.key}
                row={selected}
                position={index + 1}
                total={queue.rows.length}
                onStep={step}
                onDone={done}
              />
            ) : zero ? (
              <QueueZero firstVisit={firstVisit} cleared={queue.cleared} onRestore={restore} />
            ) : (
              <StartOfDay queue={queue} onSelect={(row) => select(row, false)} />
            )}
          </div>
          {desktop ? (
            (peek || (panes === "three" && selected)) && (
              <ContextPane row={selected} className={peek ? "flex" : "hidden min-[1080px]:flex"} />
            )
          ) : (
            <PeekSheet side="right" />
          )}
        </>
      )}
    </div>
  );
}

function BackToQueue({ onBack, compact }: { onBack: () => void; compact?: boolean }) {
  // After a link from the queue the page header already offers the way back.
  const followed = useProto((s) => s.trail.length > 0);
  if (followed) return null;
  return (
    <Button variant="outline" size="xs" onClick={onBack} className="shrink-0">
      <ArrowLeft data-icon="inline-start" />
      {compact ? "Queue" : "Back to queue"}
    </Button>
  );
}

/** Peeks from the queue's own centre on small screens, where there is no context pane. */
function PeekSheet({ side }: { side: "right" | "bottom" }) {
  const ws = useProto((s) => s.ws);
  const peek = useProto((s) => s.peek);
  const record = peek ? findRecord(ws, peek) : undefined;
  if (!record) return null;
  return (
    <Sheet open onOpenChange={(open) => !open && closePeek()}>
      <SheetContent
        side={side}
        showCloseButton={false}
        className={cn("gap-0 p-0", side === "bottom" && "h-[88dvh]")}
      >
        <SheetTitle className="sr-only">{record.title}</SheetTitle>
        <ContextPane row={undefined} className="flex min-h-0 w-full flex-1 border-l-0" />
      </SheetContent>
    </Sheet>
  );
}

// ---------------------------------------------------------------- the queue column

function QueueColumn({
  queue,
  selectedKey,
  onSelect,
  onRestore,
}: {
  queue: Queue;
  selectedKey: string | undefined;
  onSelect: (row: QueueRow) => void;
  onRestore: () => void;
}) {
  const order = useTweak("queue-order");
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!selectedKey) return;
    list.current
      ?.querySelector(`[data-row="${CSS.escape(selectedKey)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selectedKey]);

  return (
    <nav
      aria-label="Queue"
      className="flex w-[300px] shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground lg:w-[340px]"
    >
      <div className="flex shrink-0 flex-col gap-1.5 p-2">
        <WorkspaceButton className="w-full" />
        <SearchButton className="w-full" />
      </div>

      <div className="flex h-9 shrink-0 items-center gap-2 pr-2 pl-4">
        <span className="text-[13px] font-semibold">Queue</span>
        <span className="text-xs text-muted-foreground tabular-nums">{queue.rows.length}</span>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" size="xs" className="ml-auto text-muted-foreground">
                <ArrowUpDown data-icon="inline-start" />
                {ORDERS.find((option) => option.value === order)?.label}
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Queue order</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={order}
                onValueChange={(value) => setTweak("queue-order", String(value))}
              >
                {ORDERS.map((option) => (
                  <DropdownMenuRadioItem key={option.value} value={option.value}>
                    {option.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div ref={list} className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <QueueList queue={queue} selectedKey={selectedKey} onSelect={onSelect} />
        {queue.rows.length === 0 && (
          <p className="px-2 py-3 text-[13px] text-muted-foreground">
            Nothing is waiting for you. What needs you next shows up here.
          </p>
        )}
        {queue.cleared > 0 && (
          <Button
            variant="ghost"
            size="xs"
            className="mt-2 ml-1 text-muted-foreground"
            onClick={onRestore}
          >
            <Undo2 data-icon="inline-start" />
            Bring back {queue.cleared} cleared
          </Button>
        )}
      </div>

      <div className="flex shrink-0 flex-col border-t">
        <BlockStrip />
        <Account />
      </div>
    </nav>
  );
}

function QueueList({
  queue,
  selectedKey,
  onSelect,
  roomy,
}: {
  queue: Queue;
  selectedKey?: string | undefined;
  onSelect: (row: QueueRow) => void;
  /** Phone: taller rows on the page background. */
  roomy?: boolean;
}) {
  const order = useTweak("queue-order");
  return (
    <>
      {queue.groups.map((group) => (
        <section key={group.id} aria-label={group.label} className="flex flex-col">
          <GroupLabel group={group} roomy={roomy} />
          <ul className="flex flex-col gap-px">
            {group.rows.map((row) => (
              <li key={row.key}>
                <Row
                  row={row}
                  selected={row.key === selectedKey}
                  flagged={waitsForYou(row) && order !== "priority"}
                  roomy={roomy}
                  onSelect={onSelect}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function GroupLabel({ group, roomy }: { group: QueueGroup; roomy?: boolean | undefined }) {
  return (
    <h2
      className={cn(
        "sticky top-0 z-10 flex h-8 items-center gap-1.5 px-2 text-xs font-medium text-muted-foreground",
        roomy ? "bg-background" : "bg-sidebar",
      )}
    >
      {group.block && <BlockIcon block={group.block} className="size-3.5 text-[8px]" />}
      {group.id === "needs" && <span className="size-1.5 rounded-full bg-warning" />}
      <span className="truncate">{group.label}</span>
      <span className="font-normal tabular-nums">{group.rows.length}</span>
    </h2>
  );
}

function Row({
  row,
  selected,
  flagged,
  roomy,
  onSelect,
}: {
  row: QueueRow;
  selected: boolean;
  /** Mark a row that waits for an answer when the group label does not already say so. */
  flagged: boolean;
  roomy?: boolean | undefined;
  onSelect: (row: QueueRow) => void;
}) {
  const unread = isUnread(row);
  return (
    <button
      type="button"
      data-row={row.key}
      aria-current={selected ? "true" : undefined}
      onClick={() => onSelect(row)}
      className={cn(
        "flex w-full scroll-mt-8 items-start gap-2.5 rounded-lg px-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        roomy ? "py-2.5" : "py-2",
        selected
          ? "bg-sidebar-accent text-sidebar-accent-foreground"
          : roomy
            ? "active:bg-muted"
            : "hover:bg-sidebar-accent/60",
      )}
    >
      <SourceMark row={row} className="mt-0.5" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline gap-2">
          <span
            className={cn(
              "truncate text-[13px]",
              unread || waitsForYou(row) || selected ? "font-medium" : "text-foreground/85",
            )}
          >
            {row.title}
          </span>
          <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
            {row.when}
          </span>
        </span>
        <span className="flex items-center gap-2">
          <span className="truncate text-xs text-muted-foreground">{row.detail}</span>
          {flagged ? (
            <span
              className="ml-auto size-1.5 shrink-0 rounded-full bg-warning"
              aria-label="Needs you"
            />
          ) : unread ? (
            <span className="ml-auto size-1.5 shrink-0 rounded-full bg-info" aria-label="Unread" />
          ) : null}
        </span>
      </span>
    </button>
  );
}

// ---------------------------------------------------------------- blocks and account

/** Blocks stay one move away: a slim strip of marks, and every block by name behind the grid. */
function BlockStrip() {
  const blocks = useBlocks();
  const place = usePlace();
  const { workspace } = useWorkspace();
  const [open, setOpen] = useState(false);
  const current = place.kind === "block" ? place.block : null;

  if (blocks.length === 0) {
    return (
      <div className="p-2 pb-0">
        <button
          type="button"
          onClick={() => openOverlay("catalogue")}
          className="flex h-9 w-full items-center gap-2 rounded-lg border border-dashed px-2.5 text-[13px] font-medium outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          <Plus className="size-4" />
          Add your first block
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1 px-2 pt-2">
      <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto no-scrollbar">
        {blocks.map((block) => {
          const external = block.kind === "external";
          return (
            <Tooltip key={block.id}>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    onClick={() => openBlock(block)}
                    aria-label={block.name}
                    aria-current={current === block.id ? "page" : undefined}
                    className={cn(
                      "relative grid size-8 shrink-0 place-items-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                      current === block.id
                        ? "bg-sidebar-accent text-sidebar-accent-foreground"
                        : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
                    )}
                  >
                    <BlockIcon block={block} />
                    {external && <OpensOutside className="absolute top-0 right-0 size-2.5" />}
                  </button>
                }
              />
              <TooltipContent>
                {block.name}
                {external && <span className="opacity-70">opens outside Snowblocks</span>}
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>
      <span aria-hidden className="h-4 w-px shrink-0 bg-sidebar-border" />
      <Popover open={open} onOpenChange={setOpen}>
        <Tooltip>
          <TooltipTrigger
            render={
              <PopoverTrigger
                render={
                  <Button variant="ghost" size="icon" aria-label="All blocks">
                    <LayoutGrid />
                  </Button>
                }
              />
            }
          />
          <TooltipContent>All blocks</TooltipContent>
        </Tooltip>
        <PopoverContent side="top" align="end" className="w-64 gap-1 p-1.5">
          <BlockDirectory
            title={`Blocks in ${workspace.name}`}
            current={current}
            onPick={() => setOpen(false)}
          />
        </PopoverContent>
      </Popover>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              aria-label="Add a block"
              onClick={() => openOverlay("catalogue")}
            >
              <Plus />
            </Button>
          }
        />
        <TooltipContent>Add a block</TooltipContent>
      </Tooltip>
    </div>
  );
}

/** Every block by navigation group, by name. Used behind the strip and in the phone sheet. */
function BlockDirectory({
  title,
  current,
  onPick,
  roomy,
}: {
  title?: string;
  current: string | null;
  onPick: () => void;
  roomy?: boolean;
}) {
  const blocks = useBlocks();
  const pick = (action: () => void) => () => {
    onPick();
    action();
  };
  const row = cn(
    "flex w-full items-center gap-2.5 rounded-md px-2 text-left text-[13px] outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
    roomy ? "h-11" : "h-8",
  );
  return (
    <div className="flex flex-col gap-1">
      {title && <p className="px-2 pt-1.5 pb-0.5 text-xs font-medium">{title}</p>}
      {groupBlocks(blocks).map(({ group, blocks: members }) => (
        <div key={group} className="flex flex-col">
          <p className="px-2 py-1 text-xs text-muted-foreground">{group}</p>
          {members.map((block: Block) => (
            <button
              key={block.id}
              type="button"
              onClick={pick(() => openBlock(block))}
              aria-current={current === block.id ? "page" : undefined}
              className={cn(row, current === block.id && "bg-accent font-medium")}
            >
              <BlockIcon block={block} variant="tile" size="sm" />
              <span className="truncate">{block.name}</span>
              {block.kind === "external" ? (
                <OpensOutside className="ml-auto" />
              ) : block.unread ? (
                <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                  {block.unread}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ))}
      <div className="mt-1 flex flex-col border-t pt-1">
        <button type="button" onClick={pick(() => openOverlay("catalogue"))} className={row}>
          <span className="grid size-6 place-items-center">
            <Plus className="size-4" />
          </span>
          {blocks.length === 0 ? "Add your first block" : "Add a block"}
        </button>
      </div>
    </div>
  );
}

function Account() {
  const { instance } = useWorkspace();
  return (
    <div className="flex items-center gap-1 p-2">
      <UserMenu
        side="top"
        trigger={
          <button
            type="button"
            className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 text-left outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring aria-expanded:bg-sidebar-accent"
          >
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-sidebar-accent text-[10px] font-medium">
              {ME.initials}
            </span>
            <span className="truncate text-[13px] font-medium">{instance.account.name}</span>
          </button>
        }
      />
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              aria-label="Settings"
              className="text-muted-foreground"
              onClick={() => openSettings()}
            >
              <Settings />
            </Button>
          }
        />
        <TooltipContent>Settings</TooltipContent>
      </Tooltip>
    </div>
  );
}

// ---------------------------------------------------------------- phone

function PhoneQueue({
  queue,
  selected,
  inBlock,
  onSelect,
  onDone,
  onBack,
}: {
  queue: Queue;
  /** The Inbox item that is open full screen, if any. */
  selected: QueueRow | undefined;
  inBlock: boolean;
  onSelect: (row: QueueRow) => void;
  onDone: () => void;
  onBack: () => void;
}) {
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  const place = usePlace();
  const { workspace } = useWorkspace();
  const [sheet, setSheet] = useState(false);
  const onQueue = !inBlock;
  const zero = blocks.length === 0 || queue.rows.length === 0;

  const tab = (active: boolean) =>
    cn(
      "relative flex h-14 flex-col items-center justify-center gap-1 text-[10px] font-medium outline-none focus-visible:bg-sidebar-accent",
      active ? "text-foreground" : "text-muted-foreground",
    );
  const workspaceMark = (
    <WorkspaceMenu
      align="end"
      trigger={
        <button
          type="button"
          aria-label={`${workspace.name}, switch workspace`}
          className="grid size-8 shrink-0 place-items-center rounded-lg outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        >
          <WorkspaceAvatar workspace={workspace} />
        </button>
      }
    />
  );

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex min-h-0 flex-1 flex-col">
        {inBlock ? (
          <Content
            leading={<BackToQueue onBack={() => go("home")} compact />}
            trailing={workspaceMark}
          />
        ) : selected ? (
          <RowView
            key={selected.key}
            row={selected}
            position={0}
            total={queue.rows.length}
            onStep={() => {}}
            onDone={onDone}
            onBack={onBack}
            trailing={workspaceMark}
          />
        ) : (
          <>
            <header className="flex shrink-0 items-center gap-2 border-b px-2 py-1.5">
              <WorkspaceButton className="min-w-0 flex-1 hover:bg-muted aria-expanded:bg-muted" />
              <span className="pr-2 text-xs text-muted-foreground tabular-nums">
                {queue.needs > 0
                  ? `${String(queue.needs)} need you`
                  : `${String(queue.rows.length)} in the queue`}
              </span>
            </header>
            {zero ? (
              <QueueZero
                firstVisit={blocks.length === 0}
                cleared={queue.cleared}
                onRestore={() => restoreRows(ws)}
              />
            ) : null}
            {queue.rows.length > 0 && (
              <div className={cn("min-h-0 overflow-y-auto px-2 pb-4", !zero && "flex-1")}>
                <QueueList queue={queue} onSelect={onSelect} roomy />
              </div>
            )}
          </>
        )}
        <PeekSheet side="bottom" />
      </div>

      <nav
        aria-label="Snowblocks"
        className="grid shrink-0 grid-cols-4 border-t bg-sidebar pb-[env(safe-area-inset-bottom)]"
      >
        <button
          type="button"
          onClick={onBack}
          aria-current={onQueue ? "page" : undefined}
          className={tab(onQueue)}
        >
          <span className="relative">
            <ListTodo className="size-5" />
            {queue.needs > 0 && (
              <span className="absolute -top-1.5 left-3.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] leading-none text-primary-foreground tabular-nums ring-2 ring-sidebar">
                {queue.needs}
              </span>
            )}
          </span>
          Queue
        </button>
        <button
          type="button"
          onClick={() => setSheet(true)}
          aria-current={inBlock ? "page" : undefined}
          className={tab(inBlock)}
        >
          <LayoutGrid className="size-5" />
          Blocks
        </button>
        <button type="button" onClick={() => openOverlay("palette")} className={tab(false)}>
          <Search className="size-5" />
          Search
        </button>
        <UserMenu
          side="top"
          align="end"
          trigger={
            <button type="button" className={tab(false)}>
              <span className="grid size-5 place-items-center rounded-full bg-sidebar-accent text-[9px] text-foreground">
                {ME.initials}
              </span>
              You
            </button>
          }
        />
      </nav>

      <Sheet open={sheet} onOpenChange={setSheet}>
        <SheetContent side="bottom" className="max-h-[82dvh] gap-0 overflow-y-auto p-2 pb-4">
          <SheetTitle className="px-2 pt-2 pb-1 text-sm">Blocks in {workspace.name}</SheetTitle>
          <BlockDirectory
            current={place.kind === "block" ? place.block : null}
            onPick={() => setSheet(false)}
            roomy
          />
          <button
            type="button"
            onClick={() => {
              setSheet(false);
              openSettings();
            }}
            className="flex h-11 w-full items-center gap-2.5 rounded-md px-2 text-left text-[13px] outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="grid size-6 place-items-center">
              <Settings className="size-4" />
            </span>
            Settings
          </button>
        </SheetContent>
      </Sheet>
    </div>
  );
}
