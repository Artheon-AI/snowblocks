import type { components } from "@snowblocks/api-client";

import { keysOf, read, removeKeys, write } from "@/lib/browser-store";
import { isPlace, type Place } from "@/lib/place";
import { roleNames } from "@/lib/roles";
import type { Theme } from "@/lib/theme";
import {
  activeTab,
  arrive,
  newTab,
  positionOf,
  searchFor,
  visit,
  type Device,
  type Member,
  type Position,
  type Step,
  type Tab,
  type Tabs,
} from "./model";

type Actor = components["schemas"]["AccountContext"];

const isText = (value: unknown) => typeof value === "string";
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
export function readDevice(saved: Partial<Device> | null): Device {
  const { recent, folders, width, theme, start, role } = saved ?? {};
  return {
    recent: Array.isArray(recent) ? [...new Set(recent.filter(isPlace))].slice(0, 6) : [],
    folders: Array.isArray(folders) ? folders.filter(isText).slice(-200) : [],
    // Once 240 was saved for everyone, whether they had chosen it or not.
    width:
      Number.isInteger(width) && width !== 240 && width! >= 192 && width! <= 360
        ? width
        : undefined,
    theme: theme === "light" || theme === "dark" ? theme : "system",
    start: start === "offered" || start === "over" ? start : undefined,
    role: role && role in roleNames ? role : undefined,
  };
}
export function parse(text: string | null) {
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
export function keyFor(actor: Actor, { workspace_id, membership_id }: Member) {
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
export const savedDevice = (key: string) => readDevice(parse(read("localStorage", key)));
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
const placesIn = ({ tabs }: Tabs) =>
  tabs.flatMap((tab) => [tab, ...tab.back, ...tab.forward]).map((step) => step.place);
/** Every place that this device keeps of a workspace. */
export function savedPlaces(actor: Actor, member: Member) {
  const key = keyFor(actor, member);
  const tabs = savedTabs(key);
  return [...savedDevice(key).recent, ...(tabs ? placesIn(tabs) : [])];
}
/** Starts from what is saved now, so it keeps what other windows wrote. */
export function save(key: string, changes: Partial<Tabs & Device>) {
  const saved = read("localStorage", key);
  const known = parse(saved);
  const next = JSON.stringify({ ...known, ...readDevice(known), ...changes });
  if (next !== saved) write("localStorage", key, next);
}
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
/** What this window had, or the window used last, moved to where the address leads. */
export function start(key: string, place: Place | undefined, position: Position | undefined): Tabs {
  const saved = savedTabs(key);
  if (!place) return saved ?? start(key, "home", undefined);
  if (saved) return arrive(saved, place, position);
  if (position) return arrive({ tabs: [], active: "" }, place, position);
  const tab = newTab("home");
  return visit({ tabs: [tab], active: tab.id }, place);
}

/** Forget places that no longer exist. A page someone asked for stays, so it can say so. */
export function prune(layout: Tabs, gone: (place: Place) => boolean, asked: boolean): Tabs {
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
