import { Dialog } from "@base-ui/react/dialog";
import { Input } from "@base-ui/react/input";
import {
  Building2,
  Link2,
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
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type WorkspaceSwitcher from "@/features/workspace/workspace-switcher";
import { Invitations } from "@/features/team/invitations";
import { onlyThisComputer } from "@/lib/address";
import { useDesktop, useInstanceHost } from "@/lib/desktop";
import { goElsewhere, useElsewhere } from "@/features/connections/elsewhere";
import { modifier } from "@/lib/keys";
import { placeLook } from "./place-look";
import { blockPlace, type Place } from "@/lib/place";
import type { TeamProps } from "@/features/team/types";
import { managesTeam } from "@/lib/roles";
import type { Shown } from "@/sync/edits";
import type { Navigation } from "@/features/tabs/use-navigation";
import { BlockMark } from "@/features/blocks/block-mark";
import { hostOf, progressNames } from "@/features/blocks/catalog";
import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import { helpPages, places } from "./places";

type Switcher = Parameters<typeof WorkspaceSwitcher>[0];
export type Scope = "You" | "Workspace" | "Snowblocks instance";
const scopes = {
  You: UserRound,
  Workspace: Building2,
  "Snowblocks instance": Server,
};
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
/** The real invitations, for whoever comes from Get started and not from Settings. */
export function InviteWindow({
  people,
  finalFocus,
}: {
  people: TeamProps;
  finalFocus: () => HTMLElement | false | null;
}) {
  return (
    <Dialog.Popup
      finalFocus={finalFocus}
      className={frame + " top-1/2 -translate-y-1/2 max-sm:h-dvh sm:max-h-[88dvh] sm:max-w-xl"}
    >
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-hair pr-2.5 pl-4">
        <Dialog.Title className="flex items-center gap-2 font-semibold">
          <UsersRound aria-hidden className="size-4 text-icon" />
          Invite a teammate
        </Dialog.Title>
        <Close label="Close" />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <Invitations {...people} />
      </div>
    </Dialog.Popup>
  );
}
type Result = {
  id: string;
  title: string;
  /** What tells it apart from another result with the same title. */
  note?: string;
  /** What kind of thing it is. */
  kind: string;
  description: ReactNode;
  icon: ReactNode;
  run: (newTab: boolean) => void;
  place?: Place;
};
export function SearchWindow({
  recent,
  list,
  switcher,
  settings,
  pick,
  add,
  finalFocus,
}: {
  recent: Navigation["recent"];
  list: WorkspaceBlocks;
  switcher: Switcher;
  settings: (scope: Scope) => void;
  pick: Navigation["go"];
  /** Missing for people who cannot add blocks. */
  add: (() => void) | undefined;
  finalFocus: () => HTMLElement | false | null;
}) {
  const [preview, setPreview] = useState(true);
  const [query, setQuery] = useState("");
  /** The highlighted result: the first one at hand until the person moves. */
  const [chosen, choose] = useState<string>();
  const desktop = useDesktop();
  const elsewhere = useElsewhere();
  const instanceHost = useInstanceHost();
  const input = useRef<HTMLInputElement>(null);
  const options = useRef<HTMLDivElement>(null);
  const { current } = switcher;
  const command = (title: string, description: string, Icon: LucideIcon, run: () => void) => ({
    id: title.replaceAll(" ", "-"),
    title,
    description,
    kind: "Command",
    icon: <Icon aria-hidden />,
    run,
  });
  const go = (place: Place) => ({
    id: place,
    place,
    run: (newTab: boolean) => pick(place, newTab),
  });
  const items: Result[] = [
    ...(list.blocks ?? []).map((block) => ({
      ...go(blockPlace(block.block_id)),
      title: block.name,
      note: hostOf(block),
      kind: block.progress ? progressNames[block.progress] : "Block",
      description: <BlockPreview block={block} />,
      icon: <BlockMark block={block} />,
    })),
    ...(["home", ...helpPages(current.role)] as const).map((place) => ({
      ...go(place),
      ...placeLook(place, undefined),
      kind: "Page",
      description: places[place].description,
    })),
    ...switcher.workspaces
      .filter((w) => w.workspace_id !== current.workspace_id)
      .map((w) => ({
        id: w.workspace_id,
        title: w.name,
        ...(elsewhere.list.some((e) => e.known?.workspaces.some((o) => o.name === w.name)) && {
          note: instanceHost,
        }),
        kind: "Workspace",
        description: "Switch to this workspace",
        icon: <Building2 aria-hidden />,
        run: () => switcher.enter(w),
      })),
    ...elsewhere.list.flatMap(({ connection, host, known, state }) =>
      known
        ? known.workspaces.map((w) => ({
            id: connection.id + w.workspace_id,
            title: w.name,
            note: host,
            kind: "Workspace",
            description:
              state === "offline" ? "Can’t be reached now" : `Switch to this workspace at ${host}`,
            icon: <Building2 aria-hidden />,
            run: () => goElsewhere(desktop!, connection, known.actor, w),
          }))
        : [
            {
              id: connection.id,
              title: host,
              kind: "Connection",
              description: "Open this Snowblocks",
              icon: <Server aria-hidden />,
              run: () => desktop!.open(connection),
            },
          ],
    ),
    ...(add && list.blocks
      ? [command("Add a block", "Save an app this team uses, for everyone here", Plus, add)]
      : []),
    ...(["You", "Workspace", "Snowblocks instance"] as const).map((scope) =>
      command(
        scope === "You" ? "Personal settings" : scope + " settings",
        scope === "You"
          ? "Theme, password and active sessions"
          : scope === "Workspace"
            ? "Workspace name and your role"
            : switcher.canCreate
              ? "Instance address and accounts"
              : "Instance address and account",
        scopes[scope],
        () => settings(scope),
      ),
    ),
    ...(managesTeam(current.role)
      ? [
          command("Team settings", "Members, their roles and invitations", UsersRound, () =>
            settings("Workspace"),
          ),
        ]
      : []),
    command("Join a workspace", "Use an invitation link you were sent", Link2, switcher.join),
    ...(switcher.canCreate
      ? [command("New workspace", "Create a workspace on this instance", Plus, switcher.create)]
      : []),
    ...(desktop
      ? [command("Connections", "Add, move or forget an instance", Server, desktop.manage)]
      : []),
  ];
  const term = query.trim().toLowerCase();
  const has = (text: ReactNode) => typeof text === "string" && text.toLowerCase().includes(term);
  const visited = term
    ? []
    : recent.flatMap((place) => items.find((item) => item.place === place) ?? []);
  const others = items
    .filter(
      (item) => !visited.includes(item) && [item.title, item.note, item.description].some(has),
    )
    .sort((a, b) => Number(has(b.title)) - Number(has(a.title)));
  const results = [...visited, ...others];
  const groups = [
    { label: "Recent", items: visited },
    { label: visited.length ? "Everything else" : undefined, items: others },
  ];
  // When the highlighted result goes away, Enter must not open another one in its place.
  if (chosen === undefined && results[0]) choose(results[0].id);
  const selected = results.find((result) => result.id === chosen);
  const { failed, checking } = list;
  useLayoutEffect(() => {
    options.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [chosen, query]);
  function keydown(event: KeyboardEvent<HTMLInputElement>) {
    // Safari ends a composition before the key that ended it, and marks only that key.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      selected?.run(event.metaKey || event.ctrlKey);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const down = event.key === "ArrowDown";
      const from = selected ? results.indexOf(selected) : down ? -1 : 0;
      choose(results.at((from + (down ? 1 : -1)) % results.length)?.id);
    }
  }
  return (
    <Dialog.Popup
      initialFocus={input}
      finalFocus={finalFocus}
      className={
        frame + " top-0 sm:top-[14%] sm:max-h-[80dvh] sm:w-[calc(100vw-3rem)] sm:max-w-4xl"
      }
    >
      <Dialog.Title className="sr-only">Search</Dialog.Title>
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-hair pr-2 pl-4">
        <Search aria-hidden className="size-4 shrink-0 text-icon" />
        <Input
          role="combobox"
          aria-label="Search"
          aria-controls="places"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-activedescendant={selected && "result-" + selected.id}
          autoComplete="off"
          ref={input}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            choose(undefined);
          }}
          placeholder={"Search " + current.name}
          className="h-full min-w-0 flex-1 text-base outline-none placeholder:text-text-3"
          onKeyDown={keydown}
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
        <div className="min-w-0 flex-1 overflow-y-auto p-2">
          <div role="listbox" aria-label="Places and commands" id="places" ref={options}>
            {groups.map(
              ({ label, items: group }, i) =>
                group.length > 0 && (
                  <div key={i} role="group" aria-label={label}>
                    {label && (
                      <p aria-hidden className="px-2 pt-2 pb-1 text-xs font-medium text-text-3">
                        {label}
                      </p>
                    )}
                    {group.map(({ id, title, note, kind, icon, run }) => (
                      <button
                        type="button"
                        tabIndex={-1}
                        role="option"
                        aria-selected={id === selected?.id}
                        key={id}
                        id={"result-" + id}
                        onPointerMove={(event) => {
                          if (event.pointerType === "mouse") choose(id);
                        }}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={(event) => run(event.metaKey || event.ctrlKey)}
                        className="flex h-11 w-full items-center gap-2.5 rounded-lg px-2 text-left aria-selected:bg-(--wash-on) sm:h-9 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-icon"
                      >
                        {icon}
                        <span className="min-w-0 truncate">{title}</span>
                        {note && (
                          <span className="max-w-1/2 shrink-0 truncate text-text-2">{note}</span>
                        )}
                        <span className="ml-auto shrink-0 pl-2 text-xs text-text-2 max-sm:hidden">
                          {kind}
                        </span>
                      </button>
                    ))}
                  </div>
                ),
            )}
          </div>
          {failed ? (
            <div role="alert" className="flex flex-wrap items-center gap-3 p-2 text-text-2">
              <p>
                {list.blocks
                  ? "Could not check this workspace’s blocks. Some may be missing or out of date."
                  : "Could not load this workspace’s blocks."}
              </p>
              <Button
                variant="outline"
                className="max-sm:h-11"
                disabled={checking}
                focusableWhenDisabled
                onClick={() => {
                  // The button goes away once this works, so hand on its focus first.
                  input.current?.focus();
                  list.refresh();
                }}
              >
                Retry
              </Button>
            </div>
          ) : !list.blocks ? (
            <p role="status" className="p-2 text-text-2">
              Loading blocks…
            </p>
          ) : (
            !results.length && (
              <p role="status" className="p-6 text-center text-text-2">
                No matches
              </p>
            )
          )}
        </div>
        {preview && selected && (
          <aside
            aria-label="Preview"
            className="hidden w-80 max-w-[42%] flex-col gap-3 overflow-y-auto border-l border-hair bg-(--wash) p-4 sm:flex [&>span]:size-8 [&>span]:rounded-lg [&>span]:text-base [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-icon"
          >
            {selected.icon}
            <h2 className="type-title text-base wrap-anywhere">{selected.title}</h2>
            <div className="flex flex-col gap-3 text-text-2">{selected.description}</div>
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
            <kbd>{modifier()} ↵</kbd> New tab
          </span>
        )}
      </div>
    </Dialog.Popup>
  );
}
/** Where a block leads, without going there. */
function BlockPreview({ block }: { block: Shown }) {
  return (
    <>
      <p className="font-mono text-xs wrap-anywhere">{block.destination}</p>
      {block.progress && <p className="text-xs">{progressNames[block.progress]}</p>}
      <p className="text-xs text-pretty">
        Shows this block in Snowblocks. Its app opens only when you choose Open there.
      </p>
    </>
  );
}
