import { BookOpen, Home, Keyboard, Search } from "lucide-react";
import { useRef } from "react";
import type { Navigation } from "./navigation";

export const places = {
  home: { title: "Home", icon: Home, description: "Search this workspace or switch workspaces." },
  help: {
    title: "Getting around",
    icon: BookOpen,
    description: "Help with workspaces, tabs and settings.",
  },
  shortcuts: {
    title: "Keyboard shortcuts",
    icon: Keyboard,
    description: "Use the keyboard to search, navigate and manage tabs.",
  },
};
export function HomePage({
  username,
  name,
  search,
}: {
  username: string;
  name: string;
  search: () => void;
}) {
  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-5 sm:px-8">
        <div className="mx-auto my-auto flex w-full max-w-[36rem] flex-col gap-10 pt-10 pb-[max(12vh,2.5rem)]">
          <div className="flex flex-col items-center gap-8">
            <h2 className="max-w-full text-center text-[calc(var(--fs-display)*0.82)] leading-[1.1] font-(--fw-display) tracking-(--track-display) text-balance wrap-anywhere @xl:text-[length:var(--fs-display)]">
              Welcome back, {username}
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
                ⌘K
              </kbd>
            </button>
          </div>
          <p className="text-center text-text-3">No recent places yet.</p>
        </div>
      </div>
    </div>
  );
}
export function HelpPage({ shortcuts }: { shortcuts: boolean }) {
  return (
    <article className="mx-auto w-full max-w-2xl overflow-y-auto px-5 py-8 sm:px-10">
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
          <p>
            Choose the workspace name to switch workspaces. Each workspace remembers your tabs and
            theme on this device.
          </p>
          <p>
            Search by name to open a page or find a setting. On a phone, open navigation at the top
            left to see Home and your account.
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
export function PageList({ nav, pick }: { nav: Navigation; pick: Navigation["go"] }) {
  return (
    <nav aria-label="Help pages" className="min-w-0 flex-1 overflow-y-auto bg-panel">
      <h2 className="flex h-12 items-center border-b border-hair px-4 text-base font-semibold">
        Help
      </h2>
      <div className="flex flex-col gap-0.5 p-2">
        {(["help", "shortcuts"] as const).map((place) => {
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
