// PROTOTYPE ONLY. The one Inbox. "Needs you" sits on top (approvals, questions, sign-ins and
// broken connections), everything else is listed by day with one row per automation.
// List and detail side by side, like Linear. In a narrow pane and on a phone the list fills the
// screen and an item opens full screen with a back control.
import {
  ArrowLeft,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  Inbox,
  ListFilter,
  Server,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import {
  go,
  markRead,
  openOverlay,
  useBlocks,
  useDevice,
  useInbox,
  usePlace,
  useWorkspace,
  type InboxView,
} from "../nav";
import { PageHeader } from "../shared/content";
import { BlockIcon } from "../shared/identity";
import { useProto } from "../state";
import { Badge } from "../ui/badge";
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
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../ui/empty";
import { Kbd } from "../ui/kbd";
import { Separator } from "../ui/separator";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import {
  buildList,
  isOpen,
  KIND,
  knownBlock,
  sourceName,
  type InboxFilter,
  type InboxList,
} from "./inbox-data";
import { InboxDetail } from "./inbox-detail";

export { InboxDetail } from "./inbox-detail";

type Source = { id: string; name: string; block: Block | undefined; count: number };

export default function InboxPage() {
  const phone = useDevice() === "phone";
  const place = usePlace();
  const blocks = useBlocks();
  const inbox = useInbox();
  const [chosenFilter, setChosenFilter] = useState<InboxFilter>("all");
  // Items opened while "Unread" is on stay listed, so reading one does not make it vanish.
  const [kept, setKept] = useState<string[]>([]);

  const selectedId = place.kind === "inbox" ? place.item : undefined;
  const sources: Source[] = [];
  for (const item of inbox.items) {
    const existing = sources.find((source) => source.id === item.block);
    if (existing) existing.count += 1;
    else {
      sources.push({
        id: item.block,
        name: sourceName(blocks, item.block),
        block: item.block === "shell" ? undefined : knownBlock(blocks, item.block),
        count: 1,
      });
    }
  }
  const filter =
    chosenFilter === "all" ||
    chosenFilter === "unread" ||
    sources.some((s) => s.id === chosenFilter)
      ? chosenFilter
      : "all";
  const list = buildList(inbox, filter, kept);

  // Whatever is open counts as read, also when it was opened from a link.
  useEffect(() => {
    if (selectedId) markRead(selectedId);
  }, [selectedId]);

  const keep = useCallback((id: string) => {
    setKept((current) => (current.includes(id) ? current : [...current, id]));
  }, []);
  const select = (id: string) => {
    keep(id);
    markRead(id);
    go(`inbox/${id}`);
  };
  const setFilter = (next: InboxFilter) => {
    setKept(selectedId ? [selectedId] : []);
    setChosenFilter(next);
  };
  const filters = (variant: "compact" | "wide") => (
    <Filters
      variant={variant}
      value={filter}
      onChange={setFilter}
      total={inbox.items.length}
      unread={inbox.unread}
      sources={sources}
    />
  );
  const header = () => (
    <PageHeader title="Inbox" icon={<Inbox className="size-4 shrink-0 text-muted-foreground" />}>
      {inbox.unread > 0 && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Mark all as read"
                onClick={() => {
                  for (const item of inbox.items) if (item.unread) markRead(item.id);
                }}
              />
            }
          >
            <CheckCheck />
          </TooltipTrigger>
          <TooltipContent>Mark all as read</TooltipContent>
        </Tooltip>
      )}
    </PageHeader>
  );

  // A workspace without blocks has nothing that could write here yet.
  if (inbox.items.length === 0 || blocks.length === 0) {
    return (
      <>
        {header()}
        <EmptyInbox hasBlocks={blocks.length > 0} />
      </>
    );
  }

  const shared = { list, selectedId, select, keep, filter, setFilter };

  if (phone) {
    return (
      <>
        {header()}
        <PhoneLayout {...shared} filters={filters("wide")} />
      </>
    );
  }
  return (
    <>
      {header()}
      <SplitOrStack {...shared} compact={filters("compact")} wide={filters("wide")} />
    </>
  );
}

type LayoutProps = {
  list: InboxList;
  selectedId: string | undefined;
  select: (id: string) => void;
  /** Keep an item listed under "Unread" after it has been read. */
  keep: (id: string) => void;
  filter: InboxFilter;
  setFilter: (filter: InboxFilter) => void;
};

// ---------------------------------------------------------------- filters

function Count({ children }: { children: ReactNode }) {
  return <span className="text-xs font-normal text-muted-foreground tabular-nums">{children}</span>;
}

function SourceMark({ source, className }: { source: Source; className?: string }) {
  return source.block ? (
    <BlockIcon block={source.block} {...(className ? { className } : {})} />
  ) : (
    <Server className={cn("size-4 shrink-0", className)} aria-hidden />
  );
}

function Filters({
  variant,
  value,
  onChange,
  total,
  unread,
  sources,
}: {
  variant: "compact" | "wide";
  value: InboxFilter;
  onChange: (value: InboxFilter) => void;
  total: number;
  unread: number;
  sources: Source[];
}) {
  const current = sources.find((source) => source.id === value);
  const item =
    "h-7 gap-1.5 px-2 text-[13px] font-medium text-muted-foreground aria-pressed:text-foreground";
  return (
    <div className="flex w-full items-center gap-1">
      <ToggleGroup
        aria-label="Filter the Inbox"
        value={[value]}
        onValueChange={(next) => onChange(String(next[0] ?? "all"))}
        spacing={1}
        className="shrink-0"
      >
        <ToggleGroupItem value="all" className={item}>
          All <Count>{total}</Count>
        </ToggleGroupItem>
        <ToggleGroupItem value="unread" className={item}>
          Unread <Count>{unread}</Count>
        </ToggleGroupItem>
        {variant === "wide" && (
          <>
            <Separator orientation="vertical" className="mx-1.5 my-1.5" />
            {sources.map((source) => (
              <ToggleGroupItem key={source.id} value={source.id} className={item}>
                <SourceMark source={source} className="size-3.5" />
                {source.name} <Count>{source.count}</Count>
              </ToggleGroupItem>
            ))}
          </>
        )}
      </ToggleGroup>
      {variant === "compact" && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "ml-auto min-w-0 text-[13px]",
                  current ? "bg-muted text-foreground" : "text-muted-foreground",
                )}
              />
            }
          >
            {current ? (
              <SourceMark source={current} className="size-3.5" />
            ) : (
              <ListFilter data-icon="inline-start" />
            )}
            <span className="truncate">{current ? current.name : "Source"}</span>
            {current && <Count>{current.count}</Count>}
            <ChevronDown data-icon="inline-end" className="text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Show items from</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={current ? current.id : "all"}
                onValueChange={(next) => onChange(String(next))}
              >
                <DropdownMenuRadioItem value="all">
                  <Inbox className="text-muted-foreground" />
                  Every source
                  <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                    {total}
                  </span>
                </DropdownMenuRadioItem>
                {sources.map((source) => (
                  <DropdownMenuRadioItem key={source.id} value={source.id}>
                    <SourceMark source={source} />
                    {source.name}
                    <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                      {source.count}
                    </span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the list

function SectionTitle({ children, count }: { children: ReactNode; count?: number }) {
  return (
    <h2 className="flex items-center gap-2 px-4 pt-3 pb-1 text-xs font-medium text-muted-foreground">
      {children}
      {count !== undefined && <span className="tabular-nums">{count}</span>}
    </h2>
  );
}

function Row({
  item,
  selected,
  onSelect,
}: {
  item: InboxView;
  selected: boolean;
  onSelect: () => void;
}) {
  const open = isOpen(item);
  const Icon = KIND[item.kind].icon;
  const strong = item.unread || open;
  const icon = (
    <Icon
      aria-label={KIND[item.kind].label}
      className={cn(
        "mt-0.5 size-4 shrink-0",
        open
          ? item.severity === "critical"
            ? "text-destructive"
            : "text-warning"
          : "text-muted-foreground",
      )}
    />
  );
  const title = (
    <span className={cn("truncate text-[13px]", strong ? "font-medium" : "text-foreground/80")}>
      {item.title}
    </span>
  );
  const second = item.resolved ? (
    <span className="flex min-w-0 items-center gap-1.5">
      <CircleCheck className="size-3.5 shrink-0 text-success" aria-hidden />
      <span className="truncate">{item.resolved}</span>
    </span>
  ) : (
    <span className="truncate">{item.summary}</span>
  );
  const updates = item.updates && (
    <Badge variant="secondary" className="h-4.5 px-1.5 font-normal tabular-nums">
      {item.updates.length} updates
    </Badge>
  );
  const dot = item.unread && (
    <span
      role="img"
      aria-label="Unread"
      className="absolute top-4 left-1.5 size-1.5 rounded-full bg-info"
    />
  );

  return (
    <button
      type="button"
      data-inbox-row={item.id}
      aria-current={selected ? "true" : undefined}
      onClick={onSelect}
      className={cn(
        "relative grid w-full grid-cols-[1rem_minmax(0,1fr)_auto] gap-x-2.5 gap-y-0.5 rounded-lg py-2 pr-3 pl-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        selected ? "bg-foreground/6" : "hover:bg-muted/60",
      )}
    >
      {dot}
      {icon}
      {title}
      <time className="pt-px text-xs text-muted-foreground tabular-nums">{item.when}</time>
      <span className="col-span-2 col-start-2 flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
        {second}
        {updates && <span className="ml-auto shrink-0">{updates}</span>}
      </span>
    </button>
  );
}

function ItemList({ list, selectedId, select, filter, setFilter }: LayoutProps) {
  const rows = (items: InboxView[]) => (
    <ul className="flex flex-col gap-px px-1.5">
      {items.map((item) => (
        <li key={item.id}>
          <Row item={item} selected={item.id === selectedId} onSelect={() => select(item.id)} />
        </li>
      ))}
    </ul>
  );

  if (list.flat.length === 0) {
    return (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyTitle>
            {filter === "unread" ? "Nothing unread" : "Nothing from this source"}
          </EmptyTitle>
          <EmptyDescription>Everything else is still in the Inbox.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" size="sm" onClick={() => setFilter("all")}>
            Show all
          </Button>
        </EmptyContent>
      </Empty>
    );
  }
  return (
    <div
      data-inbox-nav
      className="min-h-0 flex-1 overflow-y-auto group-data-[corner]/page:[mask-image:linear-gradient(to_bottom,black_calc(100%-var(--corner)-1.25rem),transparent_calc(100%-var(--corner)+0.25rem))]"
      style={{ paddingBottom: "calc(var(--corner, 0px) + 0.75rem)" }}
    >
      {list.needsYou.length > 0 && (
        <section aria-label="Needs you">
          <SectionTitle count={list.needsYou.length}>
            <span className="text-foreground">Needs you</span>
          </SectionTitle>
          {rows(list.needsYou)}
        </section>
      )}
      {list.days.map((group) => (
        <section key={group.day} aria-label={group.day}>
          <SectionTitle>{group.day}</SectionTitle>
          {rows(group.items)}
        </section>
      ))}
    </div>
  );
}

/** J, K and the arrow keys move through the list unless the person is typing or in a control. */
function useListKeys(ids: string[], currentId: string | undefined, move: (id: string) => void) {
  const busy = useProto((s) => s.overlay !== null || s.settings !== null);
  useEffect(() => {
    if (busy) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)))
        return;
      const arrow = event.key === "ArrowDown" || event.key === "ArrowUp";
      // Arrow keys belong to radio groups, menus and toggles when focus is inside one.
      if (arrow && target && target !== document.body && !target.closest("[data-inbox-row]"))
        return;
      const step =
        event.key === "j" || event.key === "ArrowDown"
          ? 1
          : event.key === "k" || event.key === "ArrowUp"
            ? -1
            : 0;
      if (step === 0 || ids.length === 0) return;
      const index = currentId ? ids.indexOf(currentId) : -1;
      const next = ids[index === -1 ? 0 : Math.min(ids.length - 1, Math.max(0, index + step))];
      if (!next || next === currentId) return;
      event.preventDefault();
      move(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, ids, currentId, move]);

  useEffect(() => {
    if (!currentId) return;
    document.querySelector(`[data-inbox-row="${currentId}"]`)?.scrollIntoView({ block: "nearest" });
  }, [currentId]);
}

// ---------------------------------------------------------------- split: list and detail

/** Two columns need room. In a narrow pane the split becomes the list-then-item form. */
function SplitOrStack({
  compact,
  wide,
  ...props
}: LayoutProps & { compact: ReactNode; wide: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setNarrow(element.clientWidth < 620));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col">
      {narrow ? (
        <PhoneLayout {...props} filters={wide} />
      ) : (
        <SplitLayout {...props} filters={compact} />
      )}
    </div>
  );
}

function SplitLayout({ filters, ...props }: LayoutProps & { filters: ReactNode }) {
  const { list, selectedId, select, keep } = props;
  // Nothing chosen yet: show the first thing that needs the person, and keep showing it after
  // it is answered so the result stays in view.
  const [sticky, setSticky] = useState<string | undefined>(undefined);
  const kept = sticky !== undefined && list.flat.some((item) => item.id === sticky);
  const shownId = selectedId ?? (kept ? sticky : list.needsYou[0]?.id);
  if (shownId !== sticky) setSticky(shownId);
  const ids = list.flat.map((item) => item.id);
  useListKeys(ids, shownId, select);
  useEffect(() => {
    if (selectedId || !shownId) return;
    keep(shownId);
    markRead(shownId);
  }, [selectedId, shownId, keep]);

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <section
        aria-label="Inbox items"
        className="flex w-[23rem] min-w-[15rem] shrink flex-col border-r"
      >
        <div className="flex h-10 shrink-0 items-center border-b px-2">{filters}</div>
        <ItemList {...props} selectedId={shownId} />
      </section>
      <section aria-label="Selected item" className="min-w-0 flex-1 overflow-y-auto">
        {shownId ? (
          <InboxDetail itemId={shownId} />
        ) : (
          <Empty className="h-full">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CircleCheck />
              </EmptyMedia>
              <EmptyTitle>Nothing needs you</EmptyTitle>
              <EmptyDescription>Pick an item on the left to read it.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent className="flex-row justify-center gap-1.5 text-xs text-muted-foreground">
              <Kbd>J</Kbd>
              <Kbd>K</Kbd>
              move through the list
            </EmptyContent>
          </Empty>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- phone: list, then the item

function Stepper({
  list,
  currentId,
  select,
}: {
  list: InboxList;
  currentId: string | undefined;
  select: (id: string) => void;
}) {
  const index = list.flat.findIndex((item) => item.id === currentId);
  const previous = index > 0 ? list.flat[index - 1] : undefined;
  const next = index >= 0 ? list.flat[index + 1] : undefined;
  return (
    <div className="flex items-center gap-0.5">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Previous item"
        disabled={!previous}
        onClick={() => previous && select(previous.id)}
      >
        <ChevronUp />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Next item"
        disabled={!next}
        onClick={() => next && select(next.id)}
      >
        <ChevronDown />
      </Button>
      {index >= 0 && (
        <span className="ml-1.5 text-xs text-muted-foreground tabular-nums">
          {index + 1} of {list.flat.length}
        </span>
      )}
    </div>
  );
}

function PhoneLayout({ filters, ...props }: LayoutProps & { filters: ReactNode }) {
  const { list, selectedId, select } = props;
  if (!selectedId) {
    return (
      <>
        <div className="flex h-11 shrink-0 items-center overflow-x-auto border-b px-2 no-scrollbar">
          {filters}
        </div>
        <ItemList {...props} />
      </>
    );
  }
  return (
    <>
      <div className="flex h-11 shrink-0 items-center gap-2 border-b px-2">
        <Button variant="ghost" size="sm" onClick={() => go("inbox")}>
          <ArrowLeft data-icon="inline-start" />
          Inbox
        </Button>
        <div className="ml-auto">
          <Stepper list={list} currentId={selectedId} select={select} />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <InboxDetail itemId={selectedId} className="px-4" />
      </div>
    </>
  );
}

// ---------------------------------------------------------------- empty inbox

function EmptyInbox({ hasBlocks }: { hasBlocks: boolean }) {
  const { workspace } = useWorkspace();
  return (
    <Empty className="flex-1">
      <EmptyHeader className="max-w-md">
        <EmptyMedia variant="icon">
          <Inbox />
        </EmptyMedia>
        <EmptyTitle>Nothing in the Inbox yet</EmptyTitle>
        <EmptyDescription>
          This is where {workspace.name} asks for you. Approvals, questions and sign-in requests
          from automations stay on top until you answer them. Replies, mentions and changes from
          teammates are listed below by day, with one row per automation for all its updates.
        </EmptyDescription>
      </EmptyHeader>
      {!hasBlocks && (
        <EmptyContent>
          <Button variant="outline" onClick={() => openOverlay("catalogue")}>
            Add a block
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}
