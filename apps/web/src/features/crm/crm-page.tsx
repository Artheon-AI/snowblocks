import { Dialog } from "@base-ui/react/dialog";
import { Toast } from "@base-ui/react/toast";
import { useCallback, useLayoutEffect, useRef, useState, type ComponentProps } from "react";

import { Scrim } from "@/components/window";
import { ChangesPage } from "@/features/records/changes-page";
import { Messages, useUndoLast } from "@/features/records/messages";
import { RecordsProvider, useSource, type Opening } from "@/features/records/source";
import { useAsked, type Views } from "@/features/records/table/views";
import type { Navigation } from "@/features/tabs/use-navigation";
import type { TeamProps } from "@/features/team/types";
import { changesIn, changesPlace, recordIn, recordPlace, type RecordKind } from "@/lib/place";
import { editsRecords, managesTeam } from "@/lib/roles";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Query } from "@/sync/records/types";
import { AddRecord } from "./add-record";
import { recordKinds } from "./kinds";
import { RecordPage } from "./record-page";
import { RecordsPage } from "./records-page";
import { TrashPage } from "./trash-page";
import { useUndoKey } from "./use-keys";

/** The list that somebody goes through in a tab, by the ID of the tab. Only this page knows it. */
export type Trails = Map<string, Query>;

/** Every page of the CRM. */
export function CrmPage({
  records,
  people,
  nav,
  trails,
  views,
}: {
  /** Missing until this membership has its records. */
  records: RecordsOfPage | undefined;
  people: TeamProps;
  nav: Navigation;
  trails: Trails;
  views: Views;
}) {
  const latest = useRef(nav);
  useLayoutEffect(() => void (latest.current = nav));
  // It stays the same, or every cell would be drawn again with the page.
  const open = useCallback(
    (kind: RecordKind | "changes", id: string, { separate, from }: Opening = {}) => {
      const tab = latest.current.go(
        kind === "changes" ? changesPlace(id) : recordPlace(kind, id),
        separate,
      );
      if (from) trails.set(tab, from);
    },
    [trails],
  );
  if (!records) return null;
  const record = recordIn(nav.tab.place);
  const kind = nav.tab.place === recordKinds.company.page ? "company" : "contact";
  return (
    <RecordsProvider
      {...{ people, records, open }}
      canEdit={editsRecords(people.workspace.role)}
      canErase={managesTeam(people.workspace.role)}
    >
      {/* What one workspace says is nothing for the next one. */}
      <Toast.Provider key={people.workspace.workspace_id}>
        <Pages {...{ record, kind, nav, views }} trail={trails.get(nav.active)} />
        <Messages />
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
  nav,
  views,
  kind: shown,
  trail,
}: {
  record: ReturnType<typeof recordIn>;
  nav: Navigation;
  views: Views;
  /** The kind of the table, where no record is open. */
  kind: RecordKind;
  trail: ComponentProps<typeof RecordPage>["trail"];
}) {
  const { canEdit } = useSource();
  const [about, setAbout] = useState<Adding>({ kind: "contact" });
  const [isAdding, setAdding] = useState(false);
  /** Each time it is a new window. One that still fades out is saving, and would stay locked. */
  const [opened, setOpened] = useState(0);
  const undoLast = useUndoLast();
  useUndoKey(canEdit ? undoLast : undefined);
  const tab = nav.active;
  const asked = useAsked(views, tab, shown);
  const wasAdded = useRef(false);
  /** What had the keyboard. The window takes it before anything else could note that. */
  const opener = useRef<Element>(null);
  const add = (next: Adding) => {
    wasAdded.current = false;
    opener.current = document.activeElement;
    setAbout(next);
    setOpened((times) => times + 1);
    setAdding(true);
  };
  const close = () => setAdding(false);
  const { place } = nav.tab;
  /** The kind that they looked at in the trash last. */
  const [trashed, setTrashed] = useState<RecordKind>("contact");
  const changes = changesIn(place);
  return (
    <>
      {changes || place === "crm-changes" ? (
        <ChangesPage key={place} id={changes} />
      ) : place === "crm-trash" ? (
        <TrashPage key={tab} start={trashed} opened={setTrashed} />
      ) : record ? (
        <RecordPage
          {...{ ...record, trail }}
          erased={() => {
            setTrashed(record.kind);
            nav.go("crm-trash");
          }}
          add={canEdit ? (company, added) => add({ kind: "contact", company, added }) : undefined}
        />
      ) : (
        <RecordsPage
          // Each tab looks for something else.
          key={`${tab} ${shown}`}
          kind={shown}
          layout={nav.tables[shown]}
          arrange={(change) => nav.arrange(shown, change)}
          asked={asked}
          ask={(change) => views.ask(tab, shown, change)}
          start={views.spot(tab, shown)}
          leave={(spot) => views.leave(tab, shown, spot)}
          add={canEdit ? (added) => add({ kind: shown, added }) : undefined}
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
            kind={about.kind}
            company={about.company}
            close={close}
            // The table selects the new one, and has the keyboard then.
            finalFocus={() => {
              if (!record && wasAdded.current) return false;
              const from = opener.current;
              return from instanceof HTMLElement && from.isConnected ? from : true;
            }}
            added={(id) => {
              close();
              wasAdded.current = true;
              about.added?.(id);
            }}
          />
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
