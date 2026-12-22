import { Menu } from "@base-ui/react/menu";
import { ArrowLeft, ArrowRight, CircleHelp, Plus, Search, X } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { placeLook, type WorkspaceBlocks } from "./blocks";
import { cn } from "@/lib/utils";
import type { Navigation } from "./navigation";
import { places, type helpPages } from "./places";

const tool =
  "press grid size-7 shrink-0 place-items-center rounded-lg text-icon hover:bg-(--wash-on) hover:text-foreground disabled:opacity-40 [&_svg]:size-4";
export const menuItem =
  "flex min-h-9 items-center gap-2 rounded-lg px-2 py-1 outline-none data-highlighted:bg-(--wash-on) max-sm:min-h-11 [&_svg]:size-4";
export const menuSurface =
  "max-h-(--available-height) w-56 overflow-y-auto rounded-xl border border-hair bg-popover p-1 shadow-(--sh-pop)";
export function TitleBar({
  nav,
  blocks,
  search,
  pages,
}: {
  nav: Navigation;
  blocks: WorkspaceBlocks["blocks"];
  search: () => void;
  /** The pages of Help that are for this person. */
  pages: ReturnType<typeof helpPages>;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const focusTab = useRef(false);
  useLayoutEffect(() => {
    const selected = strip.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
    if (focusTab.current) selected?.focus();
    focusTab.current = false;
    selected?.parentElement?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [nav.active, nav.tabs]);
  function close(id: string) {
    if (nav.tabs.length === 1) return;
    focusTab.current = true;
    nav.close(id);
  }
  return (
    <header
      data-tauri-drag-region="deep"
      className="title-bar hidden h-10 shrink-0 items-center gap-2 pr-(--inset) pl-2.5 sm:flex"
    >
      <div className="flex shrink-0 items-center">
        <button
          className={tool}
          type="button"
          aria-label="Back"
          title="Back"
          disabled={!nav.tab.back.length}
          onClick={() => nav.step("back")}
        >
          <ArrowLeft />
        </button>
        <button
          className={tool}
          type="button"
          aria-label="Forward"
          title="Forward"
          disabled={!nav.tab.forward.length}
          onClick={() => nav.step("forward")}
        >
          <ArrowRight />
        </button>
        <button className={tool} type="button" aria-label="Search" title="Search" onClick={search}>
          <Search />
        </button>
      </div>
      <div
        role="tablist"
        aria-label="Open tabs"
        ref={strip}
        className="flex h-7 min-w-0 gap-0.5 overflow-x-auto [scrollbar-width:none]"
      >
        {nav.tabs.map((tab, index) => {
          const selected = tab.id === nav.active;
          const { icon, title } = placeLook(tab.place, blocks);
          return (
            <div
              key={tab.id}
              className="station-tab group relative flex w-44 min-w-20 items-center rounded-lg border border-transparent pr-1"
            >
              <button
                type="button"
                role="tab"
                title={title}
                id={"tab-" + tab.id}
                aria-controls="sheet"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-lg pl-2.5 text-text-2 hover:text-foreground focus-visible:-outline-offset-2 [&>svg]:size-3.5 [&>svg]:shrink-0 aria-selected:font-medium aria-selected:text-foreground"
                onClick={() => nav.activate(tab.id)}
                onAuxClick={(event) => {
                  if (event.button === 1) close(tab.id);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Delete") return close(tab.id);
                  const count = nav.tabs.length;
                  const target = (
                    {
                      ArrowLeft: (index + count - 1) % count,
                      ArrowRight: (index + 1) % count,
                      Home: 0,
                      End: count - 1,
                    } as Record<string, number>
                  )[event.key];
                  if (target === undefined) return;
                  event.preventDefault();
                  focusTab.current = true;
                  nav.activate(nav.tabs[target]!.id);
                }}
              >
                {icon}
                <span className="truncate">{title}</span>
              </button>
              {nav.tabs.length > 1 && (
                <button
                  type="button"
                  aria-label={"Close " + title}
                  tabIndex={selected ? 0 : -1}
                  className={cn(
                    "grid size-5 shrink-0 place-items-center rounded-sm text-icon hover:bg-(--wash-press) hover:text-foreground",
                    !selected && "opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100",
                  )}
                  onClick={() => close(tab.id)}
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <button
        type="button"
        aria-label="New tab"
        title="New tab"
        className={tool}
        onClick={() => {
          focusTab.current = true;
          nav.go("home", true);
        }}
      >
        <Plus />
      </button>
      <Menu.Root>
        <Menu.Trigger aria-label="Help" title="Help" className={cn(tool, "ml-auto")}>
          <CircleHelp />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="end" sideOffset={8}>
            <Menu.Popup className={menuSurface}>
              <Menu.Group>
                {pages.map((place) => {
                  const { icon: Icon, title } = places[place];
                  return (
                    <Menu.Item key={place} className={menuItem} onClick={() => nav.go(place)}>
                      <Icon aria-hidden />
                      {title}
                    </Menu.Item>
                  );
                })}
              </Menu.Group>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </header>
  );
}
