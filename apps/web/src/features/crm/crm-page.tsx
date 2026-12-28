import { Dialog } from "@base-ui/react/dialog";
import { Toast } from "@base-ui/react/toast";
import { useCallback, useLayoutEffect, useRef, useState, type ComponentProps } from "react";

import { Scrim } from "@/components/window";
import { RecordsProvider, useSource, type Opening } from "@/features/records/source";
import type { Navigation } from "@/features/tabs/use-navigation";
import type { TeamProps } from "@/features/team/types";
import { recordIn, recordPlace, type RecordKind } from "@/lib/place";
import { editsRecords } from "@/lib/roles";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Query } from "@/sync/records/types";
import { AddRecord } from "./add-record";
import { AddedMessages, useAdded } from "./added";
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
      <Toast.Provider>
        <Pages {...{ record }} trail={trails.get(nav.active)} />
        <AddedMessages />
      </Toast.Provider>
    </RecordsProvider>
  );
}

/** What the window for adding is about. */
type Adding = {
  kind: RecordKind;
  company?: string;
  /** Whoever opened it hears the new ID. */
  added?: (id: string) => void;
};

/** The page of this tab, and the window for adding over it. */
function Pages({
  record,
  trail,
}: {
  record: ReturnType<typeof recordIn>;
  trail: ComponentProps<typeof RecordPage>["trail"];
}) {
  const { canEdit } = useSource();
  const [about, setAbout] = useState<Adding>({ kind: "contact" });
  const [isAdding, setAdding] = useState(false);
  /** Each time it is a new window. One that still fades out is saving, and would stay locked. */
  const [opened, setOpened] = useState(0);
  const said = useAdded();
  const add = (next: Adding) => {
    setAbout(next);
    setOpened((times) => times + 1);
    setAdding(true);
  };
  const close = () => setAdding(false);
  return (
    <>
      {record ? (
        <RecordPage
          {...{ ...record, trail }}
          add={canEdit ? (company, added) => add({ kind: "contact", company, added }) : undefined}
        />
      ) : (
        <ContactsPage add={canEdit ? (kind) => add({ kind }) : undefined} />
      )}
      <Dialog.Root
        open={isAdding && canEdit}
        // A stray click must not throw away what someone typed.
        disablePointerDismissal
        onOpenChange={(open) => !open && close()}
      >
        <Dialog.Portal>
          <Scrim />
          <AddRecord
            key={opened}
            kind={about.kind}
            company={about.company}
            close={close}
            added={(id) => {
              close();
              about.added?.(id);
              said({ kind: about.kind, id });
            }}
          />
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
