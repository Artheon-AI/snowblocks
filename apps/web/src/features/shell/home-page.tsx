import { Search } from "lucide-react";
import type { components } from "@snowblocks/api-client";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { modifier } from "@/lib/keys";
import { withArticle } from "@/lib/roles";
import { placeLook } from "./place-look";
import { blockIn } from "@/lib/place";
import type { Navigation } from "@/features/tabs/use-navigation";
import { hostOf, progressNames } from "@/features/blocks/catalog";
import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import { places, type helpPages } from "./places";

type Role = components["schemas"]["Role"];

export function HomePage({
  username,
  name,
  arrived,
  add,
  search,
  recent,
  list,
  pick,
}: {
  username: string;
  name: string;
  /** Whether they joined or created this workspace just now. */
  arrived: boolean;
  /** Missing for people who cannot add blocks. */
  add: (() => void) | undefined;
  search: () => void;
  recent: Navigation["recent"];
  list: WorkspaceBlocks;
  pick: Navigation["go"];
}) {
  return (
    <div className="page-scroll @container min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-5 sm:px-8">
        <div className="mx-auto my-auto flex w-full max-w-[36rem] flex-col gap-10 pt-10 pb-[max(12vh,2.5rem)]">
          <div className="flex flex-col items-center gap-8">
            <h2 className="max-w-full text-center text-[calc(var(--fs-display)*0.82)] leading-[1.1] font-(--fw-display) tracking-(--track-display) text-balance wrap-anywhere @xl:text-[length:var(--fs-display)]">
              {arrived ? `Welcome to ${name}, ${username}` : `Welcome back, ${username}`}
            </h2>
            <button
              type="button"
              onClick={search}
              className="press flex h-13 w-full items-center gap-3 rounded-2xl border border-hair-2 bg-card pr-3.5 pl-4 text-left text-base text-text-3 shadow-(--sh-raise) hover:border-hair-3"
            >
              <Search aria-hidden className="size-[1.125rem] shrink-0 text-icon" />
              <span className="min-w-0 flex-1 truncate">Search {name}</span>
              <kbd
                aria-hidden
                className="rounded-sm border border-hair bg-(--wash) px-1 font-mono text-xs max-sm:hidden"
              >
                {modifier()} K
              </kbd>
            </button>
          </div>
          <Recent {...{ recent, list, pick, add }} />
        </div>
      </div>
    </div>
  );
}
/** What this person opened last here. Each place is described by its own record. */
function Recent({
  recent,
  list,
  pick,
  add,
}: Pick<Parameters<typeof HomePage>[0], "recent" | "list" | "pick" | "add">) {
  const cards = recent.flatMap((place) => {
    const id = blockIn(place);
    if (id === undefined) return [{ place, note: "Help" }];
    if (list.gone(id)) return [];
    const block = list.blocks?.find((b) => b.block_id === id);
    return [
      { place, note: block && (block.progress ? progressNames[block.progress] : hostOf(block)) },
    ];
  });
  if (!cards.length)
    return list.blocks?.length !== 0 ? (
      <p className="text-center text-text-3">No recent places yet.</p>
    ) : (
      <div className="flex flex-col items-center gap-3 text-center text-text-2">
        <p>No apps yet.{!add && " The Owner and Admins add them."}</p>
        {add && (
          <Button variant="outline" className="max-sm:h-11" onClick={add}>
            Add an app
          </Button>
        )}
      </div>
    );
  // A block that is not in the list yet is still on its way, or could not be read.
  const missing = cards.some((card) => card.note === undefined);
  const known = list.failed ? cards.filter((card) => card.note !== undefined) : cards;
  return (
    <section aria-labelledby="recent" className="flex flex-col gap-2">
      <h3 id="recent" className="px-1 text-xs font-medium text-text-3">
        Recently visited
      </h3>
      {missing && !list.failed && (
        <p role="status" className="sr-only">
          Loading recent places…
        </p>
      )}
      {known.length > 0 && (
        <ul className="grid grid-cols-2 gap-2 @xl:grid-cols-3">
          {known.map(({ place, note }) => {
            if (note === undefined)
              return <li key={place} aria-hidden className="skeleton h-22 rounded-xl" />;
            const { title, icon } = placeLook(place, list.blocks);
            return (
              // Two columns on a phone, so four cards.
              <li key={place} className="nth-[n+5]:@max-xl:hidden">
                <button
                  type="button"
                  onClick={(event) => pick(place, event.metaKey || event.ctrlKey)}
                  className="press flex h-22 w-full flex-col justify-between rounded-xl bg-(--wash) p-3 text-left hover:bg-(--wash-on) [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-icon"
                >
                  {icon}
                  <span className="flex w-full min-w-0 flex-col gap-0.5">
                    <span className="truncate font-medium">{title}</span>
                    <span className="truncate text-xs text-text-2">{note}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {missing && list.failed && (
        <div role="alert" className="flex flex-wrap items-center gap-3 px-1 text-text-2">
          <p>Could not load your recent blocks.</p>
          <Button
            variant="outline"
            className="max-sm:h-11"
            disabled={list.checking}
            focusableWhenDisabled
            onClick={list.refresh}
          >
            Retry
          </Button>
        </div>
      )}
    </section>
  );
}
/** What each role is there for, in the words of the settings. */
const abilities: Record<Role, string> = {
  owner:
    "You and the Admins add blocks and invite people. Only you can appoint Admins, hand the workspace over or delete it.",
  admin: "You can add blocks for everyone and invite Editors and Viewers.",
  editor: "You can open every block and arrange your own rail. The Owner and Admins add blocks.",
  viewer: "You can open every block and arrange your own rail. The Owner and Admins add blocks.",
};
export function HelpPage({
  shortcuts,
  workspace: { name, role },
}: {
  shortcuts: boolean;
  workspace: components["schemas"]["Workspace"];
}) {
  return (
    <article className="page-scroll mx-auto w-full max-w-2xl overflow-y-auto px-5 py-8 sm:px-10">
      <h2 className="type-title mb-5 text-xl">
        {shortcuts ? "Keyboard shortcuts" : "Getting around"}
      </h2>
      {shortcuts ? (
        <dl className="divide-y divide-hair">
          {[
            ["Search", "Ctrl / ⌘ K"],
            ["Settings", "Ctrl / ⌘ ,"],
            ["Home", "G then H"],
            ["Back / Forward", "Ctrl / ⌘ [ or ]"],
            ["Switch tabs", "← or → on a tab"],
            ["Close tab", "Delete on a tab"],
            ["Arrange a block or folder", "Shift F10 on it"],
            ["Resize page list", "← or → on its edge"],
            ["Dismiss a window", "Esc"],
          ].map(([label, keys]) => (
            <div key={label} className="flex items-center justify-between gap-4 py-3">
              <dt>{label}</dt>
              <dd className="text-right font-mono text-xs text-text-2">{keys}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className="flex flex-col gap-5 text-base text-text-2">
          <p className="text-foreground wrap-anywhere">
            You are {role === "owner" ? "the Owner of" : `${withArticle(role)} in`} {name}.{" "}
            {abilities[role]}
          </p>
          <p>
            Choose the workspace name to switch workspaces. Each workspace remembers your tabs and
            theme on this device.
          </p>
          <p>
            Search by name to open a block or a page, find a setting or switch workspaces. Home
            keeps the places you opened last on this device. On a phone, open navigation at the top
            left to see Home, your blocks and your account.
          </p>
          <p>
            Choose a block to see where it leads, then open it in your browser. The Owner and Admins
            add, edit and remove blocks for everyone.
          </p>
          <p>
            Arrange your blocks as you like. Drag one to another place, or onto another block to
            make a folder. Move on a block’s page does the same without dragging. Your rail is the
            same on all your devices, and nobody else sees it.
          </p>
          <p>
            Open Settings to review active sessions and sign out a device. The Owner and Admins
            manage members under Workspace.
          </p>
        </div>
      )}
    </article>
  );
}
export function PageList({
  nav,
  pick,
  pages,
}: {
  nav: Navigation;
  pick: Navigation["go"];
  pages: ReturnType<typeof helpPages>;
}) {
  return (
    <nav aria-label="Help pages" className="min-w-0 flex-1 overflow-y-auto bg-panel">
      <h2 className="flex h-12 items-center border-b border-hair px-4 text-base font-semibold">
        Help
      </h2>
      <div className="flex flex-col gap-0.5 p-2">
        {pages.map((place) => {
          const { title, icon: Icon } = places[place];
          return (
            <button
              key={place}
              type="button"
              aria-current={nav.tab.place === place ? "page" : undefined}
              onClick={(event) => pick(place, event.metaKey || event.ctrlKey)}
              className="flex h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-text-2 hover:bg-(--wash-hover) aria-[current=page]:bg-(--wash-on) aria-[current=page]:font-medium aria-[current=page]:text-foreground sm:h-(--row-h)"
            >
              <Icon aria-hidden className="size-4 shrink-0" />
              <span className="truncate">{title}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
export function ResizeHandle({ nav }: { nav: Navigation }) {
  const start = useRef<{ x: number; width: number } | null>(null);
  return (
    <div className="relative w-0">
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the page list"
        aria-valuemin={192}
        aria-valuemax={360}
        aria-valuenow={nav.width}
        tabIndex={0}
        className="absolute inset-y-2 -left-1 z-10 w-2 touch-none cursor-ew-resize after:absolute after:inset-y-0 after:left-[3px] after:w-0.5 after:rounded-full hover:after:bg-hair-3 focus-visible:after:bg-ring"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          start.current = { x: event.clientX, width: nav.width };
        }}
        onPointerMove={(event) => {
          if (start.current) nav.resize(start.current.width + event.clientX - start.current.x);
        }}
        onLostPointerCapture={() => {
          start.current = null;
        }}
        onDoubleClick={() => nav.resize(240)}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") nav.resize(nav.width - 10);
          if (event.key === "ArrowRight") nav.resize(nav.width + 10);
          if (event.key === "Home") nav.resize(192);
          if (event.key === "End") nav.resize(360);
        }}
      />
    </div>
  );
}
