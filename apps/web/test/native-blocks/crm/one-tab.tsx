import { useState, type ComponentProps } from "react";

import type { PartOfRecord } from "@/features/native-blocks/crm/around";
import { CrmPage } from "@/features/native-blocks/crm/crm-page";
import type { TableLayout } from "@/features/records/table/layout";
import { createViews } from "@/features/records/table/views";
import {
  activeTab,
  lastOf,
  move,
  newTab,
  swap,
  updateTab,
  visit,
  type Tabs,
} from "@/features/tabs/model";
import type { Navigation } from "@/features/tabs/use-navigation";
import type { Place } from "@/lib/place";
import type { RecordsOfPage } from "@/sync/records/records";
import { InCrm } from "./in-crm";

/** Where the tab is, for a test that follows it. */
export type Seen = {
  place?: Place;
  tables?: Record<string, TableLayout>;
  /** Goes there as the app does. */
  nav?: Navigation;
};

/** The pages of the CRM in one tab, which goes its way as in the app. */
export function OneTab({
  records,
  place,
  seen,
  width = 1200,
  Notes,
  ...around
}: {
  records: RecordsOfPage;
  place: Place;
  seen: Seen;
  /** How wide the page is with what stands beside it. */
  width?: number;
  Notes?: ComponentProps<typeof CrmPage>["Notes"];
  canEdit?: boolean;
  members?: object[];
  more?: PartOfRecord[];
}) {
  const [views] = useState(createViews);
  const [layout, show] = useState<Tabs>(() => {
    const start = newTab(place);
    return { tabs: [start], active: start.id };
  });
  const [tables, setTables] = useState<Record<string, TableLayout>>({});
  const [headEnd, setHeadEnd] = useState<HTMLElement | null>(null);
  const [side, setSide] = useState<HTMLElement | null>(null);
  const tab = activeTab(layout);
  const to = (next: Tabs) => {
    show(next);
    return activeTab(next);
  };
  const nav = {
    ...{ ...layout, tab, tables },
    arrange: (key: string, change: TableLayout) =>
      setTables((all) => ({ ...all, [key]: { ...all[key], ...change } })),
    go: (page: Place) => to(visit(layout, { place: lastOf(tab, page), isOpened: true })),
    beside: (peek: Place, over = tab.place) => to(visit(layout, { place: over, peek })),
    pass: (place: Place) => to(swap(layout, { place })),
    step: (direction: "back" | "forward") => void to(updateTab(layout, move(tab, direction, 1))),
    closePeek: () => void to(visit(layout, { place: tab.place })),
    leave: () => void to(updateTab(layout, move(tab, "back", 1))),
  } as unknown as Navigation;
  Object.assign(seen, { place: tab.place, tables, nav });
  const shown = { nav, records, views, headEnd, side, covered: false, trash: () => {} };
  return (
    <InCrm {...{ records, nav, views }} {...around}>
      <header ref={setHeadEnd} />
      <button onClick={() => nav.go("crm-deals")}>Deals</button>
      <div className="flex h-150" style={{ width }}>
        <div className="flex min-w-0 flex-1 flex-col">
          <CrmPage {...shown} {...(Notes && { Notes })} />
        </div>
        <div ref={setSide} className="contents" />
      </div>
    </InCrm>
  );
}
