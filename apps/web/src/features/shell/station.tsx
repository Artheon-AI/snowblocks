import { Dialog } from "@base-ui/react/dialog";
import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useLocation } from "@tanstack/react-router";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import { Centred } from "@/components/centred";
import { Button } from "@/components/ui/button";
import { Scrim } from "@/components/window";
import { useAddresses } from "@/features/address/queries";
import { AddBlock } from "@/features/blocks/add-block";
import { BlockPage } from "@/features/blocks/block-page";
import { EditBlock } from "@/features/blocks/edit-block";
import { UnsavedEdits } from "@/features/blocks/unsaved-edits";
import { useBlocks } from "@/features/blocks/use-blocks";
import type { Arrange } from "@/features/rail/arrange";
import { FolderSettings } from "@/features/rail/folder-settings";
import { Rail } from "@/features/rail/rail";
import { TakenOffNotice } from "@/features/rail/taken-off";
import { useArranging } from "@/features/rail/use-arranging";
import { useNavigation } from "@/features/tabs/use-navigation";
import { Invite } from "@/features/team/invite";
import type { TeamProps } from "@/features/team/types";
import { useRenaming, WorkspaceDetails } from "@/features/workspace/workspace-details";
import type { Switcher } from "@/features/workspace/workspace-switcher";
import { useLook, useTheme } from "@/lib/appearance";
import { saveId } from "@/lib/browser-id";
import { focusClicked, useHeldFocus } from "@/lib/focus";
import { useNarrow } from "@/lib/narrow";
import { blockIn, blockPlace } from "@/lib/place";
import { managesBlock, managesTeam, sharesBlock } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { inForm } from "@/sync/edits";
import { foldersIn } from "@/sync/layout";
import type { Reopened } from "@/sync/reopen";
import { WORKSPACE, type Block } from "@/sync/types";
import { useOpenForm } from "@/sync/unsaved";
import type { Edit } from "@/sync/work";
import { AccountMenu } from "./account-menu";
import { HelpPage } from "./help-page";
import { HomePage } from "./home-page";
import { LogOutNotice, useLogOut } from "./log-out";
import { OwnerNotice } from "./owner-notice";
import { PageList, ResizeHandle, ShowStart } from "./page-list";
import { PhoneMenu } from "./phone-menu";
import { PhoneTabs } from "./phone-tabs";
import { help, sectionOf } from "./places";
import { isQuestion, Questions } from "./questions";
import { SearchWindow } from "./search-window";
import { SettingsWindow, type Scope } from "./settings-window";
import { StaleNotice } from "./stale-notice";
import { FirstOffer, StartPage, StartTile, useOffer } from "./start";
import { TitleBar } from "./title-bar";
import { TopBar } from "./top-bar";
import { useShortcuts } from "./use-shortcuts";
import type { WindowName } from "./window-frame";

type Props = Switcher & {
  client: SnowblocksApiClient;
  device: RefObject<Reopened>;
  signedOut: () => void;
  /** They ended the session of this browser or app. */
  loggedOut: () => void;
  actor: components["schemas"]["AccountContext"];
  username: string;
  lastKey: string;
  sessions: ReactNode;
  /** About the instance itself: its address, and all accounts for whoever may help people. */
  instance: ReactNode;
  /** Who is here and who answers for the workspace, under the name it has now. */
  team: (workspace: Switcher["current"]) => ReactNode;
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
  loggedOut,
  lastKey,
  actor,
  username,
  sessions,
  instance,
  team,
  denied,
  reached,
  unchecked,
  ...access
}: Props) {
  const { workspace_id } = access.current;
  useEffect(() => saveId("localStorage", lastKey, workspace_id), [lastKey, workspace_id]);
  const recheck = access.refresh;
  const list = useBlocks({
    ...{ client, actor, workspace: access.current, device },
    ...{ signedOut, recheck, denied, reached },
  });
  // Said by the list and nothing else here, so that every view has the same name at once.
  // Until there is one it stays what it was. A later one could be newer than the list, and
  // the name would go back when that arrives.
  const [opened] = useState(access.current.name);
  const current = { ...access.current, name: list.name?.shown.name ?? opened };
  const switcher: Switcher = {
    ...access,
    current,
    workspaces: access.workspaces.map((w) => (w.workspace_id === workspace_id ? current : w)),
    enter(workspace) {
      setVisible(false);
      access.enter(workspace);
    },
  };
  const renaming = useRenaming(list);
  const [before] = useState(() => device.current.places);
  const nav = useNavigation(actor, current, list, before);
  const home = nav.tab.place === "home";
  const block = blockIn(nav.tab.place);
  const starting = nav.tab.place === "start";
  const section = nav.unavailable ? undefined : sectionOf(nav.tab.place);
  // Said once. The address stands for a tab from then on, and a reload is another visit.
  const state = useLocation({ select: (next) => next.state });
  const [arrived] = useState(!!state.arrived);
  const [sending, setSending] = useState(false);
  /** The block being edited, shared or removed, as it was when the person asked. */
  const [target, setTarget] = useState<Block>();
  /** The edit in the form. It is gone from the list once it is saved. */
  const [editing, setEditing] = useState<string>();
  const [windowName, setWindow] = useState<WindowName>("menu");
  const [visible, setVisible] = useState(false);
  function open(name: typeof windowName) {
    setWindow(name);
    setVisible(true);
  }
  /** Whether the menu of a phone also has the pages of the section. */
  const [listed, setListed] = useState(false);
  const narrow = useNarrow();
  // A wider window shows both itself.
  if (visible && !narrow && (windowName === "menu" || windowName === "tabs")) setVisible(false);
  if (visible && windowName === "tabs" && nav.tabs.length === 1) setVisible(false);
  const [scope, setScope] = useState<Scope>("You");
  const menu = useRef<HTMLButtonElement>(null);
  const pick: typeof nav.go = (place, separate) => {
    setVisible(false);
    // The menu of a phone opens everything in the same tab.
    nav.go(place, separate && !(visible && windowName === "menu"));
  };
  function search() {
    openedBy(document.activeElement);
    open("search");
    // Access to the other workspaces it lists may have changed.
    switcher.refresh();
  }
  /** The edit that the form is about. Its notice would say the same beside it. */
  const reviewed =
    renaming.edit ?? (visible && windowName === "edit" ? inForm(list.edits, editing) : undefined);
  function close() {
    setVisible(false);
    // Whoever closes the form after reading that it was refused gives it up. An
    // edit that is still on its way goes on.
    if (reviewed?.state === "refused") list.discard(reviewed.id);
    renaming.leave();
  }
  /** Note what to return to. A window opened from another one replaces it. */
  function openedBy(control: Element | null) {
    if (!visible) opener.current = control;
    // On a phone the button is in the menu, which goes away.
    else if (windowName === "menu") opener.current = menu.current;
  }
  function settings(next: Scope = "You", control = document.activeElement) {
    openedBy(control);
    setScope(next);
    open("settings");
    // The role shown there and the controls it allows may have changed.
    switcher.refresh();
  }
  const manages = managesTeam(current.role);
  const people: TeamProps = { client, actor, workspace: current, signedOut, recheck };
  const addresses = useAddresses(client, actor, signedOut);
  const manageAddress = switcher.canCreate
    ? (from?: Element | null) => settings("Snowblocks instance", from ?? undefined)
    : undefined;
  const logOut = useLogOut(client, actor, loggedOut);
  const theme = useTheme(actor);
  const look = useLook(actor);
  /** Whether the account menu is open. */
  const [inMenu, setInMenu] = useState(false);
  const offered = useOffer(nav, manages);
  if (visible && windowName === "invite" && !manages) setVisible(false);
  /** Whose settings are open. */
  const [folderId, setFolderId] = useState<string>();
  const folder = foldersIn(list.rail?.entries ?? []).find((f) => f.folder_id === folderId);
  if (visible && windowName === "folder" && !folder) setVisible(false);
  const { isFlat, said, notice, ...arranging } = useArranging(list, nav);
  const takenOff = notice && <TakenOffNotice taken={notice} />;
  /** Open the form or the question about a block, if they may change it. */
  const change: Arrange["change"] = (what, id) => {
    const found = (what === "edit" ? list.blocks : list.saved)?.find((b) => b.block_id === id);
    if (!found || !managesBlock(current.role, found)) return undefined;
    if (what === "share" && !sharesBlock(current.role, found, list.saved!)) return undefined;
    return (opener = document.activeElement) => {
      openedBy(opener);
      setTarget(found);
      // One that needs a decision comes first.
      const unfinished = list.edits.find(
        (e) => e.block_id === id && (e.state === "refused" || e.state === "unknown"),
      );
      setEditing(unfinished?.id);
      open(what);
    };
  };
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
    change,
  };
  const asking = visible && isQuestion(windowName) && windowName;
  // Nobody removes a name or an address that may not exist.
  const live = list.saved?.find((b) => b.block_id === target?.block_id);
  // Once the block is gone or everyone's, by whoever, nothing is left to ask. This is for good.
  const isDone = (asking === "remove" && !live) || (asking === "share" && !live?.personal);
  if (isDone && !sending && list.blocks) setVisible(false);
  const inDrawer = visible && windowName === "menu";
  const form = !!asking || (visible && ["add", "invite", "edit", "folder"].includes(windowName));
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
  function add() {
    openedBy(document.activeElement);
    open("add");
  }
  function review(edit: Edit) {
    if (edit.block_id === WORKSPACE) {
      settings("Workspace");
      return renaming.start();
    }
    opener.current = document.activeElement;
    setTarget(list.blocks?.find((b) => b.block_id === edit.block_id) ?? (edit.before as Block));
    setEditing(edit.id);
    open("edit");
  }
  const rail = {
    nav,
    pick,
    settings: (from: Element | null) => settings("You", from),
    list,
    arrange,
    add,
    start: offered && <StartTile {...{ nav, pick }} />,
    account: (
      <AccountMenu {...{ username, switcher, theme, pick, logOut, addresses }} shown={setInMenu} />
    ),
  };
  const pageList = (
    <PageList {...{ nav, pick }} section={help}>
      {manages && !offered && <ShowStart show={() => pick("start")} />}
    </PageList>
  );
  useShortcuts({
    off: visible,
    search,
    settings: () => settings(),
    step: nav.step,
    home: () => pick("home"),
  });
  const missing = nav.unavailable || (starting && !manages);
  const stale = unchecked || (list.failed && !!list.blocks);
  return (
    // Windows lie over everything in here, whatever layer it has.
    <main className="isolate flex h-dvh flex-col bg-frame" onClickCapture={focusClicked}>
      <TitleBar {...{ nav, search, addresses, manageAddress }} blocks={list.blocks} />
      {current.role === "owner" && !nav.start && !starting && (
        <FirstOffer {...{ people, list, nav }} />
      )}
      {/* Said from here, because the menu that did it may be gone. One that is still open
          hides everything from a screen reader except what has this attribute. */}
      <p role="status" aria-live="polite" className="sr-only">
        {said}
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
          {section && (
            <div className="hidden sm:flex">
              <div className="flex w-(--list-w) border-r border-hair" style={{ width: nav.width }}>
                {pageList}
              </div>
              <ResizeHandle nav={nav} />
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col">
            <TopBar
              {...{ nav, switcher, menu, search }}
              blocks={list.blocks}
              missing={missing}
              openMenu={() => {
                setListed(!!section);
                open("menu");
              }}
              openTabs={() => {
                openedBy(document.activeElement);
                open("tabs");
              }}
            />
            <LogOutNotice {...{ logOut, inMenu }} />
            {stale && (
              <StaleNotice
                retry={() => {
                  list.refresh();
                  recheck();
                }}
              />
            )}
            <OwnerNotice {...{ nav, workspace: current }} leave={() => sheet.current?.focus()} />
            {missing ? (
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
                back={() => arrange.back(block)}
                edit={change("edit", block)}
                share={change("share", block)}
                remove={change("remove", block)}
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
                {...{ people, list, addresses, manageAddress }}
                add={add}
                invite={() => {
                  openedBy(document.activeElement);
                  open("invite");
                }}
                end={(how) => {
                  openedBy(document.activeElement);
                  open(how);
                }}
              />
            ) : (
              <HelpPage shortcuts={nav.tab.place === "shortcuts"} role={current.role} />
            )}
          </div>
        </div>
        <UnsavedEdits {...{ list, review, reviewed }} workspace={current}>
          {!inDrawer && takenOff}
        </UnsavedEdits>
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
          <Scrim className={cn(windowName === "menu" && "backdrop-blur-xs")} />
          {windowName === "menu" ? (
            <PhoneMenu
              rail={rail}
              here={section?.section}
              shown={listed}
              show={setListed}
              pages={pageList}
              notice={takenOff}
              finalFocus={() => menu.current ?? sheet.current}
            />
          ) : windowName === "tabs" ? (
            <PhoneTabs {...{ nav, close, finalFocus }} blocks={list.blocks} />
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
            <Invite {...{ people, close, finalFocus }} setPending={setSending} />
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
                instance,
                theme,
                look,
                switcher,
                finalFocus,
              }}
              team={team(current)}
              details={<WorkspaceDetails {...{ list, renaming }} workspace={current} />}
            />
          ) : (
            <SearchWindow
              {...{ list, switcher, settings, pick, add, finalFocus }}
              recent={nav.recent}
            />
          )}
        </Dialog.Portal>
      </Dialog.Root>
      <Questions
        {...{ asking, list, close, finalFocus }}
        workspace={current}
        target={live ?? target}
        pending={sending}
        setPending={setSending}
        end={() => {
          nav.note({ start: "over" });
          pick("home");
        }}
        reset={() => {
          arrange.act({ reset: true });
          close();
        }}
        removed={(id) => leave.current?.(id)}
      />
    </main>
  );
}
