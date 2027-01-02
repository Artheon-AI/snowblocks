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

import type { Pictured } from "@/components/person";
import { Scrim } from "@/components/window";
import { useAddresses } from "@/features/address/queries";
import { AgentSettings } from "@/features/agents/agent-settings";
import { AddApps } from "@/features/blocks/add-apps";
import { BlockSettings } from "@/features/blocks/block-settings";
import { EditBlock } from "@/features/blocks/edit-block";
import { UnsavedEdits } from "@/features/blocks/unsaved-edits";
import { useBlocks } from "@/features/blocks/use-blocks";
import { CrmAround } from "@/features/native-blocks/crm/around";
import { CrmSettings } from "@/features/native-blocks/crm/crm-settings";
import { CountOf, CrmMenu, NewInCrm } from "@/features/native-blocks/crm/page-menus";
import { crmSettings } from "@/features/native-blocks/crm/settings-query";
import { FieldsSettings } from "@/features/native-blocks/crm/settings/fields";
import { PipelineSettings } from "@/features/native-blocks/crm/settings/pipeline";
import { StatusSettings } from "@/features/native-blocks/crm/settings/statuses";
import { TrashWindow } from "@/features/native-blocks/crm/trash-window";
import { createViews } from "@/features/records/table/views";
import type { Arrange } from "@/features/rail/arrange";
import { FolderSettings } from "@/features/rail/folder-settings";
import { Rail } from "@/features/rail/rail";
import { TakenOffNotice } from "@/features/rail/taken-off";
import { useArranging } from "@/features/rail/use-arranging";
import { useNavigation } from "@/features/tabs/use-navigation";
import { Invite } from "@/features/team/invite";
import type { TeamProps } from "@/features/team/types";
import { VersionNotice } from "@/features/version/version-notice";
import { useRenaming, WorkspaceDetails } from "@/features/workspace/workspace-details";
import type { Switcher } from "@/features/workspace/workspace-switcher";
import { useLook, useTheme } from "@/lib/appearance";
import { saveId } from "@/lib/browser-id";
import { focusClicked, useHeldFocus } from "@/lib/focus";
import { useNarrow } from "@/lib/narrow";
import { blockIn, notePlace, recordPages } from "@/lib/place";
import { addTitle, managesBlock, managesTeam, sharesBlock } from "@/lib/roles";
import { useUpdating } from "@/lib/updating";
import { cn } from "@/lib/utils";
import { inForm } from "@/sync/edits";
import { foldersIn } from "@/sync/layout";
import type { Reopened } from "@/sync/reopen";
import { WORKSPACE, type Block } from "@/sync/types";
import { useOpenForm } from "@/sync/unsaved";
import type { Edit } from "@/sync/work";
import { AccountMenu } from "./account-menu";
import { kinds, onTimeline, partsOfRecord, windows as otherWindows } from "./joined";
import { LogOutNotice, useLogOut } from "./log-out";
import { OpenPage } from "./open-page";
import { OwnerNotice } from "./owner-notice";
import { PageList, PageListColumn, ShowStart } from "./page-list";
import { PhoneMenu } from "./phone-menu";
import { PhoneTabs } from "./phone-tabs";
import { crm, help, sectionOf, type Section } from "./places";
import { isQuestion, Questions } from "./questions";
import { SearchWindow } from "./search-window";
import { SettingsWindow, type SettingsPage } from "./settings-window";
import { StaleNotice } from "./stale-notice";
import { FirstOffer, startApps, StartTile, useOffer } from "./start";
import { TitleBar } from "./title-bar";
import { TopBar } from "./top-bar";
import { useShortcuts } from "./use-shortcuts";
import { WaitingNotes } from "./waiting-notes";
import { useWindows } from "./use-windows";

type Props = Switcher & {
  client: SnowblocksApiClient;
  device: RefObject<Reopened>;
  signedOut: () => void;
  /** They ended the session of this browser or app. */
  loggedOut: () => void;
  actor: components["schemas"]["AccountContext"];
  person: Pictured;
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
  person,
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
    ...{ kinds, settings: [crmSettings] },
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
      hide();
      access.enter(workspace);
    },
  };
  const renaming = useRenaming(list);
  const [before] = useState(() => device.current.places);
  const nav = useNavigation(actor, current, list, before);
  const [views] = useState(() => createViews(nav.key));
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
  const sheet = useRef<HTMLDivElement>(null);
  /** Where the page of the CRM puts what belongs to the header, and a record beside it. */
  const [headEnd, setHeadEnd] = useState<HTMLElement | null>(null);
  const [side, setSide] = useState<HTMLElement | null>(null);
  const windows = useWindows(sheet);
  const { menu, windowName, visible, open, hide, openedBy, finalFocus } = windows;
  /** The section whose pages the menu of a phone also has. */
  const [listed, setListed] = useState<Section>();
  const narrow = useNarrow();
  // A wider window shows both itself.
  if (visible && !narrow && (windowName === "menu" || windowName === "tabs")) hide();
  if (visible && windowName === "tabs" && nav.tabs.length === 1) hide();
  const [settingsPage, setSettingsPage] = useState<SettingsPage>("You");
  const pick: typeof nav.go = (place, separate) => {
    hide();
    // The menu of a phone opens everything in the same tab.
    const apart = separate && !(visible && windowName === "menu");
    return nav.go(place, apart);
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
    hide();
    // Whoever closes the form after reading that it was refused gives it up. An
    // edit that is still on its way goes on.
    if (reviewed?.state === "refused") list.discard(reviewed.id);
    renaming.leave();
  }
  /** They open at the account, wherever somebody is. Only what names a page leads there. */
  function settings(next: SettingsPage = "You", control = document.activeElement) {
    openedBy(control);
    setSettingsPage(next);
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
  if (visible && windowName === "invite" && !manages) hide();
  /** Whose settings are open. */
  const [folderId, setFolderId] = useState<string>();
  const folder = foldersIn(list.rail?.entries ?? []).find((f) => f.folder_id === folderId);
  if (visible && windowName === "folder" && !folder) hide();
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
  if (isDone && !sending && list.blocks) hide();
  const inDrawer = visible && windowName === "menu";
  const form =
    !!asking || (visible && ["add", "apps", "invite", "edit", "folder"].includes(windowName));
  useOpenForm(form || (visible && windowName === "settings"));
  // By the time a removal is confirmed they may be on another page.
  const leave = useRef<(id: string) => void>(undefined);
  useLayoutEffect(() => {
    leave.current = (id) => {
      if (id === block) nav.go("home");
    };
  });
  const onFocus = useHeldFocus(sheet);
  function add(window: "add" | "apps" = "add") {
    openedBy(document.activeElement);
    open(window);
  }
  function review(edit: Edit) {
    if (edit.block_id === WORKSPACE) {
      settings("Workspace");
      return renaming.start();
    }
    openedBy(document.activeElement);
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
    add: () => add(),
    addTitle: addTitle(current.role),
    start: offered && <StartTile {...{ nav, pick }} />,
    account: (
      <AccountMenu {...{ person, switcher, theme, pick, logOut, addresses }} shown={setInMenu} />
    ),
  };
  function trash() {
    openedBy(document.activeElement);
    open("trash");
  }
  const crmHead = (
    <>
      <CrmMenu
        title={crm.title}
        openTab={() => nav.go(crm.pages[0]!, true)}
        trash={trash}
        settings={() => settings("CRM")}
      />
      <NewInCrm picked={hide} />
    </>
  );
  const pagesOf = (of: Section) => (
    <PageList
      {...{ nav, pick }}
      section={of}
      head={of === crm && crmHead}
      countOf={(place) => list.records && <CountOf records={list.records} place={place} />}
    >
      {of === help && manages && !offered && <ShowStart show={() => pick("start")} />}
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
  // Being updated is said over everything, and ends by itself.
  const updating = useUpdating(client);
  const stale = !updating && (unchecked || list.outdated || (list.failed && !!list.blocks));
  return (
    <CrmAround
      {...{ people, nav, views }}
      more={partsOfRecord}
      windows={otherWindows}
      onTimeline={onTimeline}
      records={list.records}
    >
      {/* Windows lie over everything in here, whatever layer it has. */}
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
            data-holds=""
            role="tabpanel"
            aria-labelledby={"tab-" + nav.active}
            className="flex min-w-0 flex-1 overflow-hidden bg-panel outline-none sm:surface-panel sm:mr-(--inset) sm:mb-(--inset) sm:rounded-panel"
          >
            {section && <PageListColumn nav={nav}>{pagesOf(section.section)}</PageListColumn>}
            <div className="@container/body relative flex min-w-0 flex-1">
              <div className="flex min-w-0 flex-1 flex-col">
                <TopBar
                  {...{ nav, switcher, menu, search }}
                  end={setHeadEnd}
                  blocks={list.blocks}
                  missing={missing}
                  openMenu={() => {
                    setListed(section?.section);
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
                    outdated={list.outdated}
                    retry={() => {
                      list.refresh();
                      recheck();
                    }}
                  />
                )}
                <OwnerNotice
                  {...{ nav, workspace: current }}
                  leave={() => sheet.current?.focus()}
                />
                <OpenPage
                  {...{ nav, people, person, switcher, list, pick, arrange, addresses }}
                  {...{ manageAddress, search, arrived, views, headEnd, side, trash, add }}
                  isMissing={missing}
                  isCovered={visible}
                  show={(window) => {
                    openedBy(document.activeElement);
                    open(window);
                  }}
                />
              </div>
              <div ref={setSide} className="contents" />
            </div>
          </div>
          <UnsavedEdits {...{ list, review, reviewed }} workspace={current}>
            {!inDrawer && takenOff}
            {list.records && (
              <WaitingNotes
                {...{ actor }}
                workspaces={access.workspaces}
                open={(id) => nav.go(notePlace(id))}
              />
            )}
            {switcher.canCreate && !visible && (
              <VersionNotice
                {...people}
                open={() => settings("Snowblocks instance")}
                leave={() => sheet.current?.focus()}
              />
            )}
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
                listed={listed}
                list={setListed}
                pages={listed && pagesOf(listed)}
                notice={takenOff}
                finalFocus={() => menu.current ?? sheet.current}
              />
            ) : windowName === "tabs" ? (
              <PhoneTabs {...{ nav, close, finalFocus }} blocks={list.blocks} />
            ) : windowName === "add" || windowName === "apps" ? (
              <AddApps
                {...{ list, close, finalFocus }}
                title={windowName === "apps" ? startApps : addTitle(current.role)}
                workspace={current}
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
            ) : windowName === "trash" && list.records ? (
              <TrashWindow {...{ close, finalFocus }} />
            ) : windowName === "settings" || (asking && windows.fromSettings) ? (
              // Settings are still closing while a question takes their place.
              <SettingsWindow
                page={settingsPage}
                setPage={setSettingsPage}
                initialFocus={windows.settingsFocus}
                {...{
                  person,
                  sessions,
                  instance,
                  theme,
                  look,
                  switcher,
                }}
                finalFocus={asking ? false : finalFocus}
                agents={<AgentSettings {...{ client, actor, signedOut }} />}
                team={team(current)}
                crm={list.records && <CrmSettings {...{ people, trash }} />}
                pipeline={list.records && <PipelineSettings locked={!manages} />}
                fields={list.records && <FieldsSettings locked={!manages} />}
                statuses={list.records && <StatusSettings locked={!manages} />}
                details={
                  <WorkspaceDetails
                    {...{ client, actor, signedOut, list, renaming }}
                    workspace={current}
                  />
                }
                blocks={
                  manages && (
                    <BlockSettings {...{ list, change }} workspace={current} add={rail.add} />
                  )
                }
              />
            ) : (
              <SearchWindow
                {...{ list, switcher, settings, pick, hide, finalFocus }}
                records={list.records}
                trash={trash}
                add={rail.add}
                recent={nav.recent}
                names={nav.names}
                searchRecords={(kind, search, newTab) => {
                  const tab = pick(recordPages[kind], newTab);
                  views.ask(tab.id, kind, { filters: undefined, isAny: false, search, only: true });
                }}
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
    </CrmAround>
  );
}
