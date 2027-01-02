import { createClientWith } from "@snowblocks/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { CrmAround, type PartOfRecord } from "@/features/native-blocks/crm/around";
import { onTimeline, windows } from "@/features/shell/joined";
import { createViews, type Views } from "@/features/records/table/views";
import type { Navigation } from "@/features/tabs/use-navigation";
import type { TeamProps } from "@/features/team/types";
import type { Place } from "@/lib/place";
import type { RecordsOfPage } from "@/sync/records/records";

export type Opened = { place: Place; isBeside?: boolean; separate?: boolean };

/** What the page of all tasks gets where nothing beside it is looked at. */
export const alone = { isBeside: false, showRun: () => {}, toAll: () => {} };

/** What the CRM has around its pages, for Nora, in one tab. It notes what is opened. */
export function InCrm({
  records,
  canEdit = true,
  role = canEdit ? "admin" : "viewer",
  place = "crm-contacts",
  opened = [],
  members = [],
  nav: given,
  views,
  more = [],
  zone,
  children,
}: {
  records: RecordsOfPage;
  canEdit?: boolean;
  /** Who they are in the workspace, if it is neither an Admin nor a Viewer. */
  role?: string;
  /** The page that is open. */
  place?: Place;
  opened?: Opened[];
  members?: object[];
  /** For a page that is shown where it was opened. */
  nav?: Navigation;
  views?: Views;
  /** The time zone of the workspace. It is that of the machine if it does not matter. */
  zone?: string;
  /** What other blocks bring. */
  more?: PartOfRecord[];
  children: ReactNode;
}) {
  const [cache] = useState(() => new QueryClient());
  const [own] = useState(createViews);
  const tab = { id: "tab", step: "one", place, back: [], forward: [] };
  const nav = (given ?? {
    ...{ active: tab.id, tab },
    go(to: Place, separate = false) {
      opened.push({ place: to, ...(separate && { separate }) });
      return tab;
    },
    beside(to: Place) {
      opened.push({ place: to, isBeside: true });
      return tab;
    },
  }) as unknown as Navigation;
  const people = {
    client: createClientWith("https://north.example.test", () =>
      Promise.resolve(Response.json(members)),
    ),
    actor: { instance_id: "one", account_id: "nora" },
    workspace: { workspace_id: "north", role, time_zone: zone },
    ...{ signedOut: () => {}, recheck: () => {} },
  } as unknown as TeamProps;
  return (
    <QueryClientProvider client={cache}>
      <CrmAround {...{ records, people, nav, more, windows, onTimeline }} views={views ?? own}>
        {children}
      </CrmAround>
    </QueryClientProvider>
  );
}
