import { Dialog } from "@base-ui/react/dialog";
import { Input } from "@base-ui/react/input";
import {
  Building2,
  PanelRight,
  Plus,
  Search,
  Server,
  Settings,
  UserRound,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type WorkspaceSwitcher from "@/components/workspace-switcher";
import { managesTeam } from "@/components/team-settings";
import { onlyThisComputer } from "@/lib/address";
import { useDesktop, useInstanceHost } from "@/lib/desktop";
import type { Navigation } from "./navigation";
import { places } from "./places";

type Switcher = Parameters<typeof WorkspaceSwitcher>[0];
export type Scope = "You" | "Workspace" | "Snowblocks instance";
const scopes = { You: UserRound, Workspace: Building2, "Snowblocks instance": Server };
const frame =
  "fixed left-1/2 flex max-h-dvh w-full -translate-x-1/2 flex-col overflow-hidden bg-popover shadow-(--sh-pop) outline-none sm:rounded-2xl sm:border sm:border-hair";
function Close({ label }: { label: string }) {
  return (
    <Dialog.Close
      aria-label={label}
      className="grid size-11 shrink-0 place-items-center rounded-lg text-icon hover:bg-(--wash-on) hover:text-foreground sm:size-7"
    >
      <X className="size-4" />
    </Dialog.Close>
  );
}
export function SettingsWindow({
  scope,
  setScope,
  username,
  sessions,
  team,
  nav,
  switcher,
}: {
  scope: Scope;
  setScope: (scope: Scope) => void;
  username: string;
  sessions: ReactNode;
  team: ReactNode;
  nav: Navigation;
  switcher: Switcher;
}) {
  const { current, canCreate, create } = switcher;
  const desktop = useDesktop();
  const instanceHost = useInstanceHost();
  return (
    <Dialog.Popup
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
                    <p className="font-medium">Connection</p>
                    <p className="text-text-2">Use this app with an instance at another address.</p>
                  </div>
                  <Button variant="outline" onClick={desktop.change}>
                    Use another address
                  </Button>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </Dialog.Popup>
  );
}
type Result = {
  title: string;
  description: string;
  icon: LucideIcon;
  run: (newTab: boolean) => void;
  place?: boolean;
};
export function SearchWindow({
  nav,
  switcher,
  settings,
  close,
}: {
  nav: Navigation;
  switcher: Switcher;
  settings: (scope: Scope) => void;
  close: () => void;
}) {
  const [preview, setPreview] = useState(true);
  const [query, setQuery] = useState("");
  const [index, select] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const items: Result[] = [
    ...(["home", "help", "shortcuts"] as const).map((place) => ({
      ...places[place],
      place: true,
      run: (newTab: boolean) => {
        close();
        nav.go(place, newTab);
      },
    })),
    ...(["You", "Workspace", "Snowblocks instance"] as const).map((scope) => ({
      title: scope === "You" ? "Personal settings" : scope + " settings",
      description:
        scope === "You"
          ? "Theme and active sessions"
          : scope === "Workspace"
            ? "Workspace name and your role"
            : "Instance address and account",
      icon: scopes[scope],
      run: () => settings(scope),
    })),
    ...switcher.workspaces
      .filter((w) => w.workspace_id !== switcher.current.workspace_id)
      .map((w) => ({
        title: w.name,
        description: "Switch workspace",
        icon: Building2,
        run: () => switcher.enter(w),
      })),
  ];
  if (managesTeam(switcher.current.role))
    items.push({
      title: "Team settings",
      description: "Members and their roles",
      icon: UsersRound,
      run: () => settings("Workspace"),
    });
  if (switcher.canCreate)
    items.push({
      title: "New workspace",
      description: "Create a workspace on this instance",
      icon: Plus,
      run: switcher.create,
    });
  const term = query.trim().toLowerCase();
  const results = items
    .filter((item) => (item.title + " " + item.description).toLowerCase().includes(term))
    .sort(
      (a, b) =>
        Number(b.title.toLowerCase().includes(term)) - Number(a.title.toLowerCase().includes(term)),
    );
  const selected = results[index];
  useLayoutEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [index, query]);
  return (
    <Dialog.Popup
      initialFocus={input}
      className={
        frame + " top-0 sm:top-[14%] sm:max-h-[80dvh] sm:w-[calc(100vw-3rem)] sm:max-w-4xl"
      }
    >
      <Dialog.Title className="sr-only">Search</Dialog.Title>
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-hair pr-2 pl-4">
        <Search className="size-4 shrink-0 text-icon" />
        <Input
          role="combobox"
          aria-label="Search"
          aria-controls="places"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-activedescendant={selected ? "result-" + String(index) : undefined}
          autoComplete="off"
          ref={input}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            select(0);
          }}
          placeholder={"Search " + switcher.current.name}
          className="h-full min-w-0 flex-1 text-base outline-none placeholder:text-text-3 max-sm:text-[1rem]"
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || !results.length) return;
            if (event.key === "Enter") {
              event.preventDefault();
              selected?.run(event.metaKey || event.ctrlKey);
            }
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              select(
                (index + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length,
              );
            }
          }}
        />
        <button
          type="button"
          className="hidden size-7 place-items-center rounded-lg text-icon hover:bg-(--wash-on) sm:grid"
          aria-label="Show preview"
          aria-pressed={preview}
          onClick={() => setPreview(!preview)}
        >
          <PanelRight className="size-4" />
        </button>
        <div className="sm:hidden">
          <Close label="Close search" />
        </div>
      </div>
      <div className="flex h-[min(56dvh,24rem)] min-h-0">
        <div
          role="listbox"
          aria-label="Places and commands"
          id="places"
          ref={list}
          className="min-w-0 flex-1 overflow-y-auto p-2"
        >
          {results.map(({ title, icon: Icon, run }, i) => (
            <button
              type="button"
              tabIndex={-1}
              role="option"
              aria-selected={i === index}
              key={title + String(i)}
              id={"result-" + String(i)}
              onPointerMove={(event) => {
                if (event.pointerType === "mouse") select(i);
              }}
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => run(event.metaKey || event.ctrlKey)}
              className="flex h-11 w-full items-center gap-2.5 rounded-lg px-2 text-left aria-selected:bg-(--wash-on) sm:h-9"
            >
              <Icon className="size-4 shrink-0 text-icon" />
              <span className="truncate">{title}</span>
            </button>
          ))}
          {!results.length && (
            <p role="status" className="p-6 text-center text-text-2">
              No matches
            </p>
          )}
        </div>
        {preview && selected && (
          <aside className="hidden w-80 max-w-[42%] flex-col gap-3 overflow-y-auto border-l border-hair bg-(--wash) p-4 sm:flex">
            <selected.icon className="size-4 text-icon" />
            <h2 className="type-title text-base wrap-anywhere">{selected.title}</h2>
            <p className="text-text-2">{selected.description}</p>
          </aside>
        )}
      </div>
      <div className="hidden h-9 [&_kbd]:mr-1 [&_kbd]:rounded-sm [&_kbd]:border [&_kbd]:border-hair [&_kbd]:bg-(--wash) [&_kbd]:px-1 [&_kbd]:font-mono shrink-0 items-center gap-4 border-t border-hair px-3 text-xs text-text-2 sm:flex">
        <span>
          <kbd>↑ ↓</kbd> Select
        </span>
        <span>
          <kbd>↵</kbd> Open
        </span>
        {selected?.place && (
          <span>
            <kbd>⌘ ↵</kbd> New tab
          </span>
        )}
      </div>
    </Dialog.Popup>
  );
}
