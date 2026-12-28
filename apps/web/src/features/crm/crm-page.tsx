import { useCallback, useLayoutEffect, useRef } from "react";

import { RecordsProvider, type Opening } from "@/features/records/source";
import type { Navigation } from "@/features/tabs/use-navigation";
import type { TeamProps } from "@/features/team/types";
import { recordIn, recordPlace, type RecordKind } from "@/lib/place";
import { editsRecords } from "@/lib/roles";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Query } from "@/sync/records/types";
import { ContactsPage } from "./contacts-page";
import { RecordPage } from "./record-page";

/** The list that somebody goes through in a tab, by the ID of the tab. Only this page knows it. */
export type Trails = Map<string, Query>;

/** Every page of the CRM. */
export function CrmPage({
  records,
  people,
  nav,
  trails,
}: {
  /** Missing until this membership has its records. */
  records: RecordsOfPage | undefined;
  people: TeamProps;
  nav: Navigation;
  trails: Trails;
}) {
  const latest = useRef(nav);
  useLayoutEffect(() => void (latest.current = nav));
  // It stays the same, or every cell would be drawn again with the page.
  const open = useCallback(
    (kind: RecordKind, id: string, { separate, from }: Opening = {}) => {
      const tab = latest.current.go(recordPlace(kind, id), separate);
      if (from) trails.set(tab, from);
    },
    [trails],
  );
  if (!records) return null;
  const record = recordIn(nav.tab.place);
  return (
    <RecordsProvider {...{ people, records, open }} canEdit={editsRecords(people.workspace.role)}>
      {record ? <RecordPage {...record} trail={trails.get(nav.active)} /> : <ContactsPage />}
    </RecordsProvider>
  );
}
