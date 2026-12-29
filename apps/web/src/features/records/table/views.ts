import { useSyncExternalStore } from "react";

import { createWayBack, type Spot } from "@/features/records/way-back";

import type { Filter } from "./condition";

/** What somebody looks for in the table of a kind, or in one of its views. */
export type Asked = {
  /** Until they change something it is what the view itself asks for. */
  filters?: Filter[] | undefined;
  /** One of the conditions that they added is enough. */
  isAny?: boolean;
  search: string;
  /** The search leaves out every other row, and does not go from one cell to the next. */
  only: boolean;
};
const nothing: Asked = { search: "", only: false };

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
  /** What each tab searches for. It goes along from one view of a kind to the next. */
  const searches = new Map<string, Pick<Asked, "search" | "only">>();
  const keyOf = (tab: string, view: string) => `${tab} ${view}`;
  const kindOf = (key: string) => key.split("/")[0]!;
  const views = {
    way,
    /** `view` is a kind, or one of its views, such as `deal/open`. */
    asked(tab: string, view: string): Asked {
      const key = keyOf(tab, view);
      const now = asked.get(key) ?? nothing;
      const { search, only } = searches.get(kindOf(key)) ?? nothing;
      if (now.search === search && now.only === only) return now;
      const next = { ...now, search, only };
      asked.set(key, next);
      return next;
    },
    /** Look for something else there, also while the tab shows it. */
    ask(tab: string, view: string, change: Partial<Asked>) {
      const key = keyOf(tab, view);
      const next = { ...views.asked(tab, view), ...change };
      asked.set(key, next);
      searches.set(kindOf(key), { search: next.search, only: next.only });
      // A search that only marks cells leaves the rows as they are.
      if (!("search" in change)) delete spots[key];
      else if (next.only)
        for (const one of Object.keys(spots)) if (kindOf(one) === kindOf(key)) delete spots[one];
      watching.forEach((changed) => changed());
    },
    spot: (tab: string, view: string): Spot | undefined => spots[keyOf(tab, view)],
    leave(tab: string, view: string, spot: Spot) {
      spots[keyOf(tab, view)] = spot;
      way.save(keyOf(tab, view));
    },
    watch: (changed: () => void) => {
      watching.add(changed);
      return () => void watching.delete(changed);
    },
  };
  return views;
}
export type Views = ReturnType<typeof createViews>;
export const useAsked = (views: Views, tab: string, view: string) =>
  useSyncExternalStore(views.watch, () => views.asked(tab, view));
