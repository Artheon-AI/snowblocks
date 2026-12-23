import { ContextMenu } from "@base-ui/react/context-menu";
import { Input } from "@base-ui/react/input";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  ChevronRight,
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
import { useState, type ReactNode } from "react";

import {
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { BlockWindow, Choices, field, option } from "./block-form";
import { paints, type Paint, type WorkspaceBlocks } from "./blocks";
import {
  dropped,
  foldersIn,
  idOf,
  moved,
  perform,
  standing,
  type Act,
  type Drop,
  type Entry,
  type Folder,
  type Move,
} from "./layout";
import type { Navigation } from "./navigation";
import type { Block } from "./pending";
import { menuItem, menuSurface } from "./title-bar";

export const countOf = ({ blocks: { length } }: Folder) =>
  `${String(length)} ${length === 1 ? "block" : "blocks"}`;

/** What a person can do to their own rail. A folder that something goes into opens here. */
export type Arrange = {
  rail: Entry[];
  act: (act: Act) => void;
  move: (id: string, to: Move) => void;
  drop: (id: string, to: Drop) => void;
  /** The folder of its own that a block goes into, by ID. */
  group: (id: string) => void;
  isOpen: (folder: string) => boolean;
  show: (folders: string[], open: boolean) => void;
  /** Open the window about a folder, or ask about a reset. Both return to `opener`. */
  settings: (folder: string, opener?: Element | null) => void;
  reset: ((opener?: Element | null) => void) | undefined;
};
/** Where a block or a folder is, in words for whoever cannot see it. */
export function whereabouts(rail: Entry[], blocks: Block[], id: string) {
  const { at, of, folder } = standing(rail, id);
  const name =
    blocks.find((b) => b.block_id === id)?.name ??
    foldersIn(rail).find((f) => f.folder_id === id)?.name;
  if (!at || !name) return undefined;
  return `${name} is ${String(at)} of ${String(of)} in ${folder?.name ?? "your rail"}`;
}
export function arrangeWith(
  list: WorkspaceBlocks,
  nav: Navigation,
  /** Something has a new place, which `whereabouts` puts in words. */
  placed: (id: string, words: string | undefined) => void,
): Omit<Arrange, "settings" | "reset"> & { isFlat: boolean } {
  const rail = list.rail ?? [];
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
    if (foldersIn(rail).some((f) => f.folder_id === id)) nav.showFolders([id], true);
  };
  // In the order they were added, and without a folder, there is nothing to reset.
  const isFlat = rail.every((e, i) => idOf(e) === list.saved?.[i]?.block_id);
  return {
    rail,
    act,
    move(id, to) {
      put(id, moved(rail, id, to));
      if (typeof to === "object") into(to.into);
    },
    drop(id, to) {
      put(id, dropped(rail, id, to));
      if (to.zone === "into") into(to.target);
    },
    group: (id) => put(id, { group: id, onto: undefined, folder: crypto.randomUUID() }),
    isOpen: (folder) => nav.folders.includes(folder),
    show: nav.showFolders,
    isFlat,
  };
}

function Item(props: ContextMenu.Item.Props) {
  return <ContextMenu.Item className={menuItem} {...props} />;
}
const disabledItem = "data-disabled:opacity-45";
const Rule = () => <ContextMenu.Separator className="mx-2 my-1 h-px bg-hair" />;
export function MenuSurface({ children, ...props }: ContextMenu.Popup.Props) {
  return (
    <ContextMenu.Popup className={menuSurface} {...props}>
      {children}
    </ContextMenu.Popup>
  );
}
function Submenu({
  label,
  icon,
  children,
}: {
  label: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <ContextMenu.SubmenuRoot>
      <ContextMenu.SubmenuTrigger className={menuItem}>
        {icon}
        <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
        <ChevronRight aria-hidden />
      </ContextMenu.SubmenuTrigger>
      <ContextMenu.Portal>
        <ContextMenu.Positioner sideOffset={4} collisionPadding={8}>
          <MenuSurface>{children}</MenuSurface>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.SubmenuRoot>
  );
}

/** Every move that a drag can make, for a keyboard and a finger too. */
export function MoveItems({ id, arrange }: { id: string; arrange: Arrange }) {
  const { rail, move, group } = arrange;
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
          <Item
            key={to}
            className={menuItem + " " + disabledItem}
            closeOnClick={!("stays" in step)}
            disabled={off}
            onClick={() => move(id, to)}
          >
            {icon}
            {label}
          </Item>
        ))}
      </ContextMenu.Group>
      {!isFolder && (
        <>
          <Rule />
          <ContextMenu.Group aria-label="Folders">
            {home && (
              <Item onClick={() => move(id, "out")}>
                <FolderOutput />
                No folder
              </Item>
            )}
            {folders
              .filter((f) => f !== home)
              .map(({ folder_id, name }) => (
                <Item key={folder_id} onClick={() => move(id, { into: folder_id })}>
                  <FolderIcon className="shrink-0" />
                  {/* All of it, because two can differ at the end only. */}
                  <span className="min-w-0 wrap-anywhere">{name}</span>
                </Item>
              ))}
            {!(home && of === 1) && (
              <Item onClick={() => group(id)}>
                <FolderPlus />
                Create a folder
              </Item>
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
        <Item onClick={() => show([id], !open)}>
          {open ? <FoldVertical /> : <UnfoldVertical />}
          {open ? "Close folder" : "Open folder"}
        </Item>
        <MoveSubmenu {...{ id, arrange }} />
      </ContextMenu.Group>
      <Rule />
      <ContextMenu.Group aria-label="Folder">
        <Item onClick={() => settings(id)}>
          <Pencil />
          Folder settings
        </Item>
        <Item
          onClick={() =>
            show(
              foldersIn(rail).map((f) => f.folder_id),
              false,
            )
          }
        >
          <FoldVertical />
          Close all folders
        </Item>
        <Item onClick={() => act({ ungroup: id })}>
          <FolderMinus />
          Remove the folder
        </Item>
      </ContextMenu.Group>
    </>
  );
}
export function FolderSubmenu(props: Parameters<typeof FolderItems>[0]) {
  return (
    <>
      <Rule />
      <Submenu label={`Folder ${props.folder.name}`} icon={<FolderIcon className="shrink-0" />}>
        <FolderItems {...props} />
      </Submenu>
    </>
  );
}
export function ResetItem({ arrange: { reset } }: { arrange: Arrange }) {
  return (
    <Item className={menuItem + " " + disabledItem} disabled={!reset} onClick={() => reset?.()}>
      <RotateCcw />
      Reset your rail…
    </Item>
  );
}
export { Rule as MenuRule, Item as MenuItem };

const characters = (value: string) => Array.from(value.trim()).length;
/** The name and colour of a folder. */
export function FolderSettings({
  folder,
  act,
  close,
  finalFocus,
}: {
  folder: Folder;
  act: (act: Act) => void;
  close: () => void;
  finalFocus: () => HTMLElement | false | null;
}) {
  // What this window opened with, so that only what the person changes is changed.
  const [opened] = useState(folder);
  const [name, setName] = useState(folder.name);
  const [paint, setPaint] = useState(folder.paint ?? null);
  const [refused, setRefused] = useState(false);
  const invalid = characters(name) < 1 || characters(name) > 100 || /\p{Cc}/u.test(name.trim());
  return (
    <BlockWindow
      title="Folder settings"
      description="Only you see how your rail is arranged."
      finalFocus={finalFocus}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (invalid) {
            setRefused(true);
            event.currentTarget.querySelector<HTMLInputElement>('[name="name"]')?.focus();
            return;
          }
          const next = {
            name: name === opened.name ? folder.name : name.trim(),
            paint: paint === (opened.paint ?? null) ? folder.paint : paint,
          };
          act({ dress: folder.folder_id, ...next });
          close();
        }}
      >
        <label className="flex flex-col gap-1.5 font-medium">
          Folder name
          <Input
            name="name"
            autoComplete="off"
            value={name}
            aria-invalid={refused && invalid}
            aria-describedby={refused && invalid ? "folder-name-error" : undefined}
            className={field}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {refused && invalid && (
          <p id="folder-name-error" role="alert" className="-mt-2 text-destructive">
            Use 1–100 characters for the name.
          </p>
        )}
        <Choices legend="Folder colour" readOnly={false}>
          {[null, ...(Object.keys(paints) as Paint[])].map((value) => {
            const label = value ? paints[value] : "No colour";
            return (
              <label key={label} className={option} title={label}>
                <input
                  type="radio"
                  name="paint"
                  className="peer sr-only"
                  aria-label={label}
                  checked={paint === value}
                  onChange={() => setPaint(value)}
                />
                <span
                  aria-hidden
                  data-c={value ?? undefined}
                  className={
                    (value ? "tile" : "border border-dashed border-hair-3") +
                    " size-5 rounded-md peer-checked:outline-2 peer-checked:outline-offset-2 peer-checked:outline-foreground"
                  }
                />
              </label>
            );
          })}
        </Choices>
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="max-sm:h-11 max-sm:flex-1"
            onClick={close}
          >
            Cancel
          </Button>
          <Button type="submit" className="max-sm:h-11 max-sm:flex-1">
            Save
          </Button>
        </div>
      </form>
    </BlockWindow>
  );
}

/** Asks before all of a person's folders and their order go. */
export function ResetRail({
  reset,
  finalFocus,
}: {
  reset: () => void;
  finalFocus: () => HTMLElement | false | null;
}) {
  return (
    <AlertDialogContent finalFocus={finalFocus}>
      <AlertDialogTitle>Reset your rail?</AlertDialogTitle>
      <AlertDialogDescription>
        Your folders go, and the blocks return to the order they were added in. This is so on all
        your devices. Nobody else’s rail changes.
      </AlertDialogDescription>
      <div className="mt-2 flex justify-end gap-2">
        <AlertDialogCancel
          render={<Button variant="outline" className="max-sm:h-11 max-sm:flex-1" />}
        >
          Cancel
        </AlertDialogCancel>
        <Button variant="destructive" className="max-sm:h-11 max-sm:flex-1" onClick={reset}>
          Reset
        </Button>
      </div>
    </AlertDialogContent>
  );
}
