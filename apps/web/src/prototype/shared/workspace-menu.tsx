// PROTOTYPE ONLY. The workspace menu.
// One client connects to several instances, so workspaces are listed under their instance
// together with the account that is signed in there.
import {
  Check,
  ChevronsUpDown,
  LogIn,
  Monitor,
  Plus,
  Server,
  Settings2,
  UserPlus,
} from "lucide-react";
import type { ReactElement } from "react";

import { cn } from "@/lib/utils";

import { INSTANCES, WORKSPACES, type Workspace } from "../data";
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
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { WorkspaceAvatar } from "./identity";

/** Wrap any trigger element to open the workspace menu from it. */
export function WorkspaceMenu({
  trigger,
  side = "bottom",
  align = "start",
}: {
  trigger: ReactElement;
  side?: "bottom" | "right" | "top";
  align?: "start" | "center" | "end";
}) {
  const { workspace: current } = useWorkspace();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent side={side} align={align} className="w-80">
        {INSTANCES.map((instance, index) => {
          const workspaces = WORKSPACES.filter((workspace) => workspace.instance === instance.id);
          const signedOut = instance.status === "signed-out";
          return (
            <DropdownMenuGroup key={instance.id}>
              {index > 0 && <DropdownMenuSeparator />}
              <DropdownMenuLabel className="flex items-center gap-2 font-normal">
                {instance.kind === "local" ? (
                  <Monitor className="size-3.5" />
                ) : (
                  <Server className="size-3.5" />
                )}
                <span className="truncate">{instance.host}</span>
                <span className="ml-auto truncate text-muted-foreground">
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The default trigger: avatar, name and a chevron. Shells may draw their own instead. */
export function WorkspaceButton({ className, compact }: { className?: string; compact?: boolean }) {
  const { workspace, instance } = useWorkspace();
  return (
    <WorkspaceMenu
      trigger={
        <button
          type="button"
          className={cn(
            "flex h-9 min-w-0 items-center gap-2 rounded-lg px-1.5 text-left text-sm outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-sidebar-accent",
            className,
          )}
        >
          <WorkspaceAvatar workspace={workspace} />
          {!compact && (
            <>
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="truncate font-semibold">{workspace.name}</span>
                <span className="truncate text-[11px] text-muted-foreground">{instance.host}</span>
              </span>
              <ChevronsUpDown className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
            </>
          )}
        </button>
      }
    />
  );
}

/** Alternative to the menu: every workspace as an icon in a rail on the far left. */
