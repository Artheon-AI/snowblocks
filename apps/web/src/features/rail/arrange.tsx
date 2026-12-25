import { ContextMenu } from "@base-ui/react/context-menu";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Folder as FolderIcon,
  FolderMinus,
  FolderOutput,
  FolderPlus,
  FoldVertical,
  Move as MoveIcon,
  Pencil,
  RotateCcw,
  UnfoldVertical,
} from "lucide-react";

import { MenuItem, menuItem, MenuRule, Submenu } from "@/components/menu";
import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import type { Navigation } from "@/features/tabs/use-navigation";
import {
  dropped,
  foldersIn,
  idOf,
  moved,
  perform,
  standing,
  unarranged,
  type Act,
  type Drop,
  type Folder,
  type Move,
  type Places,
} from "@/sync/layout";
import type { Block } from "@/sync/types";

export const countOf = ({ blocks: { length } }: Folder) =>
  `${String(length)} ${length === 1 ? "block" : "blocks"}`;

/** What a person can do to their own rail. A folder that something goes into opens here. */
export type Arrange = {
  rail: Places;
  act: (act: Act) => void;
  move: (id: string, to: Move) => void;
  drop: (id: string, to: Drop) => void;
  /** The folder of its own that a block goes into, by ID. */
  group: (id: string) => void;
  /** Take a block off this rail, or bring it back to the end or as `act` says. */
  takeOff: (id: string) => void;
  back: (id: string, act?: Act) => void;
  isOpen: (folder: string) => boolean;
  show: (folders: string[], open: boolean) => void;
  /** Open the window about a folder, or ask about a reset. Both return to `opener`. */
  settings: (folder: string, opener?: Element | null) => void;
  reset: ((opener?: Element | null) => void) | undefined;
  /** Open the form or the question about a block. Nothing for people who cannot change it. */
  change: (
    what: "edit" | "share" | "remove",
    id: string,
  ) => ((opener?: Element | null) => void) | undefined;
};
/** Where a block or a folder is, in words for whoever cannot see it. */
export function whereabouts({ entries: rail, off }: Places, blocks: Block[], id: string) {
  const { at, of, folder } = standing(rail, id);
  const name =
    blocks.find((b) => b.block_id === id)?.name ??
    foldersIn(rail).find((f) => f.folder_id === id)?.name;
  if (name && off.includes(id)) return `${name} is off your rail`;
  if (!at || !name) return undefined;
  return `${name} is ${String(at)} of ${String(of)} in ${folder?.name ?? "your rail"}`;
}
export function arrangeWith(
  list: WorkspaceBlocks,
  nav: Navigation,
  /** Something has a new place, which `whereabouts` puts in words. */
  placed: (id: string, words: string | undefined) => void,
): Omit<Arrange, "settings" | "reset" | "change"> & { isFlat: boolean } {
  const rail = list.rail ?? { entries: [], off: [] };
  const { entries } = rail;
  function act(act: Act) {
    list.arrange.act(act);
    if ("group" in act) nav.showFolders([act.folder], true);
  }
  /** Do something to one block or folder, and say where that put it. */
  function put(id: string, what: Act) {
    const { blocks = [] } = list;
    placed(id, whereabouts(perform(rail, what, blocks), blocks, id));
    act(what);
  }
  const into = (id: string) => {
    if (foldersIn(entries).some((f) => f.folder_id === id)) nav.showFolders([id], true);
  };
  // Where it would put them already, there is nothing to reset.
  const reset = unarranged(list.saved ?? []).entries.map(idOf);
  const isFlat = !rail.off.length && entries.every((e, i) => idOf(e) === reset[i]);
  return {
    rail,
    act,
    move(id, to) {
      put(id, moved(entries, id, to));
      if (typeof to === "object") into(to.into);
    },
    drop(id, to) {
      put(id, dropped(entries, id, to));
      if (to.zone === "into") into(to.target);
    },
    group: (id) => put(id, { group: id, onto: undefined, folder: crypto.randomUUID() }),
    takeOff: (id) => put(id, { takeOff: id }),
    back(id, act = { back: id }) {
      put(id, act);
      // Its folder may have gone with it, and comes back closed.
      if ("back" in act && act.to?.folder) nav.showFolders([act.to.folder.folder_id], true);
    },
    isOpen: (folder) => nav.folders.includes(folder),
    show: nav.showFolders,
    isFlat,
  };
}
const disabledItem = "data-disabled:opacity-45";

/** Every move that a drag can make, for a keyboard and a finger too. */
export function MoveItems({ id, arrange }: { id: string; arrange: Arrange }) {
  const { move, group } = arrange;
  const { entries: rail } = arrange.rail;
  const { at, of, folder: home } = standing(rail, id);
  const folders = foldersIn(rail);
  const isFolder = folders.some((f) => f.folder_id === id);
  // Those that can be repeated keep the menu open.
  const steps = [
    { to: "up", label: "Move up", icon: <ArrowUp />, off: at === 1, stays: true },
    { to: "down", label: "Move down", icon: <ArrowDown />, off: at === of, stays: true },
    { to: "first", label: "Move to the top", icon: <ArrowUpToLine />, off: at === 1 },
    { to: "last", label: "Move to the bottom", icon: <ArrowDownToLine />, off: at === of },
  ] as const;
  return (
    <>
      <ContextMenu.Group>
        <ContextMenu.GroupLabel className="px-2 py-1.5 text-xs wrap-anywhere text-text-2">
          {at} of {of} in {home ? home.name : "your rail"}
        </ContextMenu.GroupLabel>
        {steps.map(({ to, label, icon, off, ...step }) => (
          <MenuItem
            key={to}
            className={menuItem + " " + disabledItem}
            closeOnClick={!("stays" in step)}
            disabled={off}
            onClick={() => move(id, to)}
          >
            {icon}
            {label}
          </MenuItem>
        ))}
      </ContextMenu.Group>
      {!isFolder && (
        <>
          <MenuRule />
          <ContextMenu.Group aria-label="Folders">
            {home && (
              <MenuItem onClick={() => move(id, "out")}>
                <FolderOutput />
                No folder
              </MenuItem>
            )}
            {folders
              .filter((f) => f !== home)
              .map(({ folder_id, name }) => (
                <MenuItem key={folder_id} onClick={() => move(id, { into: folder_id })}>
                  <FolderIcon className="shrink-0" />
                  {/* All of it, because two can differ at the end only. */}
                  <span className="min-w-0 wrap-anywhere">{name}</span>
                </MenuItem>
              ))}
            {!(home && of === 1) && (
              <MenuItem onClick={() => group(id)}>
                <FolderPlus />
                Create a folder
              </MenuItem>
            )}
          </ContextMenu.Group>
        </>
      )}
    </>
  );
}
export function MoveSubmenu(props: Parameters<typeof MoveItems>[0]) {
  return (
    <Submenu label="Move to" icon={<MoveIcon />}>
      <MoveItems {...props} />
    </Submenu>
  );
}

export function FolderItems({ folder, arrange }: { folder: Folder; arrange: Arrange }) {
  const { folder_id: id } = folder;
  const { isOpen, show, settings, act, rail } = arrange;
  const open = isOpen(id);
  return (
    <>
      <ContextMenu.Group aria-label={folder.name}>
        <MenuItem onClick={() => show([id], !open)}>
          {open ? <FoldVertical /> : <UnfoldVertical />}
          {open ? "Close folder" : "Open folder"}
        </MenuItem>
        <MoveSubmenu {...{ id, arrange }} />
      </ContextMenu.Group>
      <MenuRule />
      <ContextMenu.Group aria-label="Folder">
        <MenuItem onClick={() => settings(id)}>
          <Pencil />
          Folder settings
        </MenuItem>
        <MenuItem
          onClick={() =>
            show(
              foldersIn(rail.entries).map((f) => f.folder_id),
              false,
            )
          }
        >
          <FoldVertical />
          Close all folders
        </MenuItem>
        <MenuItem onClick={() => act({ ungroup: id })}>
          <FolderMinus />
          Remove the folder
        </MenuItem>
      </ContextMenu.Group>
    </>
  );
}
export function FolderSubmenu(props: Parameters<typeof FolderItems>[0]) {
  return (
    <>
      <MenuRule />
      <Submenu label={`Folder ${props.folder.name}`} icon={<FolderIcon className="shrink-0" />}>
        <FolderItems {...props} />
      </Submenu>
    </>
  );
}
export function ResetItem({ arrange: { reset } }: { arrange: Arrange }) {
  return (
    <MenuItem className={menuItem + " " + disabledItem} disabled={!reset} onClick={() => reset?.()}>
      <RotateCcw />
      Reset your rail…
    </MenuItem>
  );
}
