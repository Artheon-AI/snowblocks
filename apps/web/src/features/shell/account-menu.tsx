import { Menu } from "@base-ui/react/menu";
import { useQueryClient } from "@tanstack/react-query";
import { Keyboard, LogOut, Moon, Sun } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";

import { MenuItem, MenuRule, menuSurface } from "@/components/menu";
import { PersonName, PersonPicture, type Pictured } from "@/components/person";
import { PhoneAddress } from "@/features/address/address-menu";
import type { useAddresses } from "@/features/address/queries";
import { tile } from "@/features/rail/rail-blocks";
import type { Navigation } from "@/features/tabs/use-navigation";
import { WorkspaceSubmenu, type Switcher } from "@/features/workspace/workspace-switcher";
import type { useTheme } from "@/lib/appearance";
import { useInstanceHost } from "@/lib/desktop";
import { useLosing } from "@/sync/unsaved";
import type { LoggingOut } from "./log-out";

const darkSystem = matchMedia("(prefers-color-scheme: dark)");
function onSystemTheme(changed: () => void) {
  darkSystem.addEventListener("change", changed);
  return () => darkSystem.removeEventListener("change", changed);
}

/** Who is signed in, and what is about them and not about the page. */
export function AccountMenu({
  person,
  switcher,
  theme,
  pick,
  logOut,
  addresses,
  shown,
}: {
  person: Pictured;
  switcher: Switcher;
  theme: ReturnType<typeof useTheme>;
  pick: Navigation["go"];
  logOut: LoggingOut;
  addresses: ReturnType<typeof useAddresses>;
  /** Whether the menu is open, and says itself how logging out goes. */
  shown: (open: boolean) => void;
}) {
  const instanceHost = useInstanceHost();
  const systemIsDark = useSyncExternalStore(onSystemTheme, () => darkSystem.matches);
  const dark = theme.now === "dark" || (theme.now === "system" && systemIsDark);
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
      <Menu.Trigger ref={trigger} aria-label={person.name + ", account menu"} className={tile}>
        <span className="relative">
          <PersonPicture
            person={person}
            className="size-(--rail-avatar) text-(length:--rail-avatar-letter) leading-[1.4] font-semibold text-foreground"
          />
          <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-frame bg-mark-green" />
        </span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" side="right" sideOffset={8} collisionPadding={8}>
          <Menu.Popup className={menuSurface}>
            <Menu.Group>
              <Menu.GroupLabel className="flex flex-col px-2 py-(--space-1-5)">
                <PersonName person={person} className="font-semibold" />
                <span className="truncate text-xs text-text-2">{instanceHost}</span>
              </Menu.GroupLabel>
              <MenuRule />
              <WorkspaceSubmenu {...switcher} />
              <PhoneAddress addresses={addresses} />
              <MenuItem onClick={() => pick("shortcuts")}>
                <Keyboard aria-hidden />
                Keyboard shortcuts
              </MenuItem>
              <MenuItem onClick={() => theme.set(dark ? "light" : "dark")}>
                {dark ? <Sun aria-hidden /> : <Moon aria-hidden />}
                {dark ? "Light theme" : "Dark theme"}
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
