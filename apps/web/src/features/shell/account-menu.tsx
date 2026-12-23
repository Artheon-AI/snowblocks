import { Menu } from "@base-ui/react/menu";
import { useQueryClient } from "@tanstack/react-query";
import { Keyboard, LogOut, Monitor, Moon, RotateCcw, Sun } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";

import { MenuItem, menuItem, MenuRule, menuSurface } from "@/components/menu";
import { tile } from "@/features/rail/rail-blocks";
import type { Navigation } from "@/features/tabs/use-navigation";
import { WorkspaceSubmenu, type Switcher } from "@/features/workspace/workspace-switcher";
import { useInstanceHost } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { useLosing } from "@/sync/unsaved";
import type { LoggingOut } from "./log-out";

const darkSystem = matchMedia("(prefers-color-scheme: dark)");
function onSystemTheme(changed: () => void) {
  darkSystem.addEventListener("change", changed);
  return () => darkSystem.removeEventListener("change", changed);
}

/** Who is signed in, and what is about them and not about the page. */
export function AccountMenu({
  username,
  switcher,
  nav,
  pick,
  settings,
  resetRail,
  logOut,
  shown,
}: {
  username: string;
  switcher: Switcher;
  nav: Navigation;
  pick: Navigation["go"];
  /** Both return to the control they are given. */
  settings: (opener: Element | null) => void;
  /** Missing while there is nothing to reset. */
  resetRail: ((opener: Element | null) => void) | undefined;
  logOut: LoggingOut;
  /** Whether the menu is open, and says itself how logging out goes. */
  shown: (open: boolean) => void;
}) {
  const instanceHost = useInstanceHost();
  const systemIsDark = useSyncExternalStore(onSystemTheme, () => darkSystem.matches);
  const dark = nav.theme === "dark" || (nav.theme === "system" && systemIsDark);
  const losing = useLosing(useQueryClient());
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const told = useEffectEvent(shown);
  useEffect(() => {
    if (!open) return;
    told(true);
    return () => told(false);
  }, [open]);
  return (
    <Menu.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // They have read it here.
        if (!next && logOut.failed && !logOut.asked) logOut.dismiss();
      }}
    >
      <Menu.Trigger ref={trigger} aria-label={username + ", account menu"} className={tile}>
        <span className="relative grid size-(--rail-avatar) place-items-center rounded-full bg-(--wash-press) text-(length:--rail-avatar-letter) leading-[1.4] font-semibold text-foreground uppercase">
          {Array.from(username)[0]}
          <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-frame bg-mark-green" />
        </span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" side="right" sideOffset={8} collisionPadding={8}>
          <Menu.Popup className={menuSurface}>
            <Menu.Group>
              <Menu.GroupLabel className="flex flex-col px-2 py-(--space-1-5)">
                <strong className="truncate">{username}</strong>
                <span className="truncate text-xs text-text-2">{instanceHost}</span>
              </Menu.GroupLabel>
              <MenuRule />
              <WorkspaceSubmenu {...switcher} />
              <MenuItem onClick={() => pick("shortcuts")}>
                <Keyboard aria-hidden />
                Keyboard shortcuts
              </MenuItem>
              <MenuItem onClick={() => nav.setTheme(dark ? "light" : "dark")}>
                {dark ? <Sun aria-hidden /> : <Moon aria-hidden />}
                {dark ? "Light theme" : "Dark theme"}
              </MenuItem>
              <MenuItem onClick={() => settings(trigger.current)}>
                <Monitor aria-hidden />
                Manage sessions
              </MenuItem>
              <MenuItem
                className={cn(menuItem, "data-disabled:opacity-45")}
                disabled={!resetRail}
                onClick={() => resetRail?.(trigger.current)}
              >
                <RotateCcw aria-hidden />
                Reset your rail…
              </MenuItem>
            </Menu.Group>
            <MenuRule />
            {logOut.failed && !logOut.asked && (
              <p role="alert" className="px-2 py-(--space-1-5) text-pretty text-destructive">
                Could not confirm that you are logged out. Try again.
              </p>
            )}
            {losing && (
              <p id="lost-by-logging-out" className="px-2 py-(--space-1-5) text-pretty">
                {losing}
              </p>
            )}
            {/* It stays open until the answer is there. */}
            <MenuItem
              closeOnClick={false}
              aria-describedby={losing ? "lost-by-logging-out" : undefined}
              onClick={logOut.start}
            >
              <LogOut aria-hidden />
              {logOut.asked ? "Logging out…" : "Log out"}
            </MenuItem>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
