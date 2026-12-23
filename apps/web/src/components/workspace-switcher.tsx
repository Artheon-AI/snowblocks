import { Menu } from "@base-ui/react/menu";
import type { components } from "@snowblocks/api-client";
import { Check, ChevronDown, Link2, Plus } from "lucide-react";

type Workspace = components["schemas"]["Workspace"];

export default function WorkspaceSwitcher({
  workspaces,
  current,
  canCreate,
  enter,
  create,
  join,
  refresh,
}: {
  workspaces: Workspace[];
  current: Workspace;
  canCreate: boolean;
  enter: (workspace: Workspace) => void;
  create: () => void;
  /** Use an invitation link. */
  join: () => void;
  refresh: () => void;
}) {
  return (
    <Menu.Root
      onOpenChange={(open) => {
        if (open) refresh();
      }}
    >
      <Menu.Trigger
        aria-label={current.name + ", Switch workspace"}
        className="press flex h-11 min-w-0 max-w-full items-center gap-2 rounded-lg px-2 text-base font-semibold tracking-tight hover:bg-(--wash-on) aria-expanded:bg-(--wash-on) sm:h-8"
      >
        <span
          aria-hidden
          className="grid size-5 shrink-0 place-items-center rounded-md bg-(--p-slate) text-xs text-white"
        >
          {Array.from(current.name)[0]}
        </span>
        <span className="truncate">{current.name}</span>
        <ChevronDown className="size-3.5 shrink-0 text-icon" aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={4} align="start">
          <Menu.Popup className="max-h-(--available-height) w-80 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-xl border border-hair bg-popover p-1 shadow-(--sh-pop)">
            {workspaces.map((workspace) => (
              <Menu.Item
                key={workspace.workspace_id}
                onClick={() => enter(workspace)}
                className="flex min-h-12 cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 outline-none data-highlighted:bg-muted"
              >
                <span
                  aria-hidden
                  className="grid size-8 shrink-0 place-items-center rounded-lg bg-(--p-slate) font-semibold text-white"
                >
                  {Array.from(workspace.name)[0]}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-medium">{workspace.name}</span>
                  <span className="text-xs text-text-2 capitalize">{workspace.role}</span>
                </span>
                {workspace.workspace_id === current.workspace_id && (
                  <Check className="ml-auto size-4 shrink-0" aria-label="Current" />
                )}
              </Menu.Item>
            ))}
            <Menu.Separator className="my-1 h-px bg-hair" />
            <Menu.Item
              onClick={join}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 outline-none data-highlighted:bg-muted"
            >
              <Link2 className="size-4" aria-hidden />
              Join a workspace
            </Menu.Item>
            {canCreate && (
              <Menu.Item
                onClick={create}
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 outline-none data-highlighted:bg-muted"
              >
                <Plus className="size-4" aria-hidden />
                New workspace
              </Menu.Item>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
