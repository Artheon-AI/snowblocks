// PROTOTYPE ONLY. Home's one view: a greeting, search, what you opened last and your blocks. An
// agent is going to live on this page later, so it is a single quiet column and never a
// dashboard; search stands where the agent's composer goes. The parts that are still open are
// tweaks: what the greeting says and how it is set, the shape of the field and how search opens
// from it, the form of the recents, and where the blocks sit.
import { Search } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import { openBlock, openSearch, useBlocks, useInbox, useWorkspace } from "../nav";
import { BlockIcon, OpensOutside } from "../shared/identity";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
import { Kbd } from "../ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { RECENTS, type Recent } from "./home-data";
import { jump } from "./home-parts";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function HomeView() {
  const recentsForm = useTweak("home-recents");
  const blocksPlace = useTweak("home-blocks-place");
  const middle = useTweak("home-place") === "middle";
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();

  const blockOf = (id: string) => blocks.find((block) => block.id === id);
  const recents = (RECENTS[ws] ?? []).filter((item) => blockOf(item.block));
  // Six cards need the wider column of the last round. Everything else lines up with the field.
  const wide = recentsForm === "grid";
  const shelf = blocksPlace !== "under";

  const column = (
    <div className={cn("mx-auto flex w-full flex-col gap-9", !wide && "max-w-[36rem]")}>
      <div className="flex flex-col items-center gap-7">
        <Greeting />
        <SearchField />
      </div>
      {recents.length > 0 && <Recents form={recentsForm} recents={recents} blockOf={blockOf} />}
      {!shelf && (
        <section className="flex flex-col gap-1.5">
          <Label>Blocks</Label>
          <Blocks />
        </section>
      )}
    </div>
  );

  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-5 sm:px-8">
        {/* In the middle, the page hangs a little above the centre: the space under it is larger. */}
        <div
          className={cn(
            "flex flex-col",
            middle ? "my-auto pt-10 pb-[max(9vh,2.5rem)]" : "pt-14 pb-10",
          )}
        >
          {column}
          {blocksPlace === "apart" && (
            <div className={cn("mx-auto mt-9 w-full border-t pt-6", !wide && "max-w-[36rem]")}>
              <Blocks centred />
            </div>
          )}
        </div>
        {blocksPlace === "foot" && (
          <div className="mt-auto pt-4 pb-5">
            <Blocks centred />
          </div>
        )}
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
 * A field that keeps no results of its own: a click opens search. It is drawn to match the field
 * of the search window to the pixel, so the window can open exactly over it ("search-from-home").
 */
function SearchField() {
  const { workspace } = useWorkspace();
  const box = useTweak("home-field") === "box";
  return (
    <button
      type="button"
      data-home-search={box ? "box" : "pill"}
      onClick={() => openSearch()}
      className={cn(
        "flex w-full max-w-xl items-center gap-3 border bg-background pr-3 pl-[15px] text-left text-base text-muted-foreground shadow-xs transition-shadow hover:shadow-sm",
        box ? "h-14 rounded-2xl" : "h-12 rounded-full",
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

function Recents({ form, ...props }: RecentProps & { form: string }) {
  if (form === "rows") {
    return (
      <section className="flex flex-col gap-1.5">
        <Label>Recently visited</Label>
        <RecentRows {...props} recents={props.recents.slice(0, 4)} />
      </section>
    );
  }
  const row = form !== "grid";
  return (
    <section className="flex flex-col gap-2">
      <Label
        end={
          row && (
            <button
              type="button"
              onClick={() => openSearch()}
              className={cn(
                "rounded-sm text-xs text-muted-foreground hover:text-foreground",
                FOCUS,
              )}
            >
              View all
            </button>
          )
        }
      >
        Recently visited
      </Label>
      <RecentCards {...props} recents={props.recents.slice(0, row ? 3 : 6)} row={row} />
    </section>
  );
}

/** Notion's cards: the block's icon, what it is, and when you were there. */
function RecentCards({ recents, blockOf, row }: RecentProps & { row: boolean }) {
  return (
    <ul className="grid grid-cols-2 gap-2 @xl:grid-cols-3">
      {recents.map((item) => {
        const block = blockOf(item.block);
        return (
          // A phone has two columns: one row is two cards, the grid is four.
          <li
            key={`${item.block} ${item.title}`}
            className={row ? "nth-[n+3]:@max-xl:hidden" : "nth-[n+5]:@max-xl:hidden"}
          >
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
  );
}

function RecentRows({ recents, blockOf }: RecentProps) {
  return (
    <ul className="-mx-1 flex flex-col">
      {recents.map((item) => {
        const block = blockOf(item.block);
        return (
          <li key={`${item.block} ${item.title}`}>
            <button
              type="button"
              onClick={() => jump(item.jump)}
              className={cn(
                "flex min-h-10 w-full min-w-0 items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted/70",
                FOCUS,
              )}
            >
              {block && <BlockIcon block={block} variant="tile" size="sm" />}
              <span className="flex min-w-0 flex-1 flex-col @md:flex-row @md:items-baseline @md:gap-2">
                <span className="truncate font-medium">{item.title}</span>
                <span className="truncate text-[13px] text-muted-foreground">{item.where}</span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {item.when}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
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

/** The workspace's blocks as small icons, with or without their names ("home-blocks"). */
function Blocks({ centred = false }: { centred?: boolean }) {
  const named = useTweak("home-blocks") === "named";
  const blocks = useBlocks();
  const countOf = useCounts();

  if (!named) {
    return (
      <ul className={cn("flex flex-wrap gap-2.5", centred ? "justify-center" : "px-1")}>
        {blocks.map((block) => (
          <li key={block.id}>
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    data-home-block={block.id}
                    onClick={() => openBlock(block)}
                    aria-label={`${block.name}${needs(countOf(block))}`}
                    className={cn(
                      "relative block rounded-lg transition-transform hover:-translate-y-0.5 motion-reduce:transition-none",
                      FOCUS,
                    )}
                  >
                    <BlockIcon block={block} variant="tile" size="md" />
                    <Count count={countOf(block)} />
                  </button>
                }
              />
              <TooltipContent side={centred ? "top" : "bottom"}>{block.name}</TooltipContent>
            </Tooltip>
          </li>
        ))}
      </ul>
    );
  }

  // Icons with names: Google's shortcuts. Smaller than a recent's card, so they read as second.
  return (
    <ul className={cn("flex flex-wrap gap-y-1", centred ? "justify-center" : "-mx-1.5")}>
      {blocks.map((block) => (
        <li key={block.id} className="w-1/4 @xs:w-1/5 @md:w-[4.5rem]">
          <button
            type="button"
            data-home-block={block.id}
            onClick={() => openBlock(block)}
            aria-label={`${block.name}${needs(countOf(block))}`}
            className={cn(
              "flex h-full w-full flex-col items-center gap-1.5 rounded-lg py-2 hover:bg-muted/70",
              FOCUS,
            )}
          >
            <span className="relative">
              <BlockIcon block={block} variant="tile" size="md" />
              <Count count={countOf(block)} />
            </span>
            <span className="line-clamp-2 max-w-full text-center text-[11px] leading-tight text-muted-foreground">
              {block.name}
              {block.kind === "external" && (
                <OpensOutside className="ml-0.5 inline size-2.5 align-baseline" />
              )}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
