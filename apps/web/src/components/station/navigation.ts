import { uuid, type components } from "@snowblocks/api-client";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { keysOf, read, removeKeys, subscribe, write } from "@/lib/browser-store";
import { roleNames } from "@/lib/roles";
import type { Theme } from "@/lib/theme";
import type { WorkspaceBlocks } from "./blocks";

type Actor = components["schemas"]["AccountContext"];
type Role = components["schemas"]["Role"];
export type Place = "home" | "start" | "help" | "shortcuts" | `block-${string}`;
/** One stop on a tab's way. Its ID tells apart two visits to the same place. */
type Step = { step: string; place: Place };
/** Where a tab is, with the steps before and after it, nearest first. */
type Tab = Step & { id: string; back: Step[]; forward: Step[] };
/** Each window has its own. A new window starts with a copy of the one used last. */
type Tabs = { tabs: Tab[]; active: string };
/** Shared by every window on this device. */
type Device = {
  /** Places opened last, newest first. Their names are looked up when shown. */
  recent: Place[];
  /** The folders that are open in the rail, by ID. What is in them follows the account. */
  folders: string[];
  width: number;
  theme: Theme;
  /**
   * Whether this device offers Get started in the rail, or no longer. What is done there
   * is never noted, only looked up.
   */
  start?: "offered" | "over" | undefined;
  /** The role this person last knew they had, see `OwnerNotice`. */
  role?: Role | undefined;
};
/**
 * What a history entry stands for. An address someone typed or followed has none. It
 * outlives a membership, and means nothing to the next one.
 */
type Position = { member: string; tab: string; step: string; back: Step[] };
/** One person's membership. Someone who comes back to a workspace has another. */
type Member = Pick<components["schemas"]["Workspace"], "workspace_id" | "membership_id">;
declare module "@tanstack/react-router" {
  interface HistoryState {
    position?: Position;
    /** Opened by returning to the workspace. Nobody asked for this very page. */
    resumed?: boolean;
    /** Opened by joining or creating the workspace just now. */
    arrived?: boolean;
  }
}

const isText = (value: unknown) => typeof value === "string";
function isPlace(value: unknown): value is Place {
  return (
    value === "home" ||
    value === "start" ||
    value === "help" ||
    value === "shortcuts" ||
    (typeof value === "string" && value.startsWith("block-") && uuid.test(value.slice(6)))
  );
}
/** A block keeps its place when its name or destination changes. */
export const blockPlace = (id: string): Place => `block-${id}`;
export const blockIn = (place: Place) => (place.startsWith("block-") ? place.slice(6) : undefined);

const newStep = (place: Place): Step => ({ step: crypto.randomUUID(), place });
const newTab = (place: Place): Tab => ({
  id: crypto.randomUUID(),
  ...newStep(place),
  back: [],
  forward: [],
});
/**
 * Layouts saved before steps had IDs list only their places. Every read gives
 * them the same IDs, so that an address still finds its step.
 */
function readSteps(list: unknown, from: string): Step[] | undefined {
  if (!Array.isArray(list)) return undefined;
  const steps = list.map((item, i) =>
    isPlace(item) ? { step: `${from}${String(i)}`, place: item } : (item as Step | null),
  );
  return steps.every((item) => item && isPlace(item.place) && isText(item.step))
    ? (steps as Step[])
    : undefined;
}
function readTabs(saved: Partial<Tabs> | null): Tabs | undefined {
  if (!saved || !Array.isArray(saved.tabs)) return undefined;
  const tabs = saved.tabs.map((tab: Tab | null): Tab | undefined => {
    const back = readSteps(tab?.back, `${tab?.id}-back-`);
    const forward = readSteps(tab?.forward, `${tab?.id}-forward-`);
    if (!tab || !back || !forward || !isText(tab.id) || !isPlace(tab.place)) return undefined;
    const step = isText(tab.step) ? tab.step : tab.id;
    return { id: tab.id, step, place: tab.place, back, forward };
  });
  const known = tabs.filter((tab) => tab !== undefined);
  const whole =
    known.length === saved.tabs.length &&
    new Set(known.map((tab) => tab.id)).size === known.length &&
    known.some((tab) => tab.id === saved.active);
  return whole ? { tabs: known, active: saved.active! } : undefined;
}
function readDevice(saved: Partial<Device> | null): Device {
  const { recent, folders, width, theme, start, role } = saved ?? {};
  return {
    recent: Array.isArray(recent) ? [...new Set(recent.filter(isPlace))].slice(0, 6) : [],
    folders: Array.isArray(folders) ? folders.filter(isText).slice(-200) : [],
    width: Number.isInteger(width) && width! >= 192 && width! <= 360 ? width! : 240,
    theme: theme === "light" || theme === "dark" ? theme : "system",
    start: start === "offered" || start === "over" ? start : undefined,
    role: role && role in roleNames ? role : undefined,
  };
}
function parse(text: string | null) {
  try {
    const value: unknown = JSON.parse(text ?? "null");
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

/**
 * Named by the membership, so that whoever comes back after their access ended starts with
 * nothing, on every device. Entries from before that name none, and are not used again:
 * nobody can tell whether the membership they are from has ended.
 */
function keyFor(actor: Actor, { workspace_id, membership_id }: Member) {
  return `snowblocks:layout:${actor.instance_id}:${actor.account_id}:${workspace_id}:${membership_id}`;
}
/** What `keyFor` put together. */
function partsOf(key: string) {
  const [app, kind, instance, account, workspace, membership] = key.split(":");
  return app === "snowblocks" && kind === "layout"
    ? { instance, account, workspace, membership }
    : undefined;
}
/** Remove what this device keeps of this account's memberships except those it has now. */
export const forgetPlaces = (actor: Actor, now: Member[]) =>
  removeKeys((key) => {
    const its = partsOf(key);
    return (
      its?.instance === actor.instance_id &&
      its.account === actor.account_id &&
      !now.some((m) => m.workspace_id === its.workspace && m.membership_id === its.membership)
    );
  });
const savedTabs = (key: string) =>
  readTabs(parse(read("sessionStorage", key))) ?? readTabs(parse(read("localStorage", key)));
const savedDevice = (key: string) => readDevice(parse(read("localStorage", key)));
/**
 * The theme of the workspace at this address, before anyone knows who is signed in. With
 * several accounts here it is only known if they agree.
 */
export function themeAt(path: string): Theme | undefined {
  const [, instance, workspace] = /^\/instances\/([^/]+)\/workspaces\/([^/]+)/.exec(path) ?? [];
  if (!instance || !workspace) return undefined;
  const themes = keysOf("localStorage").flatMap((key) => {
    const its = partsOf(key);
    const isHere = its?.membership && its.instance === instance && its.workspace === workspace;
    return isHere ? [savedDevice(key).theme] : [];
  });
  return new Set(themes).size === 1 ? themes[0] : undefined;
}
export const recentPlaces = (actor: Actor, member: Member) =>
  savedDevice(keyFor(actor, member)).recent;
/** Starts from what is saved now, so it keeps what other windows wrote. */
function save(key: string, changes: Partial<Tabs & Device>) {
  const saved = read("localStorage", key);
  const known = parse(saved);
  const next = JSON.stringify({ ...known, ...readDevice(known), ...changes });
  if (next !== saved) write("localStorage", key, next);
}

const activeTab = (layout: Tabs) => layout.tabs.find((tab) => tab.id === layout.active)!;
const positionOf = ({ id, step, back }: Tab, { membership_id: member }: Member): Position => ({
  ...{ member, tab: id, step, back },
});
const searchFor = (place: Place) => (place === "home" ? {} : { page: place });
/** Where a person left this workspace, for a link that returns there. */
export function resume(actor: Actor, member: Member) {
  const saved = savedTabs(keyFor(actor, member));
  if (!saved) return { search: {}, state: {} };
  const tab = activeTab(saved);
  return {
    search: searchFor(tab.place),
    state: { position: positionOf(tab, member), resumed: true },
  };
}

const updateTab = (layout: Tabs, tab: Tab): Tabs => ({
  tabs: layout.tabs.map((item) => (item.id === tab.id ? tab : item)),
  active: tab.id,
});
function visit(layout: Tabs, place: Place) {
  const { id, back, forward: _, ...here } = activeTab(layout);
  if (here.place === place) return layout;
  return updateTab(layout, {
    id,
    ...newStep(place),
    back: [here, ...back].slice(0, 100),
    forward: [],
  });
}
/** Move along a tab's own way. */
function move(tab: Tab, direction: "back" | "forward", count: number): Tab {
  const { step, place } = tab;
  const other = direction === "back" ? "forward" : "back";
  const passed = tab[direction].slice(0, count - 1).toReversed();
  return {
    ...tab,
    ...tab[direction][count - 1]!,
    [direction]: tab[direction].slice(count),
    [other]: [...passed, { step, place }, ...tab[other]],
  };
}
/** Show what a history entry stands for, in the tab it stands for and no other. */
function arrive(layout: Tabs, place: Place, position: Position | undefined): Tabs {
  if (!position) return visit(layout, place);
  const { tab: id, step, back } = position;
  const tab = layout.tabs.find((item) => item.id === id);
  if (tab) {
    if (tab.step === step) return { ...layout, active: id };
    for (const direction of ["back", "forward"] as const) {
      const index = tab[direction].findIndex((item) => item.step === step);
      if (index >= 0) return updateTab(layout, move(tab, direction, index + 1));
    }
  }
  // The person has since gone another way in that tab, or closed it.
  const found: Tab = { id, step, place, back, forward: [] };
  return tab ? updateTab(layout, found) : { tabs: [...layout.tabs, found], active: id };
}
/** What this window had, or the window used last, moved to where the address leads. */
function start(key: string, place: Place | undefined, position: Position | undefined): Tabs {
  const saved = savedTabs(key);
  if (!place) return saved ?? start(key, "home", undefined);
  if (saved) return arrive(saved, place, position);
  if (position) return arrive({ tabs: [], active: "" }, place, position);
  const tab = newTab("home");
  return visit({ tabs: [tab], active: tab.id }, place);
}

/** Forget places that no longer exist. A page someone asked for stays, so it can say so. */
function prune(layout: Tabs, gone: (place: Place) => boolean, asked: boolean): Tabs {
  const { tabs, active } = layout;
  const stays = (tab: Tab) => (asked && tab.id === active) || !gone(tab.place);
  if (tabs.every((tab) => stays(tab) && ![...tab.back, ...tab.forward].some((s) => gone(s.place))))
    return layout;
  const trail = (steps: Step[], from: Place) => {
    const kept = steps.filter((item) => !gone(item.place));
    // Two visits can meet once the place between them is gone.
    return kept.filter((item, i) => item.place !== (kept[i - 1]?.place ?? from));
  };
  const left = tabs.filter(stays).map((tab) => ({
    ...tab,
    back: trail(tab.back, tab.place),
    forward: trail(tab.forward, tab.place),
  }));
  if (!left.length) left.push(newTab("home"));
  if (left.some((tab) => tab.id === active)) return { tabs: left, active };
  const before = tabs
    .slice(
      0,
      tabs.findIndex((tab) => tab.id === active),
    )
    .filter(stays).length;
  return { tabs: left, active: left[Math.min(before, left.length - 1)]!.id };
}

export function useNavigation(
  actor: Actor,
  member: Member,
  list: WorkspaceBlocks,
  /** The recent places before the instance was asked for the list this page opened with. */
  before: Place[] | undefined,
) {
  const key = keyFor(actor, member);
  const navigate = useNavigate();
  // The router publishes the next URL before it unmounts the previous workspace.
  // Never apply that destination to the workspace we are leaving.
  const location = useLocation({
    select: (next) =>
      next.pathname === `/instances/${actor.instance_id}/workspaces/${member.workspace_id}`
        ? next
        : null,
  });
  const linked = location && (new URLSearchParams(location.searchStr).get("page") ?? "home");
  const { __TSR_key: entry, position: stands, resumed = false } = location?.state ?? {};
  const position = stands?.member === member.membership_id ? stands : undefined;
  // Whoever is sent back to where a membership that ended was, came back as somebody new.
  const outdated = resumed && !position;
  const place = outdated ? "home" : isPlace(linked) ? linked : undefined;
  const [previous, setPrevious] = useState(entry);
  const [known, setLayout] = useState(() => start(key, place, position));
  let layout = known;
  if (location && previous !== entry) {
    setPrevious(entry);
    if (place) layout = arrive(layout, place, position);
  }
  const gone = (other: Place) => {
    const id = blockIn(other);
    return id !== undefined && list.gone(id);
  };
  if (!list.checking) layout = prune(layout, gone, !resumed);
  if (layout !== known) setLayout(layout);
  const tab = activeTab(layout);

  const latest = useRef<{ commit: typeof commit; layout: Tabs }>(undefined);
  // The new entry says which tab and step it stands for, so that the browser's
  // own Back and Forward find them again. The router ignores a repeated one.
  function commit(next: Tabs, replace = false) {
    // A reply can arrive after the person has left this workspace.
    if (!location || !latest.current) return;
    setLayout(next);
    const at = activeTab(next);
    const state = { position: positionOf(at, member) };
    void navigate({ to: ".", search: searchFor(at.place), state, replace });
  }
  useLayoutEffect(() => {
    latest.current = { commit, layout };
    return () => {
      latest.current = undefined;
    };
  });
  // An address that was typed or followed now stands for the tab it opened in.
  // So does one that returned here, once the list says which tabs are left.
  const checked = !!list.blocks && !list.failed && !list.checking;
  const unclaimed = !!place && (!position || (resumed && checked));
  useEffect(() => {
    if (unclaimed) latest.current?.commit(latest.current.layout, true);
  }, [unclaimed, entry]);

  useLayoutEffect(() => {
    write("sessionStorage", key, JSON.stringify(layout));
    const used = () => save(key, layout);
    if (document.hasFocus()) used();
    window.addEventListener("focus", used);
    return () => window.removeEventListener("focus", used);
  }, [key, layout]);
  const text = useSyncExternalStore(subscribe, () => read("localStorage", key));
  const device = useMemo(() => readDevice(parse(text)), [text]);

  // A place is recent once it was opened and is known to exist. Home lists the
  // recent places, so it is not one of them, and Get started has a tile while it is offered.
  const block = blockIn(tab.place);
  const exists =
    !!place &&
    tab.place !== "home" &&
    tab.place !== "start" &&
    (!block || !!list.blocks?.some((item) => item.block_id === block));
  useEffect(() => {
    if (!exists) return;
    const others = savedDevice(key).recent.filter((other) => other !== tab.place);
    save(key, { recent: [tab.place, ...others].slice(0, 6) });
  }, [key, exists, tab.id, tab.step, tab.place]);

  // Another window can add a block and open it while this one still has an
  // older list. Only a list requested after a place was saved can rule it out,
  // or the news that the block was removed.
  const held = useRef(before ?? []);
  useLayoutEffect(() => {
    if (list.checking) held.current = savedDevice(key).recent;
  }, [key, list.checking]);
  useLayoutEffect(() => {
    if (list.checking) return;
    const { recent } = savedDevice(key);
    const kept = recent.filter((other) => {
      const id = blockIn(other);
      return !((id && list.removed(id)) || (held.current.includes(other) && gone(other)));
    });
    if (kept.length < recent.length) save(key, { recent: kept });
  });

  function go(to: Place, separate = false) {
    if (!separate) return commit(visit(layout, to));
    const added = newTab(to);
    commit({ tabs: [...layout.tabs, added], active: added.id });
  }
  function close(id: string) {
    if (layout.tabs.length === 1) return;
    const index = layout.tabs.findIndex((item) => item.id === id);
    const tabs = layout.tabs.filter((item) => item.id !== id);
    const active = tab.id === id ? tabs[Math.min(index, tabs.length - 1)]!.id : tab.id;
    commit({ tabs, active });
  }
  return {
    ...layout,
    ...device,
    tab,
    unavailable: linked !== null && !place,
    go,
    step: (direction: "back" | "forward") => {
      if (tab[direction].length) commit(updateTab(layout, move(tab, direction, 1)));
    },
    close,
    activate: (active: string) => commit({ ...layout, active }),
    resize: (width: number) =>
      save(key, { width: Math.max(192, Math.min(360, Math.round(width))) }),
    showFolders: (ids: string[], open: boolean) => {
      const others = savedDevice(key).folders.filter((id) => !ids.includes(id));
      save(key, { folders: open ? [...others, ...ids] : others });
    },
    setTheme: (theme: Theme) => save(key, { theme }),
    note: (known: Pick<Device, "start" | "role">) => save(key, known),
  };
}
export type Navigation = ReturnType<typeof useNavigation>;
