import { Dialog } from "@base-ui/react/dialog";
import { Building2, Plus, Server, Settings, UserRound } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import type { Navigation } from "@/features/tabs/use-navigation";
import type WorkspaceSwitcher from "@/features/workspace/workspace-switcher";
import { onlyThisComputer } from "@/lib/address";
import { useDesktop, useInstanceHost } from "@/lib/desktop";
import { Close, frame } from "./window-frame";

export type Switcher = Parameters<typeof WorkspaceSwitcher>[0];
export type Scope = "You" | "Workspace" | "Snowblocks instance";
export const scopes = {
  You: UserRound,
  Workspace: Building2,
  "Snowblocks instance": Server,
};
export function SettingsWindow({
  scope,
  setScope,
  username,
  sessions,
  team,
  accounts,
  nav,
  switcher,
  finalFocus,
}: {
  scope: Scope;
  setScope: (scope: Scope) => void;
  username: string;
  sessions: ReactNode;
  team: ReactNode;
  /** Everyone's accounts, for whoever looks after the instance. */
  accounts: ReactNode;
  nav: Navigation;
  switcher: Switcher;
  finalFocus: () => HTMLElement | false | null;
}) {
  const { current, canCreate, create } = switcher;
  const desktop = useDesktop();
  const instanceHost = useInstanceHost();
  return (
    <Dialog.Popup
      finalFocus={finalFocus}
      className={
        frame +
        " top-1/2 h-dvh -translate-y-1/2 sm:h-[min(88dvh,52rem)] sm:max-w-[min(72rem,calc(100vw-5rem))]"
      }
    >
      <header className="flex h-12 shrink-0 items-center justify-between px-4">
        <Dialog.Title className="flex items-center gap-2 font-semibold">
          <Settings className="size-4 text-icon" />
          Settings
        </Dialog.Title>
        <Close label="Close settings" />
      </header>
      <nav
        aria-label="Settings scope"
        className="flex shrink-0 items-center overflow-x-auto border-b border-hair px-2"
      >
        {Object.entries(scopes).map(([name, Icon]) => (
          <button
            type="button"
            key={name}
            aria-current={scope === name}
            className="relative flex h-11 shrink-0 items-center gap-1.5 px-2.5 text-text-2 hover:text-foreground aria-current:font-medium aria-current:text-foreground aria-current:after:absolute aria-current:after:inset-x-2.5 aria-current:after:bottom-0 aria-current:after:h-0.5 aria-current:after:bg-foreground max-sm:px-1.5 sm:h-9"
            onClick={() => setScope(name as Scope)}
          >
            {name === "Snowblocks instance" ? (
              <Icon aria-hidden className="size-4 max-sm:hidden" />
            ) : (
              <span
                aria-hidden
                className={
                  name === "You"
                    ? "grid size-4 place-items-center rounded-full bg-(--wash-press) text-[9px] font-semibold uppercase max-sm:hidden"
                    : "grid size-4 place-items-center rounded-sm bg-(--p-slate) text-[9px] font-semibold text-white max-sm:hidden"
                }
              >
                {Array.from(name === "You" ? username : current.name)[0]}
              </span>
            )}
            {name}
          </button>
        ))}
      </nav>
      <div key={scope} className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-7">
        <div className="mx-auto flex max-w-[39rem] flex-col gap-7">
          {scope === "You" ? (
            <>
              <section className="flex flex-col gap-2">
                <h2 className="type-title text-xl">Appearance</h2>
                <fieldset className="surface-card flex flex-wrap items-center justify-between gap-2 rounded-xl p-4">
                  <legend className="sr-only">Theme</legend>
                  <span>Theme on this device</span>
                  <div className="flex rounded-lg bg-(--wash) p-0.5">
                    {(["system", "light", "dark"] as const).map((value) => (
                      <label
                        key={value}
                        className="flex h-10 cursor-pointer items-center rounded-md px-3 capitalize has-checked:bg-panel has-checked:font-medium has-checked:shadow-(--sh-card) has-focus-visible:outline-2 sm:h-7"
                      >
                        <input
                          className="sr-only"
                          type="radio"
                          name="theme"
                          checked={nav.theme === value}
                          onChange={() => nav.setTheme(value)}
                        />
                        {value.charAt(0).toUpperCase() + value.slice(1)}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </section>
              <div className="flex flex-col gap-2">
                <p className="wrap-anywhere text-text-2">
                  Signed in as <strong>{username}</strong>
                </p>
                {sessions}
              </div>
            </>
          ) : scope === "Workspace" ? (
            <>
              <section className="flex flex-col gap-3">
                <h2 className="type-title text-lg">Workspace details</h2>
                <dl className="surface-card divide-y divide-hair rounded-xl px-4">
                  <div className="flex justify-between gap-4 py-3">
                    <dt>Name</dt>
                    <dd className="text-right font-medium wrap-anywhere">{current.name}</dd>
                  </div>
                  <div className="flex justify-between gap-4 py-3">
                    <dt>Your role</dt>
                    <dd className="font-medium capitalize">{current.role}</dd>
                  </div>
                </dl>
              </section>
              {team}
            </>
          ) : (
            <>
              <section className="flex flex-col gap-3">
                <h2 className="type-title text-lg">Snowblocks instance</h2>
                <div className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-xl p-4">
                  <div>
                    <p className="font-medium wrap-anywhere">{instanceHost}</p>
                    <p className="text-text-2">
                      {canCreate ? "Instance administrator" : "User account"}
                    </p>
                    {onlyThisComputer("https://" + instanceHost) && (
                      <p className="mt-2 text-text-2">
                        Only this computer can open this address. Phones and teammates need the
                        instance at an HTTPS address they can reach.
                      </p>
                    )}
                  </div>
                  {canCreate && (
                    <Button variant="outline" className="max-sm:h-11" onClick={create}>
                      <Plus data-icon="inline-start" />
                      New workspace
                    </Button>
                  )}
                </div>
                {desktop && (
                  <div className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-xl p-4">
                    <div>
                      <p className="font-medium">Connections</p>
                      <p className="text-text-2">Use several Snowblocks instances in this app.</p>
                    </div>
                    <Button variant="outline" className="max-sm:h-11" onClick={desktop.manage}>
                      Manage connections
                    </Button>
                  </div>
                )}
              </section>
              {accounts}
            </>
          )}
        </div>
      </div>
    </Dialog.Popup>
  );
}
