import { Dialog } from "@base-ui/react/dialog";
import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { Menu, Search } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";
import WorkspaceSwitcher from "@/components/workspace-switcher";
import { managesTeam } from "@/components/team-settings";
import { saveId } from "@/lib/browser-id";

import { AddBlock } from "./add-block";
import { BlockPage, useBlocks } from "./blocks";
import { SearchWindow, SettingsWindow, type Scope } from "./windows";
import { Rail, PhoneTabs } from "./rail";
import { TitleBar } from "./title-bar";
import { blockIn, blockPlace, useNavigation } from "./navigation";
import { HomePage, HelpPage, PageList, ResizeHandle } from "./pages";

type Props = Parameters<typeof WorkspaceSwitcher>[0] & {
  client: SnowblocksApiClient;
  signedOut: () => void;
  actor: components["schemas"]["AccountContext"];
  username: string;
  lastKey: string;
  sessions: ReactNode;
  team: ReactNode;
};
export default function Station({
  client,
  signedOut,
  lastKey,
  actor,
  username,
  sessions,
  team,
  ...switcher
}: Props) {
  const { current } = switcher;
  useEffect(
    () => saveId("localStorage", lastKey, current.workspace_id),
    [lastKey, current.workspace_id],
  );
  const nav = useNavigation(actor, current.workspace_id);
  const home = nav.tab.place === "home";
  const block = blockIn(nav.tab.place);
  const help = !home && !block;
  const recheck = switcher.refresh;
  const list = useBlocks({ client, actor, workspace: current, signedOut, recheck });
  const [adding, setAdding] = useState(false);
  const [windowName, setWindow] = useState<"search" | "settings" | "drawer" | "add">("drawer");
  const [visible, setVisible] = useState(false);
  function open(name: typeof windowName) {
    setWindow(name);
    setVisible(true);
  }
  const [panel, setPanel] = useState<"help" | "tabs" | null>(null);
  const [scope, setScope] = useState<Scope>("You");
  const menu = useRef<HTMLButtonElement>(null);
  const pick: typeof nav.go = (place, separate) => {
    setVisible(false);
    nav.go(place, separate);
  };
  function search() {
    open("search");
  }
  function close() {
    setVisible(false);
  }
  function settings(next: Scope = "You") {
    setScope(next);
    open("settings");
    // The role shown there and the controls it allows may have changed.
    switcher.refresh();
  }
  const add = managesTeam(current.role) ? () => open("add") : undefined;
  const rail = { nav, username, pick, settings: () => settings(), list, add, close };
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (nav.theme !== "system") root.dataset.theme = nav.theme;
    return () => {
      delete root.dataset.theme;
    };
  }, [nav.theme]);
  useEffect(() => {
    let prefix = 0;
    function keydown(event: KeyboardEvent) {
      if (
        visible ||
        event.defaultPrevented ||
        event.isComposing ||
        document.querySelector('[role="menu"]') ||
        event.target instanceof HTMLInputElement
      )
        return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        if (key === "k") search();
        else if (key === ",") settings();
        else if (key === "[" || key === "]") nav.step(key === "[" ? "back" : "forward");
        else return;
        event.preventDefault();
      } else if (key === "h" && Date.now() - prefix < 1000) pick("home");
      prefix = key === "g" ? Date.now() : 0;
    }
    const desktop = matchMedia("(min-width:40rem)");
    function resize() {
      if (desktop.matches && windowName === "drawer") close();
    }
    desktop.addEventListener("change", resize);
    window.addEventListener("keydown", keydown);
    return () => {
      desktop.removeEventListener("change", resize);
      window.removeEventListener("keydown", keydown);
    };
  });
  return (
    <main className="flex h-dvh flex-col bg-frame">
      <TitleBar nav={nav} blocks={list.blocks} search={search} />
      <div className="flex min-h-0 flex-1">
        <div className="hidden sm:flex">
          <Rail {...rail} />
        </div>
        <div
          id="sheet"
          role="tabpanel"
          aria-labelledby={"tab-" + nav.active}
          className="flex min-w-0 flex-1 overflow-hidden bg-panel sm:surface-panel sm:mr-(--inset) sm:mb-(--inset) sm:rounded-panel"
        >
          {help && (
            <div className="hidden sm:flex">
              <div className="flex border-r border-hair" style={{ width: nav.width }}>
                <PageList nav={nav} pick={pick} />
              </div>
              <ResizeHandle nav={nav} />
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="flex h-12 shrink-0 items-center gap-2 border-b border-hair px-2 ">
              <button
                ref={menu}
                className="grid size-11 shrink-0 place-items-center rounded-lg sm:hidden"
                type="button"
                aria-label="Open navigation"
                onClick={() => {
                  setPanel(help ? "help" : null);
                  open("drawer");
                }}
              >
                <Menu className="size-4" />
              </button>
              <h1 aria-label={current.name} className="min-w-0">
                <WorkspaceSwitcher {...switcher} />
              </h1>
              <button
                type="button"
                aria-label="Search"
                className="ml-auto grid size-11 shrink-0 place-items-center rounded-lg sm:hidden"
                onClick={search}
              >
                <Search className="size-4" />
              </button>
            </header>
            {nav.unavailable ? (
              <div role="alert" className="m-auto">
                <p>Page unavailable</p>
                <button className="underline" type="button" onClick={() => pick("home")}>
                  Go Home
                </button>
              </div>
            ) : block ? (
              <BlockPage key={block} id={block} list={list} home={() => pick("home")} />
            ) : home ? (
              <HomePage username={username} name={current.name} search={search} />
            ) : (
              <HelpPage shortcuts={nav.tab.place === "shortcuts"} />
            )}
          </div>
        </div>
      </div>
      <Dialog.Root
        open={visible}
        onOpenChange={(value) => {
          if (!value && !adding) close();
        }}
      >
        <Dialog.Portal>
          <Dialog.Backdrop
            className={cn(
              "fixed inset-0 bg-(--scrim)",
              windowName === "drawer" && "backdrop-blur-xs",
            )}
          />
          {windowName === "drawer" ? (
            <Dialog.Popup
              finalFocus={menu}
              className="fixed inset-y-0 left-0 flex max-w-[calc(100vw-2rem)] bg-frame pt-2 shadow-(--sh-pop)"
            >
              <Dialog.Title className="sr-only">Navigation</Dialog.Title>
              <Rail {...rail} panel={setPanel} />
              {panel && (
                <div className="flex w-60 min-w-0">
                  {panel === "help" ? (
                    <PageList nav={nav} pick={pick} />
                  ) : (
                    <PhoneTabs nav={nav} blocks={list.blocks} close={close} />
                  )}
                </div>
              )}
            </Dialog.Popup>
          ) : windowName === "add" ? (
            <AddBlock
              {...{ client, list, signedOut, recheck, close }}
              workspace={current}
              added={(id) => pick(blockPlace(id))}
              pending={adding}
              setPending={setAdding}
            />
          ) : windowName === "settings" ? (
            <SettingsWindow {...{ scope, setScope, username, sessions, team, nav, switcher }} />
          ) : (
            <SearchWindow {...{ nav, switcher, settings, close }} />
          )}
        </Dialog.Portal>
      </Dialog.Root>
    </main>
  );
}
