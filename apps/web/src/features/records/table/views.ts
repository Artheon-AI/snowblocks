import { useSyncExternalStore } from "react";

import type { Filter } from "./condition";

/** What somebody looks for in the table of a kind. */
export type Asked = {
  filters: Filter[];
  search: string;
  /** The search leaves out every other row, and does not go from one cell to the next. */
  only: boolean;
};
/** Where they were in it: the first row in sight, and the selected cell. */
export type Spot = {
  top?: { id: string; row: number } | undefined;
  cell?: { id: string; column: string } | undefined;
  /** The cell in which this search stood. */
  found?: { search: string; id: string; column: string } | undefined;
};
const nothing: Asked = { filters: [], search: "", only: false };

/**
 * What each tab looks for in its tables, and where it was. It is only in memory, because a search
 * is often the name of a person, and no name of a record stays on a device.
 */
export function createViews() {
  const asked = new Map<string, Asked>();
  const spots = new Map<string, Spot>();
  const watching = new Set<() => void>();
  const keyOf = (tab: string, kind: string) => `${tab} ${kind}`;
  const views = {
    asked: (tab: string, kind: string) => asked.get(keyOf(tab, kind)) ?? nothing,
    /** Look for something else there, also while the tab shows it. */
    ask(tab: string, kind: string, change: Partial<Asked>) {
      asked.set(keyOf(tab, kind), { ...views.asked(tab, kind), ...change });
      // A search that only marks cells leaves the rows as they are.
      if (!("search" in change) || asked.get(keyOf(tab, kind))?.only)
        spots.delete(keyOf(tab, kind));
      watching.forEach((changed) => changed());
    },
    spot: (tab: string, kind: string) => spots.get(keyOf(tab, kind)),
    leave: (tab: string, kind: string, spot: Spot) => void spots.set(keyOf(tab, kind), spot),
    watch: (changed: () => void) => {
      watching.add(changed);
      return () => void watching.delete(changed);
    },
  };
  return views;
}
export type Views = ReturnType<typeof createViews>;
export const useAsked = (views: Views, tab: string, kind: string) =>
  useSyncExternalStore(views.watch, () => views.asked(tab, kind));
