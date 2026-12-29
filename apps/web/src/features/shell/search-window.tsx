import { Dialog } from "@base-ui/react/dialog";
import { Input } from "@base-ui/react/input";
import {
  Building2,
  ContactRound,
  Link2,
  PanelRight,
  Plus,
  Search,
  Server,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";

import { Keys } from "@/components/keys";
import { Button } from "@/components/ui/button";
import { Close, Window } from "@/components/window";
import { BlockMark } from "@/features/blocks/block-mark";
import { hostOf, progressNames } from "@/features/blocks/catalog";
import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import { goElsewhere, useElsewhere } from "@/features/connections/elsewhere";
import { recordKinds } from "@/features/native-blocks/crm/kinds";
import type { Navigation } from "@/features/tabs/use-navigation";
import type { Switcher } from "@/features/workspace/workspace-switcher";
import { inText, useDesktop, useInstanceHost } from "@/lib/desktop";
import { blockPlace, type Place } from "@/lib/place";
import { addTitle, managesTeam } from "@/lib/roles";
import type { Shown } from "@/sync/edits";
import { CrmIcon, placeLook } from "./place-look";
import { crm, help, places } from "./places";
import { scopes, type Scope } from "./settings-window";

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
  searchContacts,
  add,
  finalFocus,
}: {
  recent: Navigation["recent"];
  list: WorkspaceBlocks;
  switcher: Switcher;
  settings: (scope: Scope) => void;
  pick: Navigation["go"];
  /** Opens the table of contacts with this search. */
  searchContacts: (text: string, newTab: boolean) => void;
  /** Missing for people who cannot add blocks. */
  add: () => void;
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
  const command = (
    title: string,
    description: string,
    Icon: LucideIcon | typeof CrmIcon,
    run: () => void,
  ) => ({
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
      note: hostOf(block) + (block.personal ? ", personal" : ""),
      kind: block.progress ? progressNames[block.progress] : "Block",
      description: <BlockPreview block={block} />,
      icon: <BlockMark block={block} />,
    })),
    ...(
      [
        "home",
        ...(managesTeam(current.role) ? (["start"] as const) : []),
        ...[...crm.pages, ...crm.below, ...help.pages],
      ] as const
    ).map((place) => ({
      ...go(place),
      ...placeLook(place, undefined, new Map()),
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
              state === "offline"
                ? "Can’t be reached now"
                : `Switch to this workspace at ${inText(host)}`,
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
    ...(list.blocks ? [command(addTitle(current.role), "Put apps on the rail", Plus, add)] : []),
    ...(["You", "Workspace", "CRM", "Snowblocks instance"] as const).map((scope) =>
      command(
        scope === "You" ? "Personal settings" : scope + " settings",
        scope === "You"
          ? "Theme, password and active sessions"
          : scope === "Workspace"
            ? "Name, time zone and your role"
            : scope === "CRM"
              ? "Currency, and what a new contact creates"
              : switcher.canCreate
                ? "Address, accounts and new workspaces"
                : "Address and your account",
        scopes[scope],
        () => settings(scope),
      ),
    ),
    command(
      "Team settings",
      managesTeam(current.role)
        ? "Members, their roles and invitations"
        : "Members and their roles",
      UsersRound,
      () => settings("Workspace"),
    ),
    command("Join a workspace", "Use an invitation link you were sent", Link2, switcher.join),
    ...(switcher.canCreate
      ? [command("New workspace", "Start another workspace here", Plus, switcher.create)]
      : []),
    ...(desktop
      ? [command("Connections", "Every Snowblocks this app knows", Server, desktop.manage)]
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
  const { failed, checking } = list;
  // Only contacts are not in here, so they are where to go on.
  const isNothing = !visited.length && !others.length && (!!list.blocks || failed);
  const further: Result[] = isNothing
    ? [
        {
          ...command(
            `Search contacts for “${query.trim()}”`,
            "By name, address, phone or company",
            ContactRound,
            () => {},
          ),
          id: "search-contacts",
          place: recordKinds.contact.page,
          run: (newTab) => searchContacts(query.trim(), newTab),
        },
      ]
    : [];
  const results = [...visited, ...others, ...further];
  const groups = [
    { label: "Recent", items: visited },
    { label: visited.length ? "Everything else" : undefined, items: others },
    { label: undefined, items: further },
  ];
  // When the highlighted result goes away, Enter must not open another one in its place.
  if (chosen === undefined && results[0]) choose(results[0].id);
  const selected = results.find((result) => result.id === chosen);
  useLayoutEffect(() => {
    options.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [chosen, query]);
  /** The arrows work from anywhere in the window. Enter on a button is for that button. */
  function keydown(event: KeyboardEvent) {
    // Safari ends a composition before the key that ended it, and marks only that key.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      if (event.target instanceof Element && event.target.closest("button")) return;
      event.preventDefault();
      selected?.run(event.metaKey || event.ctrlKey);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const down = event.key === "ArrowDown";
      const from = selected ? results.indexOf(selected) : down ? -1 : 0;
      choose(results.at((from + (down ? 1 : -1)) % results.length)?.id);
    }
  }
  /** A click elsewhere in the window takes the keyboard from the input, so give it back. */
  function clicked({ detail, nativeEvent }: MouseEvent) {
    // Enter on a button counts no click. On a phone the keyboard would come up again.
    if (!detail || (nativeEvent instanceof PointerEvent && nativeEvent.pointerType === "touch"))
      return;
    // Someone may have marked the address in the preview to copy it.
    if (getSelection()?.isCollapsed !== false) input.current?.focus();
  }
  return (
    <Window
      onKeyDown={keydown}
      onClick={clicked}
      initialFocus={input}
      finalFocus={finalFocus}
      // On a phone it is as high as its list and stays at the top, clear of the keyboard.
      className="[--window-h:29.375rem] max-sm:mt-0 max-sm:h-fit max-sm:max-h-dvh sm:w-[calc(100vw-3rem)] sm:max-w-4xl"
    >
      <Dialog.Title className="sr-only">Search</Dialog.Title>
      <div className="flex h-(--find-h) shrink-0 items-center gap-3 border-b border-hair pr-(--space-2) pl-(--space-4)">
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
          className="h-full min-w-0 flex-1 text-base outline-none"
        />
        <button
          type="button"
          className="hidden size-(--ctl-sm) place-items-center rounded-lg text-icon hover:bg-(--wash-on) sm:grid"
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
      <div className="flex min-h-0 max-sm:h-[min(56dvh,24rem)] sm:flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto p-(--space-2)">
          {isNothing && !failed && (
            <p role="status" className="p-(--space-2) text-text-2">
              No matches
            </p>
          )}
          <div role="listbox" aria-label="Places and commands" id="places" ref={options}>
            {groups.map(
              ({ label, items: group }, i) =>
                group.length > 0 && (
                  <div key={i} role="group" aria-label={label}>
                    {label && (
                      <p
                        aria-hidden
                        className="px-(--space-2) pt-(--space-2) pb-1 text-xs font-medium text-text-3"
                      >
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
                        className="flex h-11 w-full items-center gap-2.5 rounded-lg px-(--space-2) text-left aria-selected:bg-(--wash-on) sm:h-(--result-h) [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-icon"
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
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 p-(--space-2) text-text-2"
            >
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
          ) : (
            !list.blocks && (
              <p role="status" className="p-(--space-2) text-text-2">
                Loading blocks…
              </p>
            )
          )}
        </div>
        {preview && selected && (
          <aside
            aria-label="Preview"
            className="hidden w-80 max-w-[42%] flex-col gap-(--space-3) overflow-y-auto border-l border-hair bg-(--wash) p-(--space-4) sm:flex [&>span]:size-8 [&>span]:rounded-lg [&>span]:text-base [&>span>svg]:size-4 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-icon"
          >
            {selected.icon}
            <h2 className="type-title text-base wrap-anywhere">{selected.title}</h2>
            <div className="flex flex-col gap-(--space-3) text-text-2">{selected.description}</div>
          </aside>
        )}
      </div>
      <div className="hidden h-(--strip-h) shrink-0 items-center gap-4 border-t border-hair px-(--space-3) text-xs text-text-2 sm:flex">
        <span className="flex items-center gap-1.5">
          <Keys keys={["↑", "↓"]} /> Select
        </span>
        <span className="flex items-center gap-1.5">
          <Keys keys={["↵"]} /> Open
        </span>
        {selected?.place && (
          <span className="flex items-center gap-1.5">
            <Keys keys={["mod", "↵"]} /> New tab
          </span>
        )}
      </div>
    </Window>
  );
}
/** Where a block leads, without going there. */
function BlockPreview({ block }: { block: Shown }) {
  return (
    <>
      <p className="font-mono text-xs wrap-anywhere">{block.destination}</p>
      {block.progress && <p className="text-xs">{progressNames[block.progress]}</p>}
      <p className="text-xs text-pretty">Shows its page here. You open the app from there.</p>
    </>
  );
}
