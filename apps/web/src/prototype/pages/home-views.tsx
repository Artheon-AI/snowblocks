// PROTOTYPE ONLY. Home's one view: a greeting, search and what you opened last, in the middle of
// the page. An agent is going to live on this page later, so it is a single quiet column and
// never a dashboard; search stands where the agent's composer goes. The blocks are not repeated
// here: the rail beside it lists them all.
import { Search } from "lucide-react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import { openSearch, useBlocks, useWorkspace } from "../nav";
import { BlockIcon } from "../shared/identity";
import { useProto } from "../state";
import { Kbd } from "../ui/kbd";
import { RECENTS, type Recent } from "./home-data";
import { jump } from "./home-parts";

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function HomeView() {
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  const { instance } = useWorkspace();

  const blockOf = (id: string) => blocks.find((block) => block.id === id);
  const recents = (RECENTS[ws] ?? []).filter((item) => blockOf(item.block));
  const first = instance.account.name.split(" ")[0] ?? instance.account.name;

  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-5 sm:px-8">
        {/* The page hangs a little above the centre: the space under it is the larger one. */}
        <div className="page-in mx-auto my-auto flex w-full max-w-[36rem] flex-col gap-10 pt-10 pb-[max(12vh,2.5rem)]">
          <div className="flex flex-col items-center gap-8">
            {/* The same line on every visit: nothing to get wrong at three in the morning. */}
            <h2 className="type-display text-center text-[calc(var(--fs-display)*0.82)] leading-[1.1] text-balance @xl:text-[length:var(--fs-display)]">
              Welcome back, {first}
            </h2>
            <SearchField />
          </div>
          {recents.length > 0 && <Recents recents={recents.slice(0, 6)} blockOf={blockOf} />}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- search

/**
 * A field that keeps no results of its own: a click opens the same search window as ⌘K. It is
 * the one raised thing on the page, because the agent's composer is going to stand here.
 */
function SearchField() {
  const { workspace } = useWorkspace();
  return (
    <button
      type="button"
      data-home-search
      onClick={() => openSearch()}
      className={cn(
        "press flex h-13 w-full items-center gap-3 rounded-2xl border border-hair-2 bg-card pr-3.5 pl-4 text-left text-base text-faint shadow-(--sh-raise) hover:border-hair-3",
        FOCUS,
      )}
    >
      <Search className="size-[1.125rem] shrink-0 text-icon" />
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
      <h3 className="px-1 text-xs font-medium text-faint">Recently visited</h3>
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
                  // Quiet wells, not cards: only the search field above is raised.
                  "press flex h-full w-full flex-col gap-3.5 rounded-xl bg-(--wash) p-3 text-left hover:bg-(--wash-on)",
                  FOCUS,
                )}
              >
                {block && <BlockIcon block={block} variant="tile" size="sm" />}
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-sm font-medium">{item.title}</span>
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
