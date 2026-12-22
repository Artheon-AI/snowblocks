import { Menu } from "@base-ui/react/menu";
import { useRef, useSyncExternalStore } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CircleHelp,
  Home,
  Keyboard,
  Monitor,
  Moon,
  PanelsTopLeft,
  Plus,
  RotateCcw,
  Settings,
  Sun,
  X,
} from "lucide-react";
import { useInstanceHost } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import type { Arrange } from "./arrange";
import { placeLook, type WorkspaceBlocks } from "./blocks";
import type { Navigation } from "./navigation";
import { RailBlocks, tile } from "./rail-blocks";
import { menuItem, menuSurface } from "./title-bar";

const darkSystem = matchMedia("(prefers-color-scheme: dark)");
function onSystemTheme(changed: () => void) {
  darkSystem.addEventListener("change", changed);
  return () => darkSystem.removeEventListener("change", changed);
}
export function Rail({
  nav,
  username,
  pick,
  settings,
  list,
  arrange,
  add,
  panel,
  close,
}: {
  nav: Navigation;
  username: string;
  pick: Navigation["go"];
  /** Give the control to return to when it is not the one in use. */
  settings: (opener: Element | null) => void;
  list: WorkspaceBlocks;
  arrange: Arrange;
  /** Missing for people who cannot add blocks. */
  add: (() => void) | undefined;
  panel?: (panel: "help" | "tabs") => void;
  close: () => void;
}) {
  const instanceHost = useInstanceHost();
  const systemIsDark = useSyncExternalStore(onSystemTheme, () => darkSystem.matches);
  const dark = nav.theme === "dark" || (nav.theme === "system" && systemIsDark);
  const account = useRef<HTMLButtonElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  return (
    <nav
      aria-label="Workspace navigation"
      className="flex w-18 shrink-0 flex-col items-center gap-2 pt-[5px] pb-2"
    >
      <button
        type="button"
        aria-label="Home"
        title="Home"
        aria-current={nav.tab.place === "home" ? "page" : undefined}
        onClick={(event) => pick("home", event.metaKey || event.ctrlKey)}
        className={cn(
          tile,
          "relative aria-[current=page]:bg-(--wash-press) aria-[current=page]:text-foreground aria-[current=page]:before:absolute aria-[current=page]:before:-left-[13px] aria-[current=page]:before:h-5 aria-[current=page]:before:w-[3px] aria-[current=page]:before:rounded-full aria-[current=page]:before:bg-foreground",
        )}
      >
        <Home />
      </button>
      <div
        ref={scroller}
        className="relative flex w-full min-h-0 flex-1 flex-col items-center gap-2 overflow-x-hidden overflow-y-auto py-1"
      >
        <RailBlocks {...{ nav, pick, list, arrange, add, scroller }} />
        {panel && (
          <>
            {(add || !!list.blocks?.length) && (
              <span aria-hidden className="h-px w-7 shrink-0 bg-hair-2" />
            )}
            <button className={tile} type="button" aria-label="Help" onClick={() => panel("help")}>
              <CircleHelp />
            </button>
            <button
              className={tile}
              type="button"
              aria-label="Open tabs"
              onClick={() => panel("tabs")}
            >
              <PanelsTopLeft />
            </button>
            <button
              className={tile}
              type="button"
              aria-label="New tab"
              onClick={() => pick("home", true)}
            >
              <Plus />
            </button>
            <button
              className={cn(tile, "disabled:opacity-40")}
              type="button"
              aria-label="Back"
              disabled={!nav.tab.back.length}
              onClick={() => {
                nav.step("back");
                close();
              }}
            >
              <ArrowLeft />
            </button>
            <button
              className={cn(tile, "disabled:opacity-40")}
              type="button"
              aria-label="Forward"
              disabled={!nav.tab.forward.length}
              onClick={() => {
                nav.step("forward");
                close();
              }}
            >
              <ArrowRight />
            </button>
          </>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-center gap-0.5">
        <span aria-hidden className="mb-1 h-px w-7 bg-hair-2" />
        <button
          type="button"
          title="Settings"
          aria-label="Settings"
          className={tile}
          onClick={(event) => settings(event.currentTarget)}
        >
          <Settings />
        </button>
        <Menu.Root>
          <Menu.Trigger ref={account} aria-label={username + ", account menu"} className={tile}>
            <span className="relative grid size-7 place-items-center rounded-full bg-(--wash-press) text-xs font-semibold text-foreground uppercase">
              {Array.from(username)[0]}
              <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-frame bg-mark-green" />
            </span>
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner align="end" side="right" sideOffset={8}>
              <Menu.Popup className={menuSurface}>
                <Menu.Group>
                  <Menu.GroupLabel className="flex flex-col border-b border-hair px-2 py-2">
                    <strong className="truncate">{username}</strong>
                    <span className="truncate text-xs text-text-2">{instanceHost}</span>
                  </Menu.GroupLabel>
                  <Menu.Item className={menuItem} onClick={() => pick("shortcuts")}>
                    <Keyboard />
                    Keyboard shortcuts
                  </Menu.Item>
                  <Menu.Item
                    className={menuItem}
                    onClick={() => nav.setTheme(dark ? "light" : "dark")}
                  >
                    {dark ? <Sun /> : <Moon />}
                    {dark ? "Light theme" : "Dark theme"}
                  </Menu.Item>
                  <Menu.Item className={menuItem} onClick={() => settings(account.current)}>
                    <Monitor />
                    Manage sessions
                  </Menu.Item>
                  <Menu.Item
                    className={cn(menuItem, "data-disabled:opacity-45")}
                    disabled={!arrange.reset}
                    onClick={() => arrange.reset?.(account.current)}
                  >
                    <RotateCcw />
                    Reset your rail…
                  </Menu.Item>
                </Menu.Group>
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      </div>
    </nav>
  );
}
export function PhoneTabs({
  nav,
  blocks,
  close,
}: {
  nav: Navigation;
  blocks: WorkspaceBlocks["blocks"];
  close: () => void;
}) {
  return (
    <nav aria-label="Open tabs" className="flex-1 overflow-y-auto bg-panel p-2">
      {nav.tabs.map((tab) => {
        const { title, icon } = placeLook(tab.place, blocks);
        return (
          <div key={tab.id} className="flex items-center">
            <button
              type="button"
              aria-current={tab.id === nav.active}
              className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 aria-current:bg-(--wash-on) [&>svg]:size-4 [&>svg]:shrink-0"
              onClick={() => {
                nav.activate(tab.id);
                close();
              }}
            >
              {icon}
              <span className="truncate">{title}</span>
            </button>
            {nav.tabs.length > 1 && (
              <button
                type="button"
                className={tile}
                aria-label={"Close " + title}
                onClick={() => nav.close(tab.id)}
              >
                <X />
              </button>
            )}
          </div>
        );
      })}
    </nav>
  );
}
