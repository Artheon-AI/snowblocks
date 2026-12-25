// PROTOTYPE ONLY. The workspace switcher: every workspace someone can go to and the ways to more.
// A browser shows one instance. The desktop app knows several, so there the list also holds the
// workspaces of the others, and says which of them wants a sign-in first.
import { Check, ChevronDown, Link2, Plus, Server } from "lucide-react";

import { INSTANCES, WORKSPACES, type Workspace } from "../data";
import { openOverlay, roleIn, switchWorkspace, useAdministrator, useWorkspace } from "../nav";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { WorkspaceAvatar } from "./identity";

function Row({ workspace, current }: { workspace: Workspace; current: Workspace }) {
  const instance = INSTANCES.find((entry) => entry.id === workspace.instance);
  const role = useProto((s) => roleIn(s, workspace));
  const elsewhere = workspace.instance !== current.instance;
  const notes = [
    role,
    elsewhere && (instance?.kind === "local" ? "this machine" : instance?.host),
    instance?.status === "signed-out" && "signed out",
  ];
  return (
    <DropdownMenuItem
      onClick={() => switchWorkspace(workspace.id)}
      className="min-h-(--pick-row) gap-2.5 py-(--pick-y)"
    >
      <WorkspaceAvatar workspace={workspace} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-medium">{workspace.name}</span>
        <span className="text-xs wrap-anywhere text-text-2">
          {notes.filter(Boolean).join(" · ")}
        </span>
      </span>
      {workspace.id === current.id && (
        <Check className="ml-auto size-4 shrink-0" aria-label="Current" />
      )}
    </DropdownMenuItem>
  );
}

/** Everything the switcher lists, for use inside any dropdown. */
export function WorkspaceMenuItems() {
  const { workspace: current } = useWorkspace();
  const desktop = useTweak("host") === "app";
  const administrator = useAdministrator();
  return (
    <>
      {WORKSPACES.filter((entry) => desktop || entry.instance === current.instance).map((entry) => (
        <Row key={entry.id} workspace={entry} current={current} />
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={() => openOverlay("entry/paste-link")}>
        <Link2 />
        Join a workspace
      </DropdownMenuItem>
      {administrator && (
        <DropdownMenuItem onClick={() => openOverlay("new-workspace")}>
          <Plus />
          New workspace
        </DropdownMenuItem>
      )}
      {desktop && (
        <DropdownMenuItem onClick={() => openOverlay("entry/connections")}>
          <Server />
          Connections
        </DropdownMenuItem>
      )}
    </>
  );
}

/** The workspace's name at the top of a page. It opens the switcher. */
export function WorkspaceTitle() {
  const { workspace } = useWorkspace();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label={`${workspace.name}, Switch workspace`}
            className="press -ml-4 flex h-(--ctl) min-w-0 items-center gap-2 rounded-lg px-2 text-base font-semibold tracking-tight hover:bg-(--wash-on) aria-expanded:bg-(--wash-on)"
          >
            <WorkspaceAvatar workspace={workspace} size="sm" />
            <span className="truncate">{workspace.name}</span>
            <ChevronDown className="size-3.5 shrink-0 text-icon" />
          </button>
        }
      />
      <DropdownMenuContent align="start" sideOffset={4} className="w-(--pick-w)">
        <WorkspaceMenuItems />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
