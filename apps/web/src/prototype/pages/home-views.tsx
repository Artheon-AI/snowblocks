// PROTOTYPE ONLY. Home's one view: Notion's greeting and recents, with the workspace's blocks as
// small icons under them. An agent is going to live on this page later, so it is a single quiet
// column and never a dashboard. Each part is a tweak of its own ("home-hello", "home-line",
// "home-search", "home-recents", "home-blocks", "home-place"), so the page can be walked from
// Notion's Home to Google's search page without a second view.
import { Search } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { AGENT, type Block } from "../data";
import {
  openBlock,
  openSearch,
  openSettings,
  useBlocks,
  useInbox,
  useOnline,
  useWorkspace,
} from "../nav";
import { BlockIcon, OpensOutside, WorkspaceAvatar } from "../shared/identity";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
import { Kbd } from "../ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { RECENTS, type Recent } from "./home-data";
import { DATE, jump } from "./home-parts";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function HomeView() {
  const hello = useTweak("home-hello");
  const line = useTweak("home-line");
  const search = useTweak("home-search") === "on";
  const recentsForm = useTweak("home-recents");
  const blocksForm = useTweak("home-blocks");
  const middle = useTweak("home-place") === "middle";
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();

  const blockOf = (id: string) => blocks.find((block) => block.id === id);
  const recents =
    recentsForm === "off" ? [] : (RECENTS[ws] ?? []).filter((item) => blockOf(item.block));
  // With nothing listed above them the blocks are the page, so they sit centred, as on Google's.
  const centred = recents.length === 0;
  const head = hello !== "none" || line !== "none";

  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto">
      <div
        className={cn(
          "mx-auto flex min-h-full w-full max-w-3xl flex-col gap-9 px-5 pt-12 pb-10 sm:px-8",
          middle && "justify-center pt-8 pb-[max(16vh,2.5rem)]",
        )}
      >
        {(head || search) && (
          <div className="flex flex-col items-center gap-6">
            {head && (
              <header className="flex flex-col items-center gap-2 text-center">
                <Hello form={hello} />
                <Line form={line} />
              </header>
            )}
            {search && <SearchField />}
          </div>
        )}
        {recents.length > 0 && (
          <section className="flex flex-col gap-1.5">
            <Label>Recently visited</Label>
            {recentsForm === "rows" ? (
              <RecentRows recents={recents.slice(0, 5)} blockOf={blockOf} />
            ) : (
              <RecentCards recents={recents.slice(0, 6)} blockOf={blockOf} />
            )}
          </section>
        )}
        {blocksForm !== "off" && (
          <section className={cn("flex flex-col gap-1.5", centred && "items-center")}>
            {!centred && <Label>Blocks</Label>}
            <Blocks form={blocksForm} centred={centred} />
          </section>
        )}
      </div>
    </div>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <h3 className="px-1 text-xs font-medium text-muted-foreground">{children}</h3>;
}

// ---------------------------------------------------------------- the top of the page

function Hello({ form }: { form: string }) {
  const { workspace, instance } = useWorkspace();
  if (form === "none") return null;
  if (form === "mark") {
    return (
      <div className="flex flex-col items-center gap-3">
        <WorkspaceAvatar
          workspace={workspace}
          size="lg"
          className="size-12 rounded-2xl text-base"
        />
        <h2 className="text-2xl font-semibold tracking-tight">{workspace.name}</h2>
      </div>
    );
  }
  const first = instance.account.name.split(" ")[0] ?? instance.account.name;
  return <h2 className="text-2xl font-semibold tracking-tight">Good morning, {first}</h2>;
}

function Line({ form }: { form: string }) {
  const online = useOnline();
  if (form === "date") return <p className="text-sm text-muted-foreground">{DATE}</p>;
  if (form === "agent") {
    return (
      <button
        type="button"
        onClick={() => openSettings("you/agents")}
        className={cn(
          "flex items-center gap-2 rounded-full px-2.5 py-1 text-sm text-muted-foreground hover:bg-muted/70 hover:text-foreground",
          FOCUS,
        )}
      >
        <span
          aria-hidden
          className={cn("size-1.5 rounded-full", online ? "bg-success" : "bg-muted-foreground/50")}
        />
        {online ? `${AGENT.name} is connected, active ${AGENT.lastSeen}` : "You are offline"}
      </button>
    );
  }
  if (form === "keys") {
    return (
      <p className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-sm text-muted-foreground">
        <Kbd>⌘K</Kbd> goes anywhere,
        <span className="flex items-center gap-1">
          <Kbd>G</Kbd>
          <Kbd>I</Kbd>
        </span>
        opens the Inbox
      </p>
    );
  }
  return null;
}

/**
 * Google's field, in the place the agent's composer takes later. It keeps no results of its own:
 * the first character you type opens ⌘K with it.
 */
function SearchField() {
  const { workspace } = useWorkspace();
  const asking = useTweak("palette-ask") === "row";
  const [text, setText] = useState("");
  const label = asking
    ? `Search ${workspace.name} or ask ${AGENT.name}`
    : `Search ${workspace.name}`;
  return (
    <label
      className={cn(
        "flex h-12 w-full max-w-xl cursor-text items-center gap-3 rounded-full border bg-background pr-3 pl-4 shadow-xs transition-shadow",
        "hover:shadow-sm focus-within:border-foreground/25 focus-within:shadow-sm",
      )}
    >
      <Search className="size-4 shrink-0 text-muted-foreground" />
      <input
        type="text"
        value={text}
        aria-label={label}
        placeholder={label}
        onChange={(event) => {
          const typed = event.target.value;
          if (typed.trim() === "") return setText(typed);
          setText("");
          event.target.blur();
          openSearch(typed);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") openSearch();
        }}
        className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground"
      />
      <Kbd className="max-sm:hidden">⌘K</Kbd>
    </label>
  );
}

// ---------------------------------------------------------------- recently visited

type RecentProps = { recents: Recent[]; blockOf: (id: string) => Block | undefined };

/** Notion's cards: the block's icon, what it is, and when you were there. */
function RecentCards({ recents, blockOf }: RecentProps) {
  return (
    <ul className="grid grid-cols-2 gap-2 @xl:grid-cols-3">
      {recents.map((item) => {
        const block = blockOf(item.block);
        return (
          // A phone shows four, so the blocks under them stay on the first screen.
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
  );
}

function RecentRows({ recents, blockOf }: RecentProps) {
  return (
    <ul className="flex flex-col">
      {recents.map((item) => {
        const block = blockOf(item.block);
        return (
          <li key={`${item.block} ${item.title}`}>
            <button
              type="button"
              onClick={() => jump(item.jump)}
              className={cn(
                "flex min-h-10 w-full min-w-0 items-center gap-3 rounded-lg px-1 py-1.5 text-left text-sm hover:bg-muted/70",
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

function Count({ count, className }: { count: number; className?: string }) {
  if (count === 0) return null;
  return (
    <span
      className={cn(
        "grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums",
        className,
      )}
    >
      {count}
    </span>
  );
}

function needs(count: number): string {
  return count === 0 ? "" : `, ${String(count)} ${count === 1 ? "needs" : "need"} you`;
}

function Blocks({ form, centred }: { form: string; centred: boolean }) {
  const blocks = useBlocks();
  const countOf = useCounts();

  if (form === "chips") {
    return (
      <ul className={cn("flex flex-wrap gap-1.5", centred && "justify-center")}>
        {blocks.map((block) => (
          <li key={block.id}>
            <button
              type="button"
              data-home-block={block.id}
              onClick={() => openBlock(block)}
              aria-label={`${block.name}${needs(countOf(block))}`}
              className={cn(
                "flex h-8 items-center gap-2 rounded-full border pr-3 pl-2.5 text-[13px] hover:bg-muted/70",
                FOCUS,
              )}
            >
              <BlockIcon block={block} className="text-muted-foreground" />
              {block.name}
              {block.kind === "external" && <OpensOutside />}
              <Count count={countOf(block)} className="-mr-1" />
            </button>
          </li>
        ))}
      </ul>
    );
  }

  if (form === "icons") {
    return (
      <ul className={cn("flex flex-wrap gap-2 px-1", centred && "justify-center")}>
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
                    <Count
                      count={countOf(block)}
                      className="absolute -right-1.5 -bottom-1.5 ring-2 ring-background"
                    />
                  </button>
                }
              />
              <TooltipContent side="bottom">{block.name}</TooltipContent>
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
        <li key={block.id} className="w-1/5 @md:w-[5.25rem]">
          <button
            type="button"
            data-home-block={block.id}
            onClick={() => openBlock(block)}
            aria-label={`${block.name}${needs(countOf(block))}`}
            className={cn(
              "flex h-full w-full flex-col items-center gap-1.5 rounded-lg py-2 hover:bg-muted/70 @md:px-1",
              FOCUS,
            )}
          >
            <span className="relative">
              <BlockIcon block={block} variant="tile" size="md" />
              <Count
                count={countOf(block)}
                className="absolute -right-1.5 -bottom-1.5 ring-2 ring-background"
              />
            </span>
            <span className="line-clamp-2 max-w-full text-center text-[11px] leading-tight text-muted-foreground @md:text-xs">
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
