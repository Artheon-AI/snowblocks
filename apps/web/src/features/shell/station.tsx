import { Dialog } from "@base-ui/react/dialog";
import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useLocation } from "@tanstack/react-router";
import { Menu, Search } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import { cn } from "@/lib/utils";
import WorkspaceSwitcher from "@/features/workspace/workspace-switcher";
import { useTheme } from "@/lib/theme";
import { Button } from "@/components/ui/button";
import { AlertDialog } from "@/components/ui/alert-dialog";
import { saveId } from "@/lib/browser-id";
import { continueHere, focusClicked, useHeldFocus } from "@/lib/focus";
import { useOpenForm } from "@/sync/unsaved";
import { Centred } from "@/components/centred";
import { MoveMenu } from "@/features/rail/move-menu";
import { blockIn, blockPlace } from "@/lib/place";
import type { TeamProps } from "@/features/team/types";
import { managesTeam } from "@/lib/roles";
import type { Block } from "@/sync/types";

import { AddBlock } from "@/features/blocks/add-block";
import {
  arrangeWith,
  FolderSettings,
  ResetRail,
  whereabouts,
  type Arrange,
} from "@/features/rail/arrange";
import { OwnerNotice } from "./owner-notice";
import { foldersIn } from "@/sync/layout";
import type { Reopened } from "@/sync/reopen";
import { EditBlock } from "@/features/blocks/edit-block";
import { RemoveBlock } from "@/features/blocks/remove-block";
import { InviteWindow, SearchWindow, SettingsWindow, type Scope } from "./search-window";
import { Rail, PhoneTabs } from "@/features/rail/rail";
import { TitleBar } from "./title-bar";
import { UnsavedEdits } from "@/features/blocks/unsaved-edits";
import { inForm } from "@/sync/edits";
import type { Edit } from "@/sync/work";
import { useNavigation } from "@/features/tabs/use-navigation";
import { BlockPage } from "@/features/blocks/block-page";
import { useBlocks } from "@/features/blocks/use-blocks";
import { helpPages } from "./places";
import { StartPage, StartTile } from "./start";
import { HomePage, HelpPage, PageList, ResizeHandle } from "./home-page";

type Props = Parameters<typeof WorkspaceSwitcher>[0] & {
  client: SnowblocksApiClient;
  device: RefObject<Reopened>;
  signedOut: () => void;
  actor: components["schemas"]["AccountContext"];
  username: string;
  lastKey: string;
  sessions: ReactNode;
  accounts: ReactNode;
  team: ReactNode;
  /** The instance no longer lets this membership read the workspace. */
  denied: () => void;
  /** The instance answered this membership. */
  reached: () => void;
  /** Access could not be checked again since this workspace was opened. */
  unchecked: boolean;
};
export default function Station({
  client,
  device,
  signedOut,
  lastKey,
  actor,
  username,
  sessions,
  accounts,
  team,
  denied,
  reached,
  unchecked,
  ...switcher
}: Props) {
  const { current } = switcher;
  useEffect(
    () => saveId("localStorage", lastKey, current.workspace_id),
    [lastKey, current.workspace_id],
  );
  const recheck = switcher.refresh;
  const list = useBlocks({
    ...{ client, actor, workspace: current, device },
    ...{ signedOut, recheck, denied, reached },
  });
  const [recent] = useState(() => device.current.recent);
  const nav = useNavigation(actor, current, list, recent);
  const home = nav.tab.place === "home";
  const block = blockIn(nav.tab.place);
  const starting = nav.tab.place === "start";
  const help = !home && !block && !starting;
  // Said once. The address stands for a tab from then on, and a reload is another visit.
  const state = useLocation({ select: (next) => next.state });
  const [arrived] = useState(!!state.arrived);
  const [sending, setSending] = useState(false);
  /** The block being edited or removed, as it was when the person asked. */
  const [target, setTarget] = useState<Block>();
  /** The edit in the form. It is gone from the list once it is saved. */
  const [editing, setEditing] = useState<string>();
  const [windowName, setWindow] = useState<
    "search" | "settings" | "drawer" | "add" | "invite" | "edit" | "remove" | "folder" | "reset"
  >("drawer");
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
    openedBy(document.activeElement);
    open("search");
    // Access to the other workspaces it lists may have changed.
    switcher.refresh();
  }
  /** The edit that the form is about. Its notice would say the same beside it. */
  const reviewed = visible && windowName === "edit" ? inForm(list.edits, editing) : undefined;
  function close() {
    setVisible(false);
    // Whoever closes the form after reading that it was refused gives it up. An
    // edit that is still on its way goes on.
    if (reviewed?.state === "refused") list.discard(reviewed.id);
  }
  /** Note what to return to. A window opened from another one replaces it. */
  function openedBy(control: Element | null) {
    if (!visible) opener.current = control;
    // On a phone the button is in the drawer, which goes away.
    else if (windowName === "drawer") opener.current = menu.current;
  }
  function settings(next: Scope = "You", control = document.activeElement) {
    openedBy(control);
    setScope(next);
    open("settings");
    // The role shown there and the controls it allows may have changed.
    switcher.refresh();
  }
  const manages = managesTeam(current.role);
  const pages = helpPages(current.role);
  const people: TeamProps = { client, actor, workspace: current, signedOut, recheck };
  const offered = current.role === "owner" && nav.start !== "over";
  if (visible && windowName === "invite" && !manages) setVisible(false);
  /** Whose settings are open. */
  const [folderId, setFolderId] = useState<string>();
  const folder = foldersIn(list.rail ?? []).find((f) => f.folder_id === folderId);
  if (visible && windowName === "folder" && !folder) setVisible(false);
  /** Where this person put something last. It is only said while that is so. */
  const [placed, setPlaced] = useState<{
    id: string;
    words: string | undefined;
  }>();
  const { isFlat, ...arranging } = arrangeWith(list, nav, (id, words) => setPlaced({ id, words }));
  const isThere =
    placed && whereabouts(arranging.rail, list.blocks ?? [], placed.id) === placed.words;
  const arrange: Arrange = {
    ...arranging,
    settings(id, opener = document.activeElement) {
      openedBy(opener);
      setFolderId(id);
      open("folder");
    },
    reset: isFlat
      ? undefined
      : (opener = document.activeElement) => {
          openedBy(opener);
          open("reset");
        },
  };
  const removing = visible && windowName === "remove";
  const resetting = visible && windowName === "reset";
  const asking = removing || resetting;
  // Nobody removes a name or an address that may not exist.
  const live = list.saved?.find((b) => b.block_id === target?.block_id);
  // Once the block is gone, by whoever, nothing is left to ask. This is for good.
  if (removing && !sending && list.blocks && !live) setVisible(false);
  const form = asking || (visible && ["add", "invite", "edit", "folder"].includes(windowName));
  useOpenForm(form || (visible && windowName === "settings"));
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
  /**
   * Return to the button that opened a window, or to the page once that is gone.
   * Someone quick may already be using another control, which then keeps the keyboard.
   */
  const finalFocus = () => {
    const now = document.activeElement;
    if (now && now !== document.body && !now.closest('[role="dialog"], [role="alertdialog"]'))
      return false;
    const from = opener.current;
    return from instanceof HTMLElement && from.isConnected && from !== document.body
      ? from
      : sheet.current;
  };
  const add = manages
    ? () => {
        openedBy(document.activeElement);
        open("add");
      }
    : undefined;
  const manage = (name: "edit" | "remove") => {
    const blocks = name === "remove" ? list.saved : list.blocks;
    const found = manages && blocks?.find((b) => b.block_id === block);
    if (!found) return undefined;
    return () => {
      opener.current = document.activeElement;
      setTarget(found);
      // One that needs a decision comes first.
      const unfinished = list.edits.find(
        (e) => e.block_id === block && (e.state === "refused" || e.state === "unknown"),
      );
      setEditing(unfinished?.id);
      open(name);
    };
  };
  function review(edit: Edit) {
    opener.current = document.activeElement;
    setTarget(list.blocks?.find((b) => b.block_id === edit.block_id) ?? edit.before);
    setEditing(edit.id);
    open("edit");
  }
  const rail = {
    nav,
    username,
    pick,
    settings: (from: Element | null) => settings("You", from),
    list,
    arrange,
    add,
    close,
    start: manages && (offered || starting) && <StartTile {...{ people, list, nav, pick }} />,
  };
  useTheme("workspace", nav.theme);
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
  const stale = unchecked || (list.failed && !!list.blocks);
  return (
    // Windows lie over everything in here, whatever layer it has.
    <main className="isolate flex h-dvh flex-col bg-frame" onClickCapture={focusClicked}>
      <TitleBar nav={nav} blocks={list.blocks} search={search} pages={pages} />
      {/* Said from here, because the menu that did it may be gone. One that is still open
          hides everything from a screen reader except what has this attribute. */}
      <p role="status" aria-live="polite" className="sr-only">
        {isThere && placed.words}
      </p>
      <div className="flex min-h-0 flex-1" onFocus={onFocus}>
        <div className="hidden sm:flex">
          <Rail {...rail} />
        </div>
        <div
          id="sheet"
          ref={sheet}
          tabIndex={-1}
          role="tabpanel"
          aria-labelledby={"tab-" + nav.active}
          className="flex min-w-0 flex-1 overflow-hidden bg-panel outline-none sm:surface-panel sm:mr-(--inset) sm:mb-(--inset) sm:rounded-panel"
        >
          {help && (
            <div className="hidden sm:flex">
              <div className="flex border-r border-hair" style={{ width: nav.width }}>
                <PageList {...{ nav, pick, pages }} />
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
              <h1
                ref={continueHere}
                tabIndex={-1}
                aria-label={current.name}
                className="min-w-0 outline-none"
              >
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
            {stale && (
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-hair bg-(--wash) py-1.5 pr-2 pl-4">
                <p role="alert" className="flex min-w-0 items-center gap-2.5 text-pretty">
                  <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-mark-amber" />
                  Could not check for changes. What you see may be out of date.
                </p>
                <Button
                  variant="outline"
                  className="shrink-0 max-sm:h-11"
                  onClick={() => {
                    list.refresh();
                    recheck();
                  }}
                >
                  Retry
                </Button>
              </div>
            )}
            <OwnerNotice {...{ nav, workspace: current }} leave={() => sheet.current?.focus()} />
            {nav.unavailable || (starting && !manages) ? (
              <Centred role="alert">
                <h2 className="type-title text-lg">Page unavailable</h2>
                <Button variant="outline" className="max-sm:h-11" onClick={() => pick("home")}>
                  Go Home
                </Button>
              </Centred>
            ) : block ? (
              <BlockPage
                key={block}
                id={block}
                list={list}
                home={() => pick("home")}
                move={<MoveMenu id={block} arrange={arrange} />}
                edit={manage("edit")}
                remove={manage("remove")}
              />
            ) : home ? (
              <HomePage
                {...{ username, search, list, pick }}
                {...{ arrived, add }}
                name={current.name}
                recent={nav.recent}
              />
            ) : starting ? (
              <StartPage
                {...{ people, list, offered }}
                add={() => add?.()}
                invite={() => {
                  openedBy(document.activeElement);
                  open("invite");
                }}
                leave={() => {
                  if (offered) nav.note({ start: "over" });
                  pick("home");
                }}
              />
            ) : (
              <HelpPage shortcuts={nav.tab.place === "shortcuts"} workspace={current} />
            )}
          </div>
        </div>
        <UnsavedEdits list={list} workspace={current} review={review} reviewed={reviewed} />
      </div>
      <Dialog.Root
        open={visible && !asking}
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
                    <PageList {...{ nav, pick, pages }} />
                  ) : (
                    <PhoneTabs nav={nav} blocks={list.blocks} close={close} />
                  )}
                </div>
              )}
            </Dialog.Popup>
          ) : windowName === "add" ? (
            <AddBlock
              {...{ list, close, finalFocus }}
              workspace={current}
              // Whoever is getting started has another step there.
              added={(id) => (starting ? close() : pick(blockPlace(id)))}
              pending={sending}
              setPending={setSending}
            />
          ) : windowName === "invite" ? (
            <InviteWindow {...{ people, finalFocus }} />
          ) : windowName === "edit" && target ? (
            <EditBlock
              {...{ list, close, finalFocus }}
              opened={target}
              workspace={current}
              editing={editing}
              setEditing={setEditing}
            />
          ) : windowName === "folder" && folder ? (
            <FolderSettings key={folderId} {...{ folder, close, finalFocus }} act={arrange.act} />
          ) : windowName === "settings" ? (
            <SettingsWindow
              {...{
                scope,
                setScope,
                username,
                sessions,
                team,
                accounts,
                nav,
                switcher,
                finalFocus,
              }}
            />
          ) : (
            <SearchWindow
              {...{ list, switcher, settings, pick, add, finalFocus }}
              recent={nav.recent}
            />
          )}
        </Dialog.Portal>
      </Dialog.Root>
      <AlertDialog
        open={asking}
        onOpenChange={(value) => {
          if (!value && !sending) close();
        }}
      >
        {resetting && (
          <ResetRail
            finalFocus={finalFocus}
            reset={() => {
              arrange.act({ reset: true });
              close();
            }}
          />
        )}
        {removing && target && (
          <RemoveBlock
            {...{ list, finalFocus }}
            block={live ?? target}
            workspace={current}
            removed={(id) => leave.current?.(id)}
            pending={sending}
            setPending={setSending}
          />
        )}
      </AlertDialog>
    </main>
  );
}
