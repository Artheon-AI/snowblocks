import { Menu } from "@base-ui/react/menu";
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
  Settings,
  Sun,
  X,
} from "lucide-react";
import { useInstanceHost } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import type { Navigation } from "./navigation";
import { menuItem, menuSurface } from "./title-bar";
import { places } from "./pages";

const tile =
  "press grid size-10 shrink-0 place-items-center rounded-panel text-icon hover:bg-(--wash-on) hover:text-foreground max-sm:size-11 [&_svg]:size-[1.125rem]";
export function Rail({
  nav,
  username,
  pick,
  settings,
  panel,
  close,
}: {
  nav: Navigation;
  username: string;
  pick: Navigation["go"];
  settings: () => void;
  panel?: (panel: "help" | "tabs") => void;
  close: () => void;
}) {
  const instanceHost = useInstanceHost();
  const dark =
    nav.theme === "dark" ||
    (nav.theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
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
      <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto">
        {panel && (
          <>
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
          onClick={settings}
        >
          <Settings />
        </button>
        <Menu.Root>
          <Menu.Trigger aria-label={username + ", account menu"} className={tile}>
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
                  <Menu.Item className={menuItem} onClick={settings}>
                    <Monitor />
                    Manage sessions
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
export function PhoneTabs({ nav, close }: { nav: Navigation; close: () => void }) {
  return (
    <nav aria-label="Open tabs" className="flex-1 overflow-y-auto bg-panel p-2">
      {nav.tabs.map((tab) => {
        const { title, icon: Icon } = places[tab.place];
        return (
          <div key={tab.id} className="flex items-center">
            <button
              type="button"
              aria-current={tab.id === nav.active}
              className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-2 aria-current:bg-(--wash-on)"
              onClick={() => {
                nav.activate(tab.id);
                close();
              }}
            >
              <Icon className="size-4 shrink-0" />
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
