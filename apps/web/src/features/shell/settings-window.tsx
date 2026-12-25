import { Dialog } from "@base-ui/react/dialog";
import { Building2, Plus, Server, Settings, UserRound } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { PersonPicture, type Person } from "@/components/person";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { Close, Window } from "@/components/window";
import type { Switcher } from "@/features/workspace/workspace-switcher";
import type { useLook, useTheme } from "@/lib/appearance";
import { useDesktop, useInstanceHost } from "@/lib/desktop";

export type Scope = "You" | "Workspace" | "Snowblocks instance";
export const scopes = {
  You: UserRound,
  Workspace: Building2,
  "Snowblocks instance": Server,
};
/** The first page of each scope has its name. */
export type SettingsPage = Scope | "Blocks";
export function SettingsWindow({
  page,
  setPage,
  person,
  details,
  sessions,
  team,
  blocks,
  instance,
  theme,
  look,
  switcher,
  ...focus
}: {
  page: SettingsPage;
  setPage: (page: SettingsPage) => void;
  person: Person;
  /** What the workspace is called and who this person is in it. */
  details: ReactNode;
  sessions: ReactNode;
  team: ReactNode;
  /** The blocks of the workspace, for whoever may change them. */
  blocks: ReactNode;
  /** About the instance itself, such as its address. */
  instance: ReactNode;
  theme: ReturnType<typeof useTheme>;
  look: ReturnType<typeof useLook>;
  switcher: Switcher;
} & Pick<ComponentProps<typeof Window>, "initialFocus" | "finalFocus">) {
  const { current, canCreate, create } = switcher;
  const desktop = useDesktop();
  const instanceHost = useInstanceHost();
  // It goes with the role that it needs.
  const inBlocks = page === "Blocks" && !!blocks;
  const scope = page === "Blocks" ? "Workspace" : page;
  return (
    <Window {...focus} className="sm:max-w-[min(72rem,calc(100vw-5rem))]">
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
            onClick={() => setPage(name as Scope)}
          >
            {name === "Snowblocks instance" ? (
              <Icon aria-hidden className="size-4 max-sm:hidden" />
            ) : name === "You" ? (
              <PersonPicture
                person={person}
                className="size-4 text-[9px] font-semibold max-sm:hidden"
              />
            ) : (
              <span
                aria-hidden
                className="grid size-4 place-items-center rounded-sm bg-(--p-slate) text-[9px] font-semibold text-white max-sm:hidden"
              >
                {Array.from(current.name)[0]}
              </span>
            )}
            {name}
          </button>
        ))}
      </nav>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {scope === "Workspace" && blocks && (
          <nav
            aria-label="Workspace pages"
            className="flex shrink-0 gap-0.5 overflow-x-auto border-hair px-3 py-(--space-1-5) max-md:border-b md:w-52 md:flex-col md:border-r md:px-2 md:py-(--space-3)"
          >
            {(["Workspace", "Blocks"] as const).map((name) => (
              <button
                type="button"
                key={name}
                aria-current={inBlocks === (name === "Blocks") ? "page" : undefined}
                onClick={() => setPage(name)}
                className="flex h-11 shrink-0 items-center rounded-lg px-2.5 text-left whitespace-nowrap text-text-2 hover:bg-(--wash-hover) hover:text-foreground aria-[current=page]:bg-(--wash-on) aria-[current=page]:font-medium aria-[current=page]:text-foreground sm:h-(--row-h)"
              >
                {name === "Workspace" ? "General" : name}
              </button>
            ))}
          </nav>
        )}
        <div
          key={inBlocks ? "Blocks" : scope}
          className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-5 sm:px-(--space-6) sm:py-(--space-7)"
        >
          <div className="mx-auto flex max-w-[39rem] flex-col gap-(--space-7)">
            {scope === "You" ? (
              <>
                <section className="flex flex-col gap-(--space-2)">
                  <h2 className="type-title text-lg">Appearance</h2>
                  <div className="surface-card divide-y divide-hair rounded-xl px-(--space-4)">
                    <Choice name="Theme" {...theme} />
                    <Choice name="Look" {...look} />
                  </div>
                </section>
                <div className="flex flex-col gap-(--space-2)">
                  <p className="wrap-anywhere text-text-2">
                    Signed in as <strong>{person.username}</strong>
                  </p>
                  {sessions}
                </div>
              </>
            ) : inBlocks ? (
              blocks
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
                {instance}
              </>
            )}
          </div>
        </div>
      </div>
    </Window>
  );
}

/** One of a few ways this device can show things. */
function Choice<Value extends string>({
  name,
  options,
  now,
  set,
}: {
  name: string;
  options: readonly Value[];
  now: Value;
  set: (value: Value) => void;
}) {
  return (
    <fieldset className="flex flex-wrap items-center justify-between gap-2 py-(--space-4)">
      <legend className="sr-only">{name}</legend>
      <p>{name} on this device</p>
      <Segmented
        name={name.toLowerCase()}
        options={options.map((option) => [
          option,
          option.charAt(0).toUpperCase() + option.slice(1),
        ])}
        now={now}
        set={set}
      />
    </fieldset>
  );
}
