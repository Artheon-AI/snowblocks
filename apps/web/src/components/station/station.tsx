import { Dialog } from "@base-ui/react/dialog";
import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { Menu, Search } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";
import WorkspaceSwitcher from "@/components/workspace-switcher";
import { managesTeam } from "@/components/team-settings";
import { saveId } from "@/lib/browser-id";

import { AddBlock } from "./add-block";
import { BlockPage, useBlocks, useHeldFocus, type Block } from "./blocks";
import { EditBlock } from "./edit-block";
import { RemoveBlock } from "./remove-block";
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
  /** Whether this page holds something the person typed. */
  holdInput: (holding: boolean) => void;
};
export default function Station({
  client,
  signedOut,
  lastKey,
  actor,
  username,
  sessions,
  team,
  holdInput,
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
  const [sending, setSending] = useState(false);
  const [changing, setChanging] = useState<Block>();
  const [removing, setRemoving] = useState<Block>();
  const [windowName, setWindow] = useState<"search" | "settings" | "drawer" | "add" | "edit">(
    "drawer",
  );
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
  const manages = managesTeam(current.role);
  const add = manages ? () => open("add") : undefined;
  const form = visible && (windowName === "add" || windowName === "edit");
  useEffect(() => {
    if (!form) return;
    holdInput(true);
    return () => holdInput(false);
  }, [form, holdInput]);
  const { keepBlocks } = nav;
  useEffect(() => {
    if (list.blocks && !list.failed) keepBlocks(list.blocks.map((b) => b.block_id));
  });
  // By the time a removal is confirmed they may be on another page.
  const leave = useRef<(id: string) => void>(undefined);
  useLayoutEffect(() => {
    leave.current = (id) => {
      if (id === block) pick("home");
    };
  });
  const sheet = useRef<HTMLDivElement>(null);
  const onFocus = useHeldFocus(sheet);
  const opener = useRef<Element>(null);
  /** Return to the button that opened a window, or to the page once that is gone. */
  const finalFocus = () => (opener.current?.isConnected ? true : sheet.current);
  const manage = (start: (block: Block) => void) => {
    const shown = manages && list.blocks?.find((b) => b.block_id === block);
    if (!shown) return undefined;
    return () => {
      opener.current = document.activeElement;
      start(shown);
    };
  };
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
        document.querySelector('[role="menu"], [role="alertdialog"]') ||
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
          ref={sheet}
          tabIndex={-1}
          onFocus={onFocus}
          role="tabpanel"
          aria-labelledby={"tab-" + nav.active}
          className="flex min-w-0 flex-1 overflow-hidden bg-panel outline-none sm:surface-panel sm:mr-(--inset) sm:mb-(--inset) sm:rounded-panel"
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
              <BlockPage
                key={block}
                id={block}
                list={list}
                home={() => pick("home")}
                edit={manage((shown) => {
                  setChanging(shown);
                  open("edit");
                })}
                remove={manage(setRemoving)}
              />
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
        // A stray click must not throw away what someone typed.
        disablePointerDismissal={form}
        onOpenChange={(value) => {
          if (!value && !sending) close();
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
              {...{ list, close }}
              workspace={current}
              added={(id) => pick(blockPlace(id))}
              pending={sending}
              setPending={setSending}
            />
          ) : windowName === "edit" && changing ? (
            <EditBlock
              {...{ list, close, finalFocus }}
              opened={changing}
              workspace={current}
              pending={sending}
              setPending={setSending}
            />
          ) : windowName === "settings" ? (
            <SettingsWindow {...{ scope, setScope, username, sessions, team, nav, switcher }} />
          ) : (
            <SearchWindow {...{ nav, switcher, settings, close }} />
          )}
        </Dialog.Portal>
      </Dialog.Root>
      <RemoveBlock
        {...{ list, finalFocus }}
        opened={removing}
        workspace={current}
        close={() => setRemoving(undefined)}
        removed={(id) => {
          setRemoving(undefined);
          leave.current?.(id);
        }}
      />
    </main>
  );
}
