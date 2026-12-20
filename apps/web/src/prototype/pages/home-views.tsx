// PROTOTYPE ONLY. Home's one view: a greeting, search, what you opened last and your blocks. An
// agent is going to live on this page later, so it is a single quiet column in the middle of
// the page and never a dashboard; search stands where the agent's composer goes. Still open, as
// tweaks: what the greeting says, how it is set, and what the shelf does with many blocks.
import { ChevronUp, Ellipsis, Search } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import { openBlock, openSearch, useBlocks, useInbox, useWorkspace } from "../nav";
import { BlockIcon, OpensOutside } from "../shared/identity";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
import { Kbd } from "../ui/kbd";
import { RECENTS, type Recent } from "./home-data";
import { jump } from "./home-parts";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function HomeView() {
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();

  const blockOf = (id: string) => blocks.find((block) => block.id === id);
  const recents = (RECENTS[ws] ?? []).filter((item) => blockOf(item.block));

  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-5 sm:px-8">
        {/* The page hangs a little above the centre: the space under it is the larger one. */}
        <div className="mx-auto my-auto flex w-full max-w-[36rem] flex-col pt-10 pb-[max(9vh,2.5rem)]">
          <div className="flex flex-col gap-9">
            <div className="flex flex-col items-center gap-7">
              <Greeting />
              <SearchField />
            </div>
            {recents.length > 0 && <Recents recents={recents.slice(0, 6)} blockOf={blockOf} />}
          </div>
          {/* The blocks stand apart under a rule with no label: a shelf, not a third section. */}
          <div className="mt-9 border-t pt-6">
            <Blocks />
          </div>
        </div>
      </div>
    </div>
  );
}

function Label({ children, end }: { children: ReactNode; end?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-1">
      <h3 className="text-xs font-medium text-muted-foreground">{children}</h3>
      {end}
    </div>
  );
}

// ---------------------------------------------------------------- the greeting

/** Lines for the hour, in the spirit of Claude's home page. `{n}` is the person's first name. */
const LINES: Record<string, string[]> = {
  morning: [
    "Back at it, {n}",
    "Morning, {n}. How are things?",
    "Good morning, {n}",
    "Happy Wednesday, {n}",
    "Coffee first, {n}?",
  ],
  afternoon: [
    "Afternoon, {n}",
    "How is Wednesday going?",
    "Good afternoon, {n}",
    "Welcome back, {n}",
  ],
  evening: ["Evening, how are things?", "Good evening, {n}", "Evening, {n}", "Wrapping up, {n}?"],
  night: ["Still up, {n}?", "Late one, {n}", "Quiet hours, {n}", "Good evening, {n}"],
};
const BY_TIME: Record<string, string> = {
  morning: "Good morning, {n}",
  afternoon: "Good afternoon, {n}",
  evening: "Good evening, {n}",
  night: "Good evening, {n}",
};
const TYPE: Record<string, string> = {
  large: "text-[2rem] leading-tight font-normal tracking-tight @xl:text-[2.5rem]",
  serif: "font-serif text-[2rem] leading-tight font-normal @xl:text-[2.5rem]",
  plain: "text-2xl font-semibold tracking-tight",
};

function Greeting() {
  const says = useTweak("home-greeting");
  const type = useTweak("home-type");
  const time = useTweak("time");
  const { instance } = useWorkspace();
  const [turn, setTurn] = useState(0);
  const first = instance.account.name.split(" ")[0] ?? instance.account.name;
  const pool = LINES[time] ?? [];
  const line =
    says === "rotating"
      ? (pool[turn % Math.max(pool.length, 1)] ?? "")
      : says === "time"
        ? (BY_TIME[time] ?? "")
        : "Welcome back, {n}";
  const set = cn("text-center text-balance", TYPE[type] ?? TYPE.plain);
  const text = line.replace("{n}", first);
  if (says !== "rotating") return <h2 className={set}>{text}</h2>;
  return (
    <h2 className={set}>
      {/* The real page picks a line on each visit. Here a click stands in for a visit. */}
      <button
        type="button"
        title="Prototype: click for the line of another visit"
        onClick={() => setTurn((value) => value + 1)}
        className={cn("cursor-default rounded-md", FOCUS)}
      >
        {text}
      </button>
    </h2>
  );
}

// ---------------------------------------------------------------- search

/**
 * A field that keeps no results of its own: a click opens the same search window as ⌘K. Its
 * radius and height are placeholders until the visual system is designed.
 */
function SearchField() {
  const { workspace } = useWorkspace();
  return (
    <button
      type="button"
      data-home-search
      onClick={() => openSearch()}
      className={cn(
        "flex h-14 w-full items-center gap-3 rounded-2xl border bg-background pr-3 pl-4 text-left text-base text-muted-foreground shadow-xs transition-shadow hover:shadow-sm",
        FOCUS,
      )}
    >
      <Search className="size-[1.125rem] shrink-0" />
      <span className="min-w-0 flex-1 truncate">Search {workspace.name}</span>
      <Kbd className="max-sm:hidden">⌘K</Kbd>
    </button>
  );
}

// ---------------------------------------------------------------- recently visited

type RecentProps = { recents: Recent[]; blockOf: (id: string) => Block | undefined };

/** Six small cards, as in Notion's Home: the block's icon, what it is, and when you were there. */
function Recents({ recents, blockOf }: RecentProps) {
  return (
    <section className="flex flex-col gap-2">
      <Label
        end={
          <button
            type="button"
            onClick={() => openSearch()}
            className={cn("rounded-sm text-xs text-muted-foreground hover:text-foreground", FOCUS)}
          >
            View all
          </button>
        }
      >
        Recently visited
      </Label>
      <ul className="grid grid-cols-2 gap-2 @xl:grid-cols-3">
        {recents.map((item) => {
          const block = blockOf(item.block);
          return (
            // A phone has two columns, so it shows four cards.
            <li key={`${item.block} ${item.title}`} className="nth-[n+5]:@max-xl:hidden">
              <button
                type="button"
                onClick={() => jump(item.jump)}
                className={cn(
                  "flex h-full w-full flex-col gap-3 rounded-xl border p-3 text-left hover:bg-muted/60",
                  FOCUS,
                )}
              >
                {block && <BlockIcon block={block} variant="tile" size="sm" />}
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-[13px] font-medium">{item.title}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {block?.name} · {item.when}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------- the blocks

/** How many things in the Inbox wait for you in this block. */
function useCounts(): (block: Block) => number {
  const { needsYou } = useInbox();
  return (block) => needsYou.filter((item) => item.block === block.id).length;
}

function Count({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span className="absolute -right-1.5 -bottom-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums ring-2 ring-background">
      {count}
    </span>
  );
}

function needs(count: number): string {
  return count === 0 ? "" : `, ${String(count)} ${count === 1 ? "needs" : "need"} you`;
}

/** A block's cell is at least this wide, so a two-line name has room. */
const CELL = 72;
const CELL_BUTTON =
  "flex h-full w-full flex-col items-center gap-1.5 rounded-lg py-2 hover:bg-muted/70";
const CELL_NAME =
  "line-clamp-2 max-w-full text-center text-[11px] leading-tight text-muted-foreground";

/** How many cells fit across the shelf: four on a phone, eight in the full column. */
function useColumns(): [RefObject<HTMLUListElement | null>, number] {
  const ref = useRef<HTMLUListElement>(null);
  const [columns, setColumns] = useState(8);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const fit = () => setColumns(Math.max(3, Math.min(8, Math.floor(element.clientWidth / CELL))));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, columns];
}

const ROWS: Record<string, number> = { one: 1, two: 2 };

/**
 * The workspace's blocks as icons with their names, in the rail's order. The rail lists every
 * block, so this shelf may stop early ("home-blocks-many"): its last tile then says how many are
 * left and opens the rest in place. That tile carries the count of what the hidden blocks need.
 */
function Blocks() {
  const many = useTweak("home-blocks-many");
  const blocks = useBlocks();
  const countOf = useCounts();
  const [ref, columns] = useColumns();
  const [open, setOpen] = useState(false);

  const room = (ROWS[many] ?? Infinity) * columns;
  const over = blocks.length > room;
  const shown = over && !open ? blocks.slice(0, room - 1) : blocks;
  const hidden = blocks.slice(shown.length);
  const width = `${String(100 / columns)}%`;

  return (
    <ul ref={ref} className="flex flex-wrap justify-center gap-y-1">
      {shown.map((block) => (
        <li key={block.id} style={{ width }}>
          <button
            type="button"
            data-home-block={block.id}
            onClick={() => openBlock(block)}
            aria-label={`${block.name}${needs(countOf(block))}`}
            className={cn(CELL_BUTTON, FOCUS)}
          >
            <span className="relative">
              <BlockIcon block={block} variant="tile" size="md" />
              <Count count={countOf(block)} />
            </span>
            <span className={CELL_NAME}>
              {block.name}
              {block.kind === "external" && (
                <OpensOutside className="ml-0.5 inline size-2.5 align-baseline" />
              )}
            </span>
          </button>
        </li>
      ))}
      {over && (
        <li style={{ width }}>
          <button
            type="button"
            data-home-blocks-more
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
            className={cn(CELL_BUTTON, FOCUS)}
          >
            <span className="relative grid size-8 place-items-center rounded-lg bg-muted text-muted-foreground [&_svg]:size-4">
              {open ? <ChevronUp /> : <Ellipsis />}
              <Count count={hidden.reduce((sum, block) => sum + countOf(block), 0)} />
            </span>
            <span className={CELL_NAME}>{open ? "Fewer" : `${String(hidden.length)} more`}</span>
          </button>
        </li>
      )}
    </ul>
  );
}
