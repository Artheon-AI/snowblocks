import { Menu } from "@base-ui/react/menu";
import { useId, useRef, useSyncExternalStore } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CircleHelp,
  Ellipsis,
  Home,
  Keyboard,
  Monitor,
  Moon,
  PanelsTopLeft,
  Plus,
  RotateCw,
  Settings,
  Sun,
  TriangleAlert,
  X,
} from "lucide-react";
import { useInstanceHost } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import {
  BlockMark,
  hostOf,
  OpensOutside,
  placeLook,
  progressNames,
  type WorkspaceBlocks,
} from "./blocks";
import { blockPlace, type Navigation } from "./navigation";
import { menuItem, menuSurface } from "./title-bar";

const darkSystem = matchMedia("(prefers-color-scheme: dark)");
function onSystemTheme(changed: () => void) {
  darkSystem.addEventListener("change", changed);
  return () => darkSystem.removeEventListener("change", changed);
}
const tile =
  "press grid size-10 shrink-0 place-items-center rounded-panel text-icon hover:bg-(--wash-on) hover:text-foreground max-sm:size-11 [&_svg]:size-[1.125rem]";
export function Rail({
  nav,
  username,
  pick,
  settings,
  list,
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
  /** Missing for people who cannot add blocks. */
  add: (() => void) | undefined;
  panel?: (panel: "help" | "tabs") => void;
  close: () => void;
}) {
  const instanceHost = useInstanceHost();
  const systemIsDark = useSyncExternalStore(onSystemTheme, () => darkSystem.matches);
  const dark = nav.theme === "dark" || (nav.theme === "system" && systemIsDark);
  const account = useRef<HTMLButtonElement>(null);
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
      <div className="flex w-full min-h-0 flex-1 flex-col items-center gap-2 overflow-x-hidden overflow-y-auto py-1">
        <BlockTiles {...{ nav, pick, list, add }} />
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
                </Menu.Group>
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      </div>
    </nav>
  );
}
function BlockTiles({
  nav,
  pick,
  list,
  add,
}: {
  nav: Navigation;
  pick: Navigation["go"];
  list: WorkspaceBlocks;
  add: (() => void) | undefined;
}) {
  const { blocks, failed, checking, refresh } = list;
  const progressId = useId();
  return (
    <>
      {!blocks && !failed && (
        <>
          <p role="status" className="sr-only">
            Loading blocks…
          </p>
          {[0, 1, 2].map((index) => (
            <span
              key={index}
              aria-hidden
              className="skeleton size-10 shrink-0 rounded-panel max-sm:size-11"
            />
          ))}
        </>
      )}
      {blocks?.map((block) => {
        const place = blockPlace(block.block_id);
        const open = nav.tab.place === place;
        const progress = block.progress && progressNames[block.progress];
        return (
          <button
            key={block.block_id}
            type="button"
            title={[block.name, hostOf(block), progress].filter(Boolean).join(", ")}
            aria-label={`${block.name}, opens ${hostOf(block)} outside Snowblocks`}
            aria-describedby={progress && progressId + block.block_id}
            aria-current={open ? "page" : undefined}
            onClick={(event) => pick(place, event.metaKey || event.ctrlKey)}
            className="press group relative grid w-full shrink-0 place-items-center outline-none before:absolute before:left-[3px] before:w-[3px] before:rounded-full before:bg-foreground aria-[current=page]:before:h-5"
          >
            <BlockMark
              block={block}
              className="tile-rail size-10 rounded-panel text-base group-focus-visible:outline-2 group-focus-visible:outline-offset-2 max-sm:size-11 [&_svg]:size-[1.125rem]"
            />
            <span className="absolute -top-1 right-3 grid size-4 place-items-center rounded-full bg-frame text-icon max-sm:right-2.5">
              <OpensOutside className="size-3" />
            </span>
            {progress && (
              <span className="absolute right-3 -bottom-1 grid size-4 place-items-center rounded-full bg-frame text-foreground max-sm:right-2.5 [&_svg]:size-3">
                {block.progress === "saving" ? <Ellipsis /> : <TriangleAlert />}
                <span id={progressId + block.block_id} hidden>
                  {progress}
                </span>
              </span>
            )}
          </button>
        );
      })}
      {failed && (
        <button
          type="button"
          title="Could not check blocks. Retry"
          aria-label="Could not check blocks. Retry"
          disabled={checking}
          className={cn(tile, "disabled:opacity-40")}
          onClick={refresh}
        >
          <RotateCw />
        </button>
      )}
      {add && blocks && (
        <button
          type="button"
          title="Add a block"
          aria-label="Add a block"
          onClick={add}
          className={cn(
            tile,
            blocks.length
              ? "border border-dashed border-hair-3 hover:border-solid"
              : "bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground",
          )}
        >
          <Plus />
        </button>
      )}
    </>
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
