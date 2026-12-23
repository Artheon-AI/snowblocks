import { Dialog } from "@base-ui/react/dialog";
import { Building2, Plus, Server, Settings, UserRound } from "lucide-react";
import { useId, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import type { Navigation } from "@/features/tabs/use-navigation";
import type { Switcher } from "@/features/workspace/workspace-switcher";
import { useDesktop, useInstanceHost } from "@/lib/desktop";
import { looks, type useLook } from "@/lib/look";
import { Close, frame } from "./window-frame";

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
  details,
  sessions,
  team,
  accounts,
  nav,
  look,
  switcher,
  finalFocus,
}: {
  scope: Scope;
  setScope: (scope: Scope) => void;
  username: string;
  /** What the workspace is called and who this person is in it. */
  details: ReactNode;
  sessions: ReactNode;
  team: ReactNode;
  /** Everyone's accounts, for whoever looks after the instance. */
  accounts: ReactNode;
  nav: Navigation;
  look: ReturnType<typeof useLook>;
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
      <header className="flex h-(--head-h) shrink-0 items-center justify-between px-(--space-4)">
        <Dialog.Title className="flex items-center gap-2 font-semibold">
          <Settings className="size-4 text-icon" />
          Settings
        </Dialog.Title>
        <Close label="Close settings" />
      </header>
      <nav
        aria-label="Settings scope"
        className="flex shrink-0 items-center overflow-x-auto border-b border-hair px-[calc(var(--space-4)-8px)]"
      >
        {Object.entries(scopes).map(([name, Icon]) => (
          <button
            type="button"
            key={name}
            aria-current={scope === name}
            className="relative flex h-11 shrink-0 items-center gap-1.5 px-2.5 text-text-2 hover:text-foreground aria-current:font-medium aria-current:text-foreground aria-current:after:absolute aria-current:after:inset-x-2.5 aria-current:after:bottom-0 aria-current:after:h-0.5 aria-current:after:bg-foreground max-sm:px-1.5 max-sm:aria-current:after:inset-x-1.5 sm:h-(--strip-h)"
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
      <div
        key={scope}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-(--space-6) sm:py-(--space-7)"
      >
        <div className="mx-auto flex max-w-[39rem] flex-col gap-(--space-7)">
          {scope === "You" ? (
            <>
              <section className="flex flex-col gap-(--space-2)">
                <h2 className="type-title text-lg">Appearance</h2>
                <div className="surface-card divide-y divide-hair rounded-xl px-(--space-4)">
                  <Choice
                    name="Theme"
                    options={["system", "light", "dark"]}
                    value={nav.theme}
                    choose={nav.setTheme}
                  />
                  <Choice
                    name="Look"
                    hint="Compact fits more on the screen. A narrow window stays the same."
                    options={looks}
                    value={look.now}
                    choose={look.set}
                  />
                </div>
              </section>
              <div className="flex flex-col gap-(--space-2)">
                <p className="wrap-anywhere text-text-2">
                  Signed in as <strong>{username}</strong>
                </p>
                {sessions}
              </div>
            </>
          ) : scope === "Workspace" ? (
            <>
              {details}
              {team}
            </>
          ) : (
            <>
              <section className="flex flex-col gap-(--space-3)">
                <h2 className="type-title text-lg">Snowblocks instance</h2>
                <div className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-xl p-(--space-4)">
                  <div>
                    <p className="font-medium wrap-anywhere">{instanceHost}</p>
                    <p className="text-text-2">
                      {canCreate ? "You’re the administrator" : "You have an account here"}
                    </p>
                  </div>
                  {canCreate && (
                    <Button variant="outline" className="max-sm:h-11" onClick={create}>
                      <Plus data-icon="inline-start" />
                      New workspace
                    </Button>
                  )}
                </div>
                {desktop && (
                  <div className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-xl p-(--space-4)">
                    <p className="font-medium">Connections</p>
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

/** One of a few ways this device can show things. */
function Choice<Value extends string>({
  name,
  hint,
  options,
  value,
  choose,
}: {
  name: string;
  hint?: string;
  options: readonly Value[];
  value: Value;
  choose: (value: Value) => void;
}) {
  const hintId = useId();
  return (
    <fieldset
      aria-describedby={hint && hintId}
      className="flex flex-wrap items-center justify-between gap-2 py-(--space-4)"
    >
      <legend className="sr-only">{name}</legend>
      <div>
        <p>{name} on this device</p>
        {hint && (
          <p id={hintId} className="text-text-2">
            {hint}
          </p>
        )}
      </div>
      <div className="flex rounded-lg bg-(--wash) p-0.5">
        {options.map((option) => (
          <label
            key={option}
            className="flex h-10 cursor-pointer items-center rounded-md px-3 capitalize has-checked:bg-panel has-checked:font-medium has-checked:shadow-(--sh-card) has-focus-visible:outline-2 sm:h-(--ctl-sm)"
          >
            <input
              className="sr-only"
              type="radio"
              name={name.toLowerCase()}
              checked={value === option}
              onChange={() => choose(option)}
            />
            {option.charAt(0).toUpperCase() + option.slice(1)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
