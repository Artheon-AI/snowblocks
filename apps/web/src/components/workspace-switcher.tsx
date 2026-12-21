import { Menu } from "@base-ui/react/menu";
import type { components } from "@snowblocks/api-client";
import { Check, ChevronsUpDown, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";

type Workspace = components["schemas"]["Workspace"];

export default function WorkspaceSwitcher({
  workspaces,
  workspaceId,
  canCreate,
  enter,
  create,
  refresh,
}: {
  workspaces: Workspace[];
  workspaceId: string | undefined;
  canCreate: boolean;
  enter: (workspace: Workspace) => void;
  create: () => void;
  refresh: () => void;
}) {
  return (
    <Menu.Root
      onOpenChange={(open) => {
        if (open) refresh();
      }}
    >
      <Menu.Trigger render={<Button variant="outline" className="h-11 justify-between" />}>
        Switch workspace <ChevronsUpDown aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={4} align="start">
          <Menu.Popup className="max-h-(--available-height) w-(--anchor-width) overflow-y-auto rounded-xl border border-hair bg-popover p-1 shadow-(--sh-pop)">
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
                {workspace.workspace_id === workspaceId && (
                  <Check className="ml-auto size-4 shrink-0" aria-label="Current" />
                )}
              </Menu.Item>
            ))}
            {canCreate && (
              <>
                <Menu.Separator className="my-1 h-px bg-hair" />
                <Menu.Item
                  onClick={create}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 outline-none data-highlighted:bg-muted"
                >
                  <Plus className="size-4" aria-hidden />
                  New workspace
                </Menu.Item>
              </>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
