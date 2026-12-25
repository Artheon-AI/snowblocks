// PROTOTYPE ONLY. Home: a place of its own, the way direct messages are in Discord. It has no
// page list. Its header is the workspace's name and opens the workspace switcher, and the page
// stays quiet because an agent is going to live here later: a greeting, search and what you opened
// last. The blocks are not repeated here, since the rail beside it lists them all. It is a single
// quiet column and never a dashboard; search stands where the agent's composer goes.
import { Search } from "lucide-react";

import type { Block } from "../data";
import { openOverlay, openSearch, useBlocks, useManages, useWorkspace } from "../nav";
import { ShellHeader } from "../shared/content";
import { BlockIcon } from "../shared/identity";
import { useProto } from "../state";
import { Button } from "../ui/button";
import { Keys } from "../ui/kbd";
import { jump, RECENTS, type Recent } from "./home-data";
import { useStart } from "./start-model";

export default function HomePage() {
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  const manages = useManages();
  const { workspace, instance } = useWorkspace();
  // The checklist is still there, so they created this workspace just now.
  const start = useStart();
  const arrived = start.showing && !start.reopened;
  const { username } = instance.account;

  const blockOf = (id: string) => blocks.find((block) => block.id === id);
  const recents = (RECENTS[ws] ?? []).filter((item) => blockOf(item.block));

  return (
    <>
      <ShellHeader />
      <div className="@container min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-5 sm:px-8">
          {/* The page hangs a little above the centre: the space under it is the larger one. */}
          <div className="page-in mx-auto my-auto flex w-full max-w-[36rem] flex-col gap-10 pt-10 pb-[max(12vh,2.5rem)]">
            <div className="flex flex-col items-center gap-8">
              <h2 className="type-display max-w-full text-center text-[calc(var(--fs-display)*0.82)] leading-[1.1] text-balance wrap-anywhere @xl:text-[length:var(--fs-display)]">
                {arrived
                  ? `Welcome to ${workspace.name}, ${username}`
                  : `Welcome back, ${username}`}
              </h2>
              <SearchField />
            </div>
            {recents.length > 0 ? (
              <Recents recents={recents.slice(0, 6)} blockOf={blockOf} />
            ) : blocks.length > 0 ? (
              <p className="text-center text-text-3">No recent places yet.</p>
            ) : (
              <div className="flex flex-col items-center gap-3 text-center text-text-2">
                <p>
                  {manages
                    ? "Nothing on the rail yet."
                    : "Nothing here for everyone yet. The Owner and Admins add that."}
                </p>
                <Button variant="outline" onClick={() => openOverlay("add")}>
                  {manages ? "Add a block" : "Add an app for yourself"}
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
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
      className="press flex h-13 w-full items-center gap-3 rounded-2xl border border-hair-2 bg-card pr-3.5 pl-4 text-left text-base text-text-3 shadow-(--sh-raise) hover:border-hair-3"
    >
      <Search className="size-[1.125rem] shrink-0 text-icon" />
      <span className="min-w-0 flex-1 truncate">Search {workspace.name}</span>
      <span aria-hidden className="flex max-sm:hidden">
        <Keys keys={["⌘", "K"]} />
      </span>
    </button>
  );
}

// ---------------------------------------------------------------- recently visited

type RecentProps = { recents: Recent[]; blockOf: (id: string) => Block | undefined };

/** Six small cards: the block's icon, what it is, and when you were there. */
function Recents({ recents, blockOf }: RecentProps) {
  return (
    <section aria-label="Recently visited" className="flex flex-col gap-2">
      <h3 className="px-1 text-xs font-medium text-text-3">Recently visited</h3>
      <ul className="grid grid-cols-2 gap-2 @xl:grid-cols-3">
        {recents.map((item) => {
          const block = blockOf(item.block);
          return (
            // A phone has two columns, so it shows four cards.
            <li key={`${item.block} ${item.title}`} className="nth-[n+5]:@max-xl:hidden">
              <button
                type="button"
                onClick={() => jump(item.jump)}
                // Quiet wells, not cards: only the search field above is raised.
                className="press flex h-22 w-full flex-col justify-between rounded-xl bg-(--wash) p-3 text-left hover:bg-(--wash-on)"
              >
                {block && <BlockIcon block={block} variant="tile" size="sm" />}
                <span className="flex w-full min-w-0 flex-col gap-0.5">
                  <span className="truncate font-medium">{item.title}</span>
                  <span className="truncate text-xs text-text-2">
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
