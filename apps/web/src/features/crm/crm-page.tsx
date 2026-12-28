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
import { recordKinds } from "./kinds";
import { RecordPage } from "./record-page";
import { RecordsPage } from "./records-page";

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
  const kind = nav.tab.place === recordKinds.company.page ? "company" : "contact";
  return (
    <RecordsProvider {...{ people, records, open }} canEdit={editsRecords(people.workspace.role)}>
      <Toast.Provider>
        <Pages {...{ record, kind, nav }} trail={trails.get(nav.active)} />
        <AddedMessages />
      </Toast.Provider>
    </RecordsProvider>
  );
}

/** The page of this tab, and the window for adding over it. */
function Pages({
  record,
  nav,
  kind: shown,
  trail,
}: {
  record: ReturnType<typeof recordIn>;
  nav: Navigation;
  /** The kind of the table, where no record is open. */
  kind: RecordKind;
  trail: ComponentProps<typeof RecordPage>["trail"];
}) {
  const { canEdit } = useSource();
  const [kind, setKind] = useState<RecordKind>("contact");
  const [isAdding, setAdding] = useState(false);
  /** Each time it is a new window. One that still fades out is saving, and would stay locked. */
  const [opened, setOpened] = useState(0);
  const said = useAdded();
  /** Whoever wants to know what was added. */
  const wants = useRef<(id: string) => void>(undefined);
  const wasAdded = useRef(false);
  const add = (next: RecordKind, added: (id: string) => void) => {
    wants.current = added;
    wasAdded.current = false;
    setKind(next);
    setOpened((times) => times + 1);
    setAdding(true);
  };
  const close = () => setAdding(false);
  return (
    <>
      {record ? (
        <RecordPage {...record} trail={trail} />
      ) : (
        <RecordsPage
          key={shown}
          kind={shown}
          layout={nav.tables[shown]}
          arrange={(change) => nav.arrange(shown, change)}
          add={canEdit ? (added) => add(shown, added) : undefined}
        />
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
            {...{ kind, close }}
            // The table selects the new one, and has the keyboard then.
            finalFocus={() => !wasAdded.current}
            added={(id) => {
              close();
              said({ kind, id });
              wasAdded.current = true;
              wants.current?.(id);
            }}
          />
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
