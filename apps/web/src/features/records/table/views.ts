import { useSyncExternalStore } from "react";

import { createWayBack, type Spot } from "@/features/records/way-back";

import type { Filter } from "./condition";

/** What somebody looks for in the table of a kind. */
export type Asked = {
  filters: Filter[];
  search: string;
  /** The search leaves out every other row, and does not go from one cell to the next. */
  only: boolean;
};
const nothing: Asked = { filters: [], search: "", only: false };

/**
 * What each tab looks for in its tables, and where it was. What it looks for is only in memory,
 * because a search is often the name of a person, and no name of a record stays on a device.
 */
export function createViews(
  /** The key of the layout, beside which the way back is kept. */
  key?: string,
) {
  const asked = new Map<string, Asked>();
  const way = createWayBack(key);
  const { spots } = way.kept;
  const watching = new Set<() => void>();
  const keyOf = (tab: string, kind: string) => `${tab} ${kind}`;
  const views = {
    way,
    asked: (tab: string, kind: string) => asked.get(keyOf(tab, kind)) ?? nothing,
    /** Look for something else there, also while the tab shows it. */
    ask(tab: string, kind: string, change: Partial<Asked>) {
      asked.set(keyOf(tab, kind), { ...views.asked(tab, kind), ...change });
      // A search that only marks cells leaves the rows as they are.
      if (!("search" in change) || asked.get(keyOf(tab, kind))?.only)
        delete spots[keyOf(tab, kind)];
      watching.forEach((changed) => changed());
    },
    spot: (tab: string, kind: string): Spot | undefined => spots[keyOf(tab, kind)],
    leave(tab: string, kind: string, spot: Spot) {
      spots[keyOf(tab, kind)] = spot;
      way.save(keyOf(tab, kind));
    },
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
