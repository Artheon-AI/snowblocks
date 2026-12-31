import type { components } from "@snowblocks/api-client";

import type { TableLayout } from "@/features/records/table/layout";
import { pageOf, viewIn, type Place } from "@/lib/place";

type Role = components["schemas"]["Role"];
/**
 * One stop on a tab's way, with the record that is open beside the page. Its ID tells apart two
 * visits to the same place.
 */
export type Step = {
  step: string;
  place: Place;
  peek?: Place | undefined;
  /** They opened it from the step before it, so whoever leaves it goes back there. */
  isOpened?: boolean | undefined;
};
/** Where a tab is, with the steps before and after it, nearest first. */
export type Tab = Step & { id: string; back: Step[]; forward: Step[] };
/** Each window has its own. A new window starts with a copy of the one used last. */
export type Tabs = { tabs: Tab[]; active: string };
/** How narrow and how wide somebody can make the page list, and a record beside a page. */
export const listWidths = { min: 192, max: 360 };
export const besideWidths = { min: 384, max: 720 };
/** Shared by every window on this device. */
export type Device = {
  /** Places opened last, newest first. Their names are looked up when shown. */
  recent: Place[];
  /** When each page among those was opened last, in milliseconds. A record or a block has none. */
  visited: Record<string, number>;
  /** The folders that are open in the rail, by ID. What is in them follows the account. */
  folders: string[];
  /** How wide they made the page list. Until then the look says so. */
  width: number | undefined;
  /** How wide they made a record beside a page, the same for every kind. */
  besideWidth: number | undefined;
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
export type Position = Pick<Step, "step" | "isOpened"> & {
  member: string;
  tab: string;
  back: Step[];
};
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

export const newTab = (place: Place): Tab => ({
  ...{ id: crypto.randomUUID(), step: crypto.randomUUID(), place },
  ...{ back: [], forward: [] },
});

export const activeTab = (layout: Tabs) => layout.tabs.find((tab) => tab.id === layout.active)!;
export const positionOf = (
  { id, step, back, isOpened }: Tab,
  { membership_id: member }: Member,
): Position => ({
  ...{ member, tab: id, step, back },
  ...(isOpened && { isOpened }),
});
/** The address of a step. Whoever gets it sees the same page with the same record beside it. */
export const searchFor = ({ place, peek }: Pick<Step, "place" | "peek">) => ({
  ...(place !== "home" && { page: place }),
  ...(peek && { peek }),
});

export const updateTab = (layout: Tabs, tab: Tab): Tabs => ({
  tabs: layout.tabs.map((item) => (item.id === tab.id ? tab : item)),
  active: tab.id,
});
/** What somebody goes to next, and whether it is from where they are. */
type Next = Omit<Step, "step">;
const isAt = (here: Next, { place, peek }: Next) => here.place === place && here.peek === peek;
export function visit(layout: Tabs, next: Next): Tabs {
  const { id, back, forward: _, ...here } = activeTab(layout);
  if (isAt(here, next)) return layout;
  return updateTab(layout, {
    ...{ id, step: crypto.randomUUID(), ...next },
    back: [here, ...back].slice(0, 100),
    forward: [],
  });
}
/** Where a page leads in this tab: to the view of it that they had open last. A note is no view. */
export const lastOf = (tab: Tab, page: Place): Place =>
  [tab, ...tab.back, ...tab.forward].find(({ place }) => pageOf(place) === page && viewIn(place))
    ?.place ?? page;
/** Show another record as the same stop, so that one step back leaves all of them. */
export function swap(layout: Tabs, change: Partial<Pick<Step, "place" | "peek">>): Tabs {
  const tab = activeTab(layout);
  return isAt(tab, { ...tab, ...change }) ? layout : updateTab(layout, { ...tab, ...change });
}
/** Move along a tab's own way. */
export function move(tab: Tab, direction: "back" | "forward", count: number): Tab {
  const { id, back: _, forward: __, ...here } = tab;
  const other = direction === "back" ? "forward" : "back";
  const passed = tab[direction].slice(0, count - 1).toReversed();
  return {
    ...{ id, ...tab[direction][count - 1]! },
    ...({
      [direction]: tab[direction].slice(count),
      [other]: [...passed, here, ...tab[other]],
    } as Pick<Tab, "back" | "forward">),
  };
}
/** The page goes on without the record beside it, as it was before they opened that. */
export function closePeek(layout: Tabs): Tabs {
  const tab = activeTab(layout);
  if (!tab.peek) return layout;
  const [before] = tab.back;
  if (before?.place === tab.place && !before.peek) return updateTab(layout, move(tab, "back", 1));
  return visit(layout, { place: tab.place });
}
/** Show what a history entry stands for, in the tab it stands for and no other. */
export function arrive(layout: Tabs, at: Next, position: Position | undefined): Tabs {
  const { place, peek } = at;
  if (!position) return visit(layout, { place, peek });
  const { tab: id, step, back, isOpened } = position;
  const tab = layout.tabs.find((item) => item.id === id);
  if (tab) {
    if (tab.step === step) return { ...layout, active: id };
    for (const direction of ["back", "forward"] as const) {
      const index = tab[direction].findIndex((item) => item.step === step);
      // One step has several entries once somebody went back to it in the app, and each names the
      // record that it had then.
      if (index >= 0)
        return updateTab(layout, {
          ...move(tab, direction, index + 1),
          place,
          peek,
        });
    }
  }
  // The person has since gone another way in that tab, or closed it.
  const found: Tab = { id, step, place, peek, isOpened, back, forward: [] };
  return tab ? updateTab(layout, found) : { tabs: [...layout.tabs, found], active: id };
}
