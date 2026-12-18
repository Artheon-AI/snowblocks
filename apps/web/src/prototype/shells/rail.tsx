// PROTOTYPE ONLY. Shell 2, "Rail and panel" (Discord, Slack).
// A rail on the far left picks the block (one column, or a 2–4 column grid with full-width rows
// for workspace, places and account); a panel next to it lists what is inside; content takes the
// rest. Workspaces are switched from the top of the rail.
// Tweaks: rail columns (1–4), block grouping, icon labels, pinned or hover panel.
// Phone form: a bottom tab bar, with every block one tap away in a sheet.
import {
  ChevronDown,
  ChevronsUpDown,
  ChevronUp,
  Home,
  Inbox,
  LayoutGrid,
  ListChecks,
  Plus,
  Search,
  Settings,
} from "lucide-react";
import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import {
  go,
  groupBlocks,
  openBlock,
  openOverlay,
  openSettings,
  useBlocks,
  useDevice,
  useInbox,
  usePlace,
  useWorkspace,
} from "../nav";
import { START_NAME, useStart } from "../pages/start-model";
import { Content } from "../shared/content";
import { BlockIcon, OpensOutside, WorkspaceAvatar } from "../shared/identity";
import { UserMenu } from "../shared/menus";
import { WorkspaceMenu } from "../shared/workspace-menu";
import { store, useProto } from "../state";
import { useTweak } from "../tweaks";
import { Separator } from "../ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { GridRail } from "./rail-grid";
import { AddFirstBlock, BlockPanel, HomePanel, InboxPanel } from "./rail-panel";

export default function RailShell() {
  return useDevice() === "phone" ? <PhoneShell /> : <DesktopShell />;
}

// ---------------------------------------------------------------- desktop

/** What a rail item stands for: "home", "inbox" or "b:<block>". */
export type Target = string;

type RailCols = 1 | 2 | 3 | 4;

function useRailCols(): RailCols {
  const raw = useTweak("rail-cols");
  if (raw === "1") return 1;
  if (raw === "2") return 2;
  if (raw === "4") return 4;
  return 3;
}

type RailState = {
  labels: boolean;
  /** Set when the panel floats: called with the rail item under the pointer. */
  peek: ((target: Target | null) => void) | null;
  /** Currently open floating panel target, if any. */
  peeked: Target | null;
};
const RailContext = createContext<RailState>({ labels: false, peek: null, peeked: null });

export function useRailContext(): RailState {
  return useContext(RailContext);
}

function railWidth(cols: RailCols, labels: boolean, tablet: boolean): string {
  if (cols === 1) return labels ? "w-[4.75rem]" : "w-14";
  if (tablet) {
    if (cols === 2) return "w-[11rem]";
    if (cols === 4) return labels ? "w-[13.25rem]" : "w-[12.5rem]";
    return labels ? "w-[12.25rem]" : "w-[11.5rem]";
  }
  if (cols === 2) return "w-[12.5rem]";
  if (cols === 4) return labels ? "w-[15.5rem]" : "w-[14.25rem]";
  return labels ? "w-[14rem]" : "w-[13rem]";
}

function DesktopShell() {
  const cols = useRailCols();
  const grouped = useTweak("rail-groups") === "sections";
  const floating = useTweak("rail-panel") === "hover";
  const labels = useTweak("rail-labels") === "labels";
  const tablet = useDevice() === "tablet";
  const { workspace } = useWorkspace();
  const place = usePlace();
  const at = useProto((s) => s.at);

  // The flyout belongs to the place it was opened from: going anywhere puts it away.
  const stamp = `${workspace.id}|${at}`;
  const [flyout, setFlyout] = useState<{ target: Target; stamp: string } | null>(null);
  const peeked = floating && flyout?.stamp === stamp ? flyout.target : null;
  const timer = useRef<number | undefined>(undefined);
  const peek = useCallback((target: Target | null, delay = 120) => {
    const from = `${store.get().ws}|${store.get().at}`;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(
      () => setFlyout(target ? { target, stamp: from } : null),
      delay,
    );
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const settings = useProto((s) => s.settings);
  const current: Target = place.kind === "block" ? `b:${place.block}` : place.kind;

  return (
    <RailContext.Provider value={{ labels, peek: floating ? peek : null, peeked }}>
      <div
        className="flex h-full min-h-0 bg-sidebar"
        onKeyDown={(event) => {
          if (event.key === "Escape" && peeked) peek(null, 0);
        }}
      >
        <nav
          aria-label="Workspace and blocks"
          onPointerLeave={floating ? () => peek(null, 260) : undefined}
          className={cn(
            "flex shrink-0 flex-col gap-2 py-2",
            cols === 1 ? "items-center" : "items-stretch",
            railWidth(cols, labels, tablet),
            !floating && "border-r border-sidebar-border",
          )}
        >
          {cols === 1 ? (
            <BlockRailItems grouped={grouped} />
          ) : (
            <GridRail cols={cols} grouped={grouped} />
          )}
        </nav>
        {!floating && !settings && current !== "start" && (
          <aside
            aria-label="Panel"
            className={cn("flex shrink-0 flex-col pt-2", tablet && "w-48 [&>div]:w-full")}
          >
            <Panel target={current} />
          </aside>
        )}
        <div
          className={cn(
            "relative flex min-w-0 flex-1 p-2",
            !settings && current !== "start" && "pl-0",
          )}
        >
          <div className="flex min-w-0 flex-1 overflow-hidden rounded-xl bg-background ring-1 ring-border">
            <Content
              sections="shell"
              leading={floating && cols === 1 ? <WorkspaceCrumb /> : undefined}
            />
          </div>
          {floating && peeked && (
            <aside
              aria-label="Panel"
              onPointerEnter={() => peek(peeked, 0)}
              onPointerLeave={() => peek(null, 260)}
              className="absolute inset-y-2 left-0 z-30 flex max-w-[calc(100%-0.5rem)] animate-in overflow-hidden rounded-xl bg-sidebar shadow-lg ring-1 ring-border duration-150 fade-in-0 slide-in-from-left-1"
            >
              <Panel target={peeked} />
            </aside>
          )}
        </div>
      </div>
    </RailContext.Provider>
  );
}

/** With the panel hidden, the page header says which workspace this is. */
function WorkspaceCrumb() {
  const { workspace } = useWorkspace();
  return (
    <span className="ml-1 flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
      <WorkspaceAvatar workspace={workspace} size="xs" />
      <span className="max-w-40 truncate">{workspace.name}</span>
      <span aria-hidden className="text-border">
        /
      </span>
    </span>
  );
}

function Panel({ target }: { target: Target }) {
  const blocks = useBlocks();
  if (target === "inbox") return <InboxPanel />;
  const block = blocks.find((entry) => `b:${entry.id}` === target);
  return block ? <BlockPanel block={block} /> : <HomePanel />;
}

// ---------------------------------------------------------------- rail items

function RailItem({
  label,
  hint,
  target,
  active = false,
  onClick,
  children,
  mark,
  wrap = false,
  menu,
}: {
  label: string;
  /** Longer text for the tooltip. */
  hint?: string;
  /** What the floating panel shows while the pointer rests here. */
  target?: Target;
  active?: boolean;
  onClick?: () => void;
  children: ReactNode;
  /** A small badge on the corner of the icon. */
  mark?: ReactNode;
  /** Let the label take two lines (workspace names). */
  wrap?: boolean;
  /** Wraps the button in a menu, which then replaces the tooltip. */
  menu?: (trigger: ReactElement) => ReactNode;
}) {
  const { labels, peek } = useContext(RailContext);
  const rest = peek ? () => peek(target ?? null) : undefined;
  const button = (
    <button
      type="button"
      aria-label={hint ?? label}
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      onPointerEnter={rest}
      onFocus={rest}
      className={cn(
        "group/item flex w-full flex-col items-center gap-0.5 outline-none",
        labels && "pb-1",
      )}
    >
      <span
        className={cn(
          "relative grid size-10 place-items-center rounded-xl text-muted-foreground transition-colors duration-150 group-hover/item:bg-sidebar-accent group-hover/item:text-foreground group-focus-visible/item:ring-2 group-focus-visible/item:ring-ring group-aria-expanded/item:bg-sidebar-accent [&>svg]:size-[18px]",
          active &&
            "bg-background text-foreground ring-1 ring-border group-hover/item:bg-background",
        )}
      >
        {children}
        {mark}
      </span>
      {labels && (
        <span
          className={cn(
            "w-full px-1 text-center text-[10px] leading-[1.2]",
            wrap ? "line-clamp-2" : "truncate",
            active ? "font-medium text-foreground" : "text-muted-foreground",
          )}
        >
          {label}
        </span>
      )}
    </button>
  );
  if (menu) return menu(button);
  if (peek && target) return button;
  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent side="right">{hint ?? label}</TooltipContent>
    </Tooltip>
  );
}

export function CornerMark({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] leading-none font-medium tabular-nums ring-2 ring-sidebar",
        className,
      )}
    >
      {children}
    </span>
  );
}

function AccountItem() {
  const { instance } = useWorkspace();
  return (
    <RailItem
      label="You"
      hint={instance.account.name}
      menu={(trigger) => <UserMenu side="right" align="end" trigger={trigger} />}
    >
      <span className="grid size-8 place-items-center rounded-full bg-sidebar-accent text-xs font-medium text-foreground group-hover/item:bg-background">
        {instance.account.initials}
      </span>
    </RailItem>
  );
}

/** The list of blocks. It scrolls when it must, and says so with a chevron at the cut edge. */
export function RailScroller({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const at = useProto((s) => s.at);
  useEffect(() => {
    ref.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [at]);
  const [more, setMore] = useState({ up: false, down: false });
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const up = element.scrollTop > 2;
      const down = element.scrollTop + element.clientHeight < element.scrollHeight - 2;
      setMore((previous) =>
        previous.up === up && previous.down === down ? previous : { up, down },
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    element.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", measure);
    };
  }, [children]);
  const nudge = (direction: 1 | -1) =>
    ref.current?.scrollBy({ top: direction * 176, behavior: "smooth" });
  const edge =
    "absolute inset-x-0 z-10 flex h-9 justify-center from-sidebar from-55% to-transparent text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&>svg]:size-3.5";
  return (
    <div
      className={cn(
        "relative flex min-h-0 w-full shrink flex-col",
        className?.includes("flex-1") && "flex-1",
      )}
    >
      {more.up && (
        <button
          type="button"
          aria-label="Show blocks above"
          onClick={() => nudge(-1)}
          className={cn(edge, "top-0 items-start bg-linear-to-b pt-0.5")}
        >
          <ChevronUp />
        </button>
      )}
      <div
        ref={ref}
        className={cn(
          "flex min-h-0 w-full flex-col items-center gap-1 overflow-y-auto py-0.5 no-scrollbar",
          className,
        )}
      >
        {children}
      </div>
      {more.down && (
        <button
          type="button"
          aria-label="Show more blocks"
          onClick={() => nudge(1)}
          className={cn(edge, "bottom-0 items-end bg-linear-to-t pb-0.5")}
        >
          <ChevronDown />
        </button>
      )}
    </div>
  );
}

function RailRule() {
  return <Separator className="w-6! shrink-0 bg-sidebar-border" />;
}

/** The rail holds blocks: workspace on top, the shell's own places, then every block. */
function BlockRailItems({ grouped }: { grouped: boolean }) {
  const { workspace } = useWorkspace();
  const place = usePlace();
  const blocks = useBlocks();
  const settingsOpen = useProto((s) => s.settings !== null);
  const justOpened = useProto((s) => s.handoff?.block);
  const { unread, needsYou } = useInbox();
  const start = useStart();
  const groups = grouped ? groupBlocks(blocks) : [{ group: "all", blocks }];

  return (
    <>
      <RailItem
        label={workspace.name}
        hint={`${workspace.name}, switch workspace`}
        wrap
        menu={(trigger) => <WorkspaceMenu side="right" trigger={trigger} />}
      >
        <WorkspaceAvatar workspace={workspace} size="lg" className="size-8 rounded-lg text-xs" />
      </RailItem>
      <div className="flex w-full flex-col items-center gap-1">
        <RailItem label="Search" hint="Search and commands" onClick={() => openOverlay("palette")}>
          <Search />
        </RailItem>
        {start.showing && (
          <RailItem
            label={START_NAME}
            hint={`${START_NAME}, ${String(start.resolved)} of ${String(start.total)}`}
            active={place.kind === "start" && !settingsOpen}
            onClick={() => go("start")}
            mark={
              <CornerMark className="bg-sidebar-accent text-foreground">
                {start.resolved}/{start.total}
              </CornerMark>
            }
          >
            <ListChecks />
          </RailItem>
        )}
        <RailItem
          label="Home"
          target="home"
          active={place.kind === "home" && !settingsOpen}
          onClick={() => go("home")}
        >
          <Home />
        </RailItem>
        <RailItem
          label="Inbox"
          hint={
            needsYou.length > 0
              ? `Inbox, ${String(needsYou.length)} need you`
              : unread > 0
                ? `Inbox, ${String(unread)} unread`
                : "Inbox"
          }
          target="inbox"
          active={place.kind === "inbox" && !settingsOpen}
          onClick={() => go("inbox")}
          mark={
            unread > 0 ? (
              <CornerMark className="bg-primary text-primary-foreground">{unread}</CornerMark>
            ) : needsYou.length > 0 ? (
              <CornerMark className="h-2.5 min-w-2.5 bg-warning px-0" />
            ) : undefined
          }
        >
          <Inbox />
        </RailItem>
      </div>
      <RailRule />
      <RailScroller>
        {groups.map(({ group, blocks: members }, index) => (
          <Fragment key={group}>
            {index > 0 && <RailRule />}
            {members.map((block) => {
              const external = block.kind === "external";
              return (
                <RailItem
                  key={block.id}
                  label={block.name}
                  hint={external ? `${block.name}, opens outside Snowblocks` : block.name}
                  target={`b:${block.id}`}
                  active={place.kind === "block" && place.block === block.id && !settingsOpen}
                  onClick={() => openBlock(block)}
                  mark={
                    external ? (
                      <CornerMark className="top-0 right-0 bg-sidebar px-0">
                        <OpensOutside
                          className={cn("size-3", justOpened === block.id && "text-foreground")}
                        />
                      </CornerMark>
                    ) : undefined
                  }
                >
                  <BlockIcon block={block} variant="tile" />
                </RailItem>
              );
            })}
          </Fragment>
        ))}
      </RailScroller>
      <RailItem
        label={blocks.length === 0 ? "Add a block" : "Add"}
        hint={blocks.length === 0 ? "Add your first block" : "Add a block"}
        onClick={() => openOverlay("catalogue")}
      >
        <span
          className={cn(
            "grid size-8 place-items-center rounded-lg border border-dashed",
            blocks.length === 0 && "border-foreground/40 text-foreground",
          )}
        >
          <Plus className="size-4" />
        </span>
      </RailItem>
      <div className="min-h-0 flex-1" />
      <RailRule />
      <div className="flex w-full flex-col items-center gap-1">
        <RailItem label="Settings" active={settingsOpen} onClick={() => openSettings()}>
          <Settings />
        </RailItem>
        <AccountItem />
      </div>
    </>
  );
}

// ---------------------------------------------------------------- phone

function PhoneShell() {
  const { workspace, instance } = useWorkspace();
  const place = usePlace();
  const settingsOpen = useProto((s) => s.settings !== null);
  const { unread, needsYou } = useInbox();
  const [sheet, setSheet] = useState(false);

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-11 shrink-0 items-center border-b bg-sidebar px-1.5">
        <WorkspaceMenu
          trigger={
            <button
              type="button"
              className="flex h-9 min-w-0 items-center gap-2 rounded-lg px-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-sidebar-accent"
            >
              <WorkspaceAvatar workspace={workspace} />
              <span className="truncate text-sm font-semibold">{workspace.name}</span>
              <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          }
        />
        <span className="ml-auto truncate pr-2 pl-3 text-[11px] text-muted-foreground">
          {instance.host}
        </span>
      </div>
      <Content sections="page" />
      <nav
        aria-label="Main"
        className="grid shrink-0 grid-cols-5 border-t bg-sidebar px-1 pb-[env(safe-area-inset-bottom)]"
      >
        <PhoneTab
          label="Home"
          active={place.kind === "home" && !settingsOpen}
          onClick={() => go("home")}
        >
          <Home />
        </PhoneTab>
        <PhoneTab
          label="Inbox"
          active={place.kind === "inbox" && !settingsOpen}
          onClick={() => go("inbox")}
          mark={
            unread > 0 ? (
              <CornerMark className="-top-1 -right-2.5 bg-primary text-primary-foreground">
                {unread}
              </CornerMark>
            ) : needsYou.length > 0 ? (
              <CornerMark className="-right-1 h-2.5 min-w-2.5 bg-warning px-0" />
            ) : undefined
          }
        >
          <Inbox />
        </PhoneTab>
        <PhoneTab
          label="Blocks"
          active={place.kind === "block" && !settingsOpen}
          onClick={() => setSheet(true)}
        >
          <LayoutGrid />
        </PhoneTab>
        <PhoneTab label="Search" onClick={() => openOverlay("palette")}>
          <Search />
        </PhoneTab>
        <UserMenu
          side="top"
          align="end"
          trigger={
            <PhoneTab label="You" active={settingsOpen}>
              <span className="grid size-5 place-items-center rounded-full bg-sidebar-accent text-[9px] font-medium text-foreground ring-1 ring-border">
                {instance.account.initials}
              </span>
            </PhoneTab>
          }
        />
      </nav>
      <BlocksSheet open={sheet} onOpenChange={setSheet} />
    </div>
  );
}

function PhoneTab({
  label,
  active = false,
  mark,
  children,
  ...props
}: ComponentProps<"button"> & {
  label: string;
  active?: boolean;
  mark?: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      {...props}
      className={cn(
        "flex h-14 flex-col items-center justify-center gap-1 rounded-lg text-[10px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        active ? "font-medium text-foreground" : "text-muted-foreground",
      )}
    >
      <span
        className={cn(
          "relative grid h-6 w-11 place-items-center rounded-full [&>svg]:size-[18px]",
          active && "bg-sidebar-accent",
        )}
      >
        {children}
        {mark}
      </span>
      {label}
    </button>
  );
}

function BlocksSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { workspace } = useWorkspace();
  const blocks = useBlocks();
  const place = usePlace();
  const pick = (action: () => void) => () => {
    onOpenChange(false);
    action();
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[82dvh] gap-0 rounded-t-2xl">
        <SheetHeader className="pb-2">
          <SheetTitle>Blocks</SheetTitle>
          <SheetDescription>In {workspace.name}</SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2 pb-4">
          {blocks.length === 0 ? (
            <div className="px-2">
              <AddFirstBlock />
            </div>
          ) : (
            <>
              {groupBlocks(blocks).map(({ group, blocks: members }) => (
                <section key={group} className="flex flex-col">
                  <h3 className="flex h-8 items-center px-2 text-xs font-medium text-muted-foreground">
                    {group}
                  </h3>
                  {members.map((block) => (
                    <PhoneBlockRow
                      key={block.id}
                      block={block}
                      active={place.kind === "block" && place.block === block.id}
                      onClick={pick(() => openBlock(block))}
                    />
                  ))}
                </section>
              ))}
              <button
                type="button"
                onClick={pick(() => openOverlay("catalogue"))}
                className="flex h-11 items-center gap-3 rounded-lg px-2 text-left text-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="grid size-7 place-items-center rounded-lg border border-dashed">
                  <Plus className="size-4" />
                </span>
                Add a block
              </button>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function PhoneBlockRow({
  block,
  active,
  onClick,
}: {
  block: Block;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={cn(
        "flex h-11 items-center gap-3 rounded-lg px-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active && "bg-accent font-medium",
      )}
    >
      <BlockIcon block={block} variant="tile" size="sm" className="size-7 rounded-lg" />
      <span className="truncate">{block.name}</span>
      {block.kind === "external" ? (
        <OpensOutside className="ml-auto" />
      ) : block.unread ? (
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">{block.unread}</span>
      ) : null}
    </button>
  );
}
