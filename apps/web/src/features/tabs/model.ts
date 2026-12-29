import type { components } from "@snowblocks/api-client";

import type { TableLayout } from "@/features/records/table/layout";
import { isSamePeek, type Peek, type Place } from "@/lib/place";

type Role = components["schemas"]["Role"];
/**
 * One stop on a tab's way, with the record that is open over the page. Its ID tells apart two
 * visits to the same place.
 */
export type Step = { step: string; place: Place; peek?: Peek | undefined };
/** Where a tab is, with the steps before and after it, nearest first. */
export type Tab = Step & { id: string; back: Step[]; forward: Step[] };
/** Each window has its own. A new window starts with a copy of the one used last. */
export type Tabs = { tabs: Tab[]; active: string };
/** Shared by every window on this device. */
export type Device = {
  /** Places opened last, newest first. Their names are looked up when shown. */
  recent: Place[];
  /** The folders that are open in the rail, by ID. What is in them follows the account. */
  folders: string[];
  /** How wide they made the page list. Until then the look says so. */
  width: number | undefined;
  /** What they made of the table of each kind of record. It names fields and no record. */
  tables: Record<string, TableLayout>;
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
export type Position = { member: string; tab: string; step: string; back: Step[] };
/** One person's membership. Someone who comes back to a workspace has another. */
export type Member = Pick<components["schemas"]["Workspace"], "workspace_id" | "membership_id">;
declare module "@tanstack/react-router" {
  interface HistoryState {
    position?: Position;
    /** Opened by returning to the workspace. Nobody asked for this very page. */
    resumed?: boolean;
    /** Opened by joining or creating the workspace just now. */
    arrived?: boolean;
  }
}

const newStep = (place: Place, peek?: Peek): Step => ({ step: crypto.randomUUID(), place, peek });
export const newTab = (place: Place, peek?: Peek): Tab => ({
  id: crypto.randomUUID(),
  ...newStep(place, peek),
  back: [],
  forward: [],
});

export const activeTab = (layout: Tabs) => layout.tabs.find((tab) => tab.id === layout.active)!;
export const positionOf = (
  { id, step, back }: Tab,
  { membership_id: member }: Member,
): Position => ({
  ...{ member, tab: id, step, back },
});
/** The address of a step. Whoever gets it sees the same page with the same record over it. */
export const searchFor = ({ place, peek }: Pick<Step, "place" | "peek">) => ({
  ...(place !== "home" && { page: place }),
  ...(peek && { peek: peek.place, ...(peek.as === "center" && { as: "center" }) }),
});

export const updateTab = (layout: Tabs, tab: Tab): Tabs => ({
  tabs: layout.tabs.map((item) => (item.id === tab.id ? tab : item)),
  active: tab.id,
});
export function visit(layout: Tabs, place: Place, peek?: Peek) {
  const { id, back, forward: _, ...here } = activeTab(layout);
  if (here.place === place && isSamePeek(here.peek, peek)) return layout;
  return updateTab(layout, {
    id,
    ...newStep(place, peek),
    back: [here, ...back].slice(0, 100),
    forward: [],
  });
}
/** Show another record over the same page, or the same in another way, as the same stop. */
export function swap(layout: Tabs, peek: Peek): Tabs {
  const tab = activeTab(layout);
  return isSamePeek(tab.peek, peek) ? layout : updateTab(layout, { ...tab, peek });
}
/** Move along a tab's own way. */
export function move(tab: Tab, direction: "back" | "forward", count: number): Tab {
  const { step, place, peek } = tab;
  const other = direction === "back" ? "forward" : "back";
  const passed = tab[direction].slice(0, count - 1).toReversed();
  return {
    ...tab,
    peek: undefined,
    ...tab[direction][count - 1]!,
    [direction]: tab[direction].slice(count),
    [other]: [...passed, { step, place, peek }, ...tab[other]],
  };
}
/** Show what a history entry stands for, in the tab it stands for and no other. */
export function arrive(
  layout: Tabs,
  { place, peek }: Pick<Step, "place" | "peek">,
  position: Position | undefined,
): Tabs {
  if (!position) return visit(layout, place, peek);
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
  const found: Tab = { id, step, place, peek, back, forward: [] };
  return tab ? updateTab(layout, found) : { tabs: [...layout.tabs, found], active: id };
}
