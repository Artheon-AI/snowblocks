import { Menu } from "@base-ui/react/menu";
import type { components } from "@snowblocks/api-client";
import { ArrowLeftRight, Check, ChevronDown, Link2, Plus, Server } from "lucide-react";

import { Submenu } from "@/components/menu";
import { PictureSource, WorkspacePicture } from "@/components/picture";
import {
  describeState,
  goElsewhere,
  useElsewhere,
  type Elsewhere,
} from "@/features/connections/elsewhere";
import { hostOf, useDesktop } from "@/lib/desktop";
import { roleNames } from "@/lib/roles";
import { unsaved, unsavedIn } from "@/sync/unsaved";

type Workspace = components["schemas"]["Workspace"];

// Every measure is a variable, see RAIL AND WORKSPACES in globals.css.
const surface =
  "max-h-(--available-height) w-(--pick-w) max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border border-hair bg-popover p-1 shadow-(--sh-pop)";
/** A way to another workspace, below the list. */
const way =
  "flex min-h-(--pick-way) cursor-pointer items-center gap-2 rounded-lg px-2 outline-none data-highlighted:bg-muted";

export type Switcher = {
  workspaces: Workspace[];
  current: Workspace;
  canCreate: boolean;
  enter: (workspace: Workspace) => void;
  create: () => void;
  /** Use an invitation link. */
  join: () => void;
  refresh: () => void;
};
function usePlaces({ workspaces }: Switcher) {
  const desktop = useDesktop();
  const elsewhere = useElsewhere();
  const host = desktop?.connection && hostOf(desktop.connection);
  /** Two businesses can have the same name. Then it also says where each one is. */
  const alike = (name: string) =>
    elsewhere.list.length > 0 &&
    [...workspaces, ...elsewhere.list.flatMap((e) => e.known?.workspaces ?? [])].filter(
      (w) => w.name === name,
    ).length > 1;
  return { desktop, elsewhere, host, alike };
}

/** The name of the workspace, which opens the list of the others. */
export default function WorkspaceSwitcher(switcher: Switcher) {
  const { current, refresh } = switcher;
  const { elsewhere, host, alike } = usePlaces(switcher);
  const place = alike(current.name) ? host : undefined;
  return (
    <Menu.Root
      onOpenChange={(open) => {
        if (!open) return;
        refresh();
        elsewhere.refresh();
      }}
    >
      <Menu.Trigger
        aria-label={current.name + (place ? ` at ${place}` : "") + ", Switch workspace"}
        className="press flex h-11 min-w-0 max-w-full items-center gap-2 rounded-lg px-(--space-2) text-base font-semibold tracking-tight hover:bg-(--wash-on) aria-expanded:bg-(--wash-on) sm:h-(--ctl)"
      >
        <WorkspacePicture workspace={current} className="size-5 rounded-md text-xs" />
        {/* On a phone the name comes first and the address goes under it. */}
        <span className="flex min-w-0 max-sm:flex-col sm:items-center sm:gap-2">
          <span className="truncate text-left max-sm:leading-tight">{current.name}</span>
          {place && (
            <span className="min-w-0 truncate text-left text-xs font-normal text-text-2 sm:shrink-[2]">
              {place}
            </span>
          )}
        </span>
        <ChevronDown className="size-3.5 shrink-0 text-icon" aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={4} align="start">
          <Menu.Popup className={surface}>
            <WorkspaceItems {...switcher} />
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
/** The same list from another menu. */
export function WorkspaceSubmenu(switcher: Switcher) {
  const { elsewhere } = usePlaces(switcher);
  return (
    <Submenu
      label="Switch workspace"
      icon={<ArrowLeftRight aria-hidden />}
      className={surface}
      opened={() => {
        switcher.refresh();
        elsewhere.refresh();
      }}
    >
      <WorkspaceItems {...switcher} />
    </Submenu>
  );
}

/** Every workspace they can go to, here and at their other instances, and the ways to more. */
function WorkspaceItems(switcher: Switcher) {
  const { workspaces, current, canCreate, enter, create, join } = switcher;
  const { desktop, elsewhere, host, alike } = usePlaces(switcher);
  const own = workspaces.map((workspace) => (
    <Row
      key={workspace.workspace_id}
      workspace={workspace}
      notes={[roleNames[workspace.role], alike(workspace.name) && host]}
      current={workspace.workspace_id === current.workspace_id}
      open={() => enter(workspace)}
    />
  ));
  const others = (one: Elsewhere) => {
    const { connection, known, state, unfinished } = one;
    // Without a workspace to name, it says why.
    if (!known?.workspaces.length)
      return (
        <Row
          key={connection.id}
          workspace={{ name: one.host }}
          notes={[describeState(one), unsaved(unfinished)]}
          open={() => desktop!.open(connection)}
        />
      );
    const rows = known.workspaces.map((workspace) => (
      <Row
        key={connection.id + workspace.workspace_id}
        workspace={workspace}
        notes={[
          roleNames[workspace.role],
          alike(workspace.name) && one.host,
          state !== "signed_in" && describeState(one).toLowerCase(),
          unsavedIn(unfinished, workspace.membership_id),
        ]}
        open={() => goElsewhere(desktop!, connection, known.actor, workspace)}
      />
    ));
    // Their pictures are at that instance, for the account that this person has there.
    const source = { ...desktop!.sessionOf(connection), actor: known.actor };
    return (
      <PictureSource key={connection.id} value={source}>
        {rows}
      </PictureSource>
    );
  };
  return (
    <>
      {/* In the order they were added, whichever is on screen. */}
      {desktop
        ? desktop.connections.map((connection) => {
            const one = elsewhere.list.find((e) => e.connection.id === connection.id);
            return one ? others(one) : own;
          })
        : own}
      <Menu.Separator className="my-1 h-px bg-hair" />
      <Menu.Item onClick={join} className={way}>
        <Link2 className="size-4" aria-hidden />
        Join a workspace
      </Menu.Item>
      {canCreate && (
        <Menu.Item onClick={create} className={way}>
          <Plus className="size-4" aria-hidden />
          New workspace
        </Menu.Item>
      )}
      {desktop && (
        <Menu.Item onClick={desktop.manage} className={way}>
          <Server className="size-4" aria-hidden />
          Connections
        </Menu.Item>
      )}
    </>
  );
}

function Row({
  workspace,
  notes,
  current = false,
  open,
}: {
  workspace: { name: string; picture?: string | null };
  notes: (string | false | undefined)[];
  current?: boolean;
  open: () => void;
}) {
  return (
    <Menu.Item
      onClick={open}
      className="flex min-h-(--pick-row) cursor-pointer items-center gap-2.5 rounded-lg px-2 py-(--pick-y) outline-none data-highlighted:bg-muted"
    >
      <WorkspacePicture
        workspace={workspace}
        className="size-(--pick-mark) rounded-lg text-(length:--pick-letter) font-semibold"
      />
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-medium">{workspace.name}</span>
        <span className="text-xs wrap-anywhere text-text-2">
          {notes.filter(Boolean).join(" · ")}
        </span>
      </span>
      {current && <Check className="ml-auto size-4 shrink-0" aria-label="Current" />}
    </Menu.Item>
  );
}
