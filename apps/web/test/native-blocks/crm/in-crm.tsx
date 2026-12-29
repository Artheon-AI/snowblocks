import { createClientWith } from "@snowblocks/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { CrmAround } from "@/features/native-blocks/crm/around";
import type { Navigation } from "@/features/tabs/use-navigation";
import type { TeamProps } from "@/features/team/types";
import type { Place } from "@/lib/place";
import type { RecordsOfPage } from "@/sync/records/records";

export type Opened = { place: Place; as?: string; separate?: boolean };

/** What the CRM has around its pages, for Nora, in one tab. It notes what is opened. */
export function InCrm({
  records,
  canEdit = true,
  place = "crm-contacts",
  opened = [],
  members = [],
  nav: given,
  children,
}: {
  records: RecordsOfPage;
  canEdit?: boolean;
  /** The page that is open. */
  place?: Place;
  opened?: Opened[];
  members?: object[];
  /** For a page that is shown where it was opened. */
  nav?: Navigation;
  children: ReactNode;
}) {
  const [cache] = useState(() => new QueryClient());
  const nav = (given ?? {
    ...{ active: "tab", tab: { id: "tab", step: "one", place, back: [], forward: [] } },
    go: (to: Place) => void opened.push({ place: to }),
    open(to: Place, { as, separate }: { as?: string; separate?: boolean } = {}) {
      opened.push({ place: to, ...(as && { as }), ...(separate && { separate }) });
      return "tab";
    },
  }) as unknown as Navigation;
  const people = {
    client: createClientWith("https://north.example.test", () =>
      Promise.resolve(Response.json(members)),
    ),
    actor: { instance_id: "one", account_id: "nora" },
    workspace: { workspace_id: "north", role: canEdit ? "admin" : "viewer" },
    ...{ signedOut: () => {}, recheck: () => {} },
  } as unknown as TeamProps;
  return (
    <QueryClientProvider client={cache}>
      <CrmAround {...{ records, people, nav }}>{children}</CrmAround>
    </QueryClientProvider>
  );
}
