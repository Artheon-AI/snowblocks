// PROTOTYPE ONLY. The workspace menu.
// One client connects to several instances, so workspaces are listed under their instance
// together with the account that is signed in there.
import { Check, LogIn, Monitor, Plus, Server, Settings2, UserPlus } from "lucide-react";
import type { ReactElement } from "react";

import { cn } from "@/lib/utils";

import { INSTANCES, WORKSPACES } from "../data";
import { openOverlay, openSettings, switchWorkspace, useWorkspace } from "../nav";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { WorkspaceAvatar } from "./identity";

/** Everything the workspace menu lists, for use inside any dropdown. */
export function WorkspaceMenuItems() {
  const { workspace: current } = useWorkspace();
  return (
    <>
      {INSTANCES.map((instance, index) => {
        const workspaces = WORKSPACES.filter((workspace) => workspace.instance === instance.id);
        const signedOut = instance.status === "signed-out";
        return (
          <DropdownMenuGroup key={instance.id}>
            {index > 0 && <DropdownMenuSeparator />}
            <DropdownMenuLabel className="flex items-center gap-2 font-normal">
              {instance.kind === "local" ? (
                <Monitor className="size-3.5 min-w-3" />
              ) : (
                <Server className="size-3.5 min-w-3" />
              )}
              <span className="truncate">{instance.host}</span>
              <span
                className={cn("ml-auto text-muted-foreground", signedOut ? "shrink-0" : "truncate")}
              >
                {signedOut ? "Signed out" : instance.account.email}
              </span>
            </DropdownMenuLabel>
            {workspaces.map((workspace) => {
              const shortcut = WORKSPACES.indexOf(workspace) + 1;
              return (
                <DropdownMenuItem
                  key={workspace.id}
                  onClick={() => switchWorkspace(workspace.id)}
                  className="gap-2.5"
                >
                  <WorkspaceAvatar
                    workspace={workspace}
                    className={cn(signedOut && "opacity-50")}
                  />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-medium">{workspace.name}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {signedOut
                        ? "Sign in to open"
                        : `${workspace.role}, ${String(workspace.members)} ${workspace.members === 1 ? "person" : "people"}`}
                    </span>
                  </span>
                  {workspace.id === current.id ? (
                    <Check className="ml-auto size-4" />
                  ) : signedOut ? (
                    <LogIn className="ml-auto size-4 text-muted-foreground" />
                  ) : (
                    <DropdownMenuShortcut>⌃{shortcut}</DropdownMenuShortcut>
                  )}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuGroup>
        );
      })}
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem onClick={() => openOverlay("new-workspace")}>
          <Plus />
          New workspace
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => openSettings("you/instances")}>
          <Server />
          Connect another instance
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem onClick={() => openSettings("workspace/general")}>
          <Settings2 />
          {current.name} settings
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => openOverlay("invite")}>
          <UserPlus />
          Invite people
        </DropdownMenuItem>
      </DropdownMenuGroup>
    </>
  );
}

/** Wrap any trigger element to open the workspace menu from it. */
export function WorkspaceMenu({
  trigger,
  side = "bottom",
  align = "start",
  alignOffset = 0,
}: {
  trigger: ReactElement;
  side?: "bottom" | "right" | "top";
  align?: "start" | "center" | "end";
  alignOffset?: number;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent
        side={side}
        align={align}
        alignOffset={alignOffset}
        className="w-(--pick-w)"
      >
        <WorkspaceMenuItems />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
