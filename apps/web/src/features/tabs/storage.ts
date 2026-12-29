import type { components } from "@snowblocks/api-client";

import { read, removeKeys, write } from "@/lib/browser-store";
import { readLayouts } from "@/features/records/table/layout";
import { isPlace, readPeek, type Place } from "@/lib/place";
import { roleNames } from "@/lib/roles";
import {
  activeTab,
  arrive,
  besideWidths,
  listWidths,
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
    isPlace(item) ? { step: `${from}${String(i)}`, place: item } : withPeek(item as Step | null),
  );
  // A newer version can have kinds of places that this one does not know.
  return steps.filter((item) => !!item && isPlace(item.place) && isText(item.step)) as Step[];
}
/** A step that this version can show. Once a record beside a page was saved with how it was shown. */
function withPeek(item: Step | null): Step | null {
  if (!item) return null;
  const { step, place, isOpened } = item;
  const peek = (item.peek as Step | undefined)?.place ?? item.peek;
  return {
    step,
    place,
    peek: readPeek(place, peek),
    ...(isOpened === true && { isOpened }),
  };
}
function readTabs(saved: Partial<Tabs> | null): Tabs | undefined {
  if (!saved || !Array.isArray(saved.tabs)) return undefined;
  const tabs = saved.tabs.map((tab: Tab | null): Tab | undefined => {
    const back = readSteps(tab?.back, `${tab?.id}-back-`);
    const forward = readSteps(tab?.forward, `${tab?.id}-forward-`);
    if (!tab || !back || !forward || !isText(tab.id) || !isPlace(tab.place)) return undefined;
    const step = isText(tab.step) ? tab.step : tab.id;
    return { ...withPeek(tab)!, id: tab.id, step, back, forward };
  });
  const isFirst = (tab: Tab | undefined, at: number) =>
    !!tab && tabs.findIndex((other) => other?.id === tab.id) === at;
  const known = tabs.filter(isFirst) as Tab[];
  if (!known.length) return undefined;
  if (known.some((tab) => tab.id === saved.active)) return { tabs: known, active: saved.active! };
  // A tab that cannot be read goes alone. If it was the open one, the one after it is open now.
  const lost = saved.tabs.findIndex((tab: Tab | null) => tab?.id === saved.active);
  const before = tabs.slice(0, Math.max(0, lost)).filter(isFirst).length;
  return { tabs: known, active: known[Math.min(before, known.length - 1)]!.id };
}
const isWidth = (width: unknown, { min, max }: typeof listWidths) =>
  Number.isInteger(width) && (width as number) >= min && (width as number) <= max;
function readTimes(saved: unknown): Device["visited"] {
  if (!saved || typeof saved !== "object") return {};
  const known = Object.entries(saved).filter(
    ([place, at]) => isPlace(place) && Number.isFinite(at),
  );
  return Object.fromEntries(known.slice(0, 6));
}
export function readDevice(saved: Partial<Device> | null): Device {
  const { recent, visited, folders, width, besideWidth, start, role, tables } = saved ?? {};
  return {
    recent: Array.isArray(recent) ? [...new Set(recent.filter(isPlace))].slice(0, 6) : [],
    visited: readTimes(visited),
    folders: Array.isArray(folders) ? folders.filter(isText).slice(-200) : [],
    // Once 240 was saved for everyone, whether they had chosen it or not.
    width: width !== 240 && isWidth(width, listWidths) ? width : undefined,
    besideWidth: isWidth(besideWidth, besideWidths) ? besideWidth : undefined,
    tables: readLayouts(tables),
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
/** What a browser tab keeps of the way back, see `createWayBack`, by the key of its layout. */
export const wayKeyFor = (key: string) => key.replace(":layout:", ":way:");
/** What `keyFor` and `wayKeyFor` put together. */
function partsOf(key: string) {
  const [app, kind, instance, account, workspace, membership] = key.split(":");
  return app === "snowblocks" && (kind === "layout" || kind === "way")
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
const placesIn = ({ tabs }: Tabs) =>
  tabs
    .flatMap((tab) => [tab, ...tab.back, ...tab.forward])
    .flatMap(({ place, peek }) => [place, ...(peek ? [peek] : [])]);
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
    search: searchFor(tab),
    state: { position: positionOf(tab, member), resumed: true },
  };
}
/** What this window had, or the window used last, moved to where the address leads. */
export function start(
  key: string,
  at: Pick<Step, "place" | "peek"> | undefined,
  position: Position | undefined,
): Tabs {
  const saved = savedTabs(key);
  if (!at) return saved ?? start(key, { place: "home" }, undefined);
  if (saved) return arrive(saved, at, position);
  if (position) return arrive({ tabs: [], active: "" }, at, position);
  const tab = newTab("home");
  return visit({ tabs: [tab], active: tab.id }, at);
}

const isSameSpot = (one: Step, other: Step) => one.place === other.place && one.peek === other.peek;
/** Forget places that no longer exist. A page someone asked for stays, so it can say so. */
export function prune(layout: Tabs, gone: (place: Place) => boolean, asked: boolean): Tabs {
  const { tabs, active } = layout;
  const isAsked = (tab: Tab) => asked && tab.id === active;
  const stays = (tab: Tab) => isAsked(tab) || !gone(tab.place);
  /** The page stays without the record that was beside it. */
  const isAlone = ({ peek }: Step) => !!peek && gone(peek);
  const isLeft = (step: Step) => gone(step.place) || isAlone(step);
  if (
    tabs.every(
      (tab) =>
        stays(tab) &&
        (isAsked(tab) || !isAlone(tab)) &&
        ![...tab.back, ...tab.forward].some(isLeft),
    )
  )
    return layout;
  const without = <T extends Step>(step: T): T =>
    isAlone(step) ? { ...step, peek: undefined } : step;
  const trail = (steps: Step[], from: Step) => {
    const kept = steps.filter((item) => !gone(item.place)).map(without);
    // Two visits can meet once the place between them is gone.
    return kept.filter((item, i) => !isSameSpot(item, kept[i - 1] ?? from));
  };
  const left = tabs
    .filter(stays)
    .map((tab) => (isAsked(tab) ? tab : without(tab)))
    .map((tab) => ({ ...tab, back: trail(tab.back, tab), forward: trail(tab.forward, tab) }));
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
