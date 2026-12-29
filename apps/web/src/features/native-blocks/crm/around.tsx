import { Dialog } from "@base-ui/react/dialog";
import { Toast } from "@base-ui/react/toast";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { Scrim } from "@/components/window";
import { Messages } from "@/features/records/messages";
import { RecordsProvider, type Opening } from "@/features/records/source";
import type { Navigation } from "@/features/tabs/use-navigation";
import type { TeamProps } from "@/features/team/types";
import { changesPlace, isUnderRecords, recordPlace, type RecordKind } from "@/lib/place";
import { editsRecords, managesTeam } from "@/lib/roles";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Query } from "@/sync/records/types";
import { AddRecord } from "./add-record";
import type { Draft } from "./draft";
import { recordKinds } from "./kinds";
import { KeepsLines } from "./lines";

/** The list that somebody goes through in a tab, by the tab and the kind. Only this page knows it. */
const trailKey = (tab: string, kind: RecordKind) => `${tab} ${kind}`;

/** The list that somebody goes through. */
export type Trail = {
  query: Query;
  /** They opened the record from it, so it is somewhere in there. */
  isOpener: boolean;
};
type Crm = {
  /** Opens the window for a new one, which knows this already. Missing for whoever only reads. */
  add: ((kind: RecordKind, known?: Partial<Draft>) => void) | undefined;
  /**
   * The list from which somebody opened a record of this kind in the tab that is open, or else that
   * of the table there.
   */
  trail: (kind: RecordKind) => Trail | undefined;
  /** The table of this kind shows this list now, and whoever goes through it goes on in it. */
  follow: (kind: RecordKind, now: Query) => void;
  /** Whether the window for a new one is open. */
  isAdding: boolean;
};
const InCrm = createContext<Crm | null>(null);
export function useCrm() {
  const crm = use(InCrm);
  if (!crm) throw new Error("This is only inside of CrmAround");
  return crm;
}

/**
 * What the CRM needs around the whole workspace: its records, the window for a new one, and what
 * it says once something is done. So every page and window can open, add and restore records.
 */
export function CrmAround({
  records,
  people,
  nav,
  children,
}: {
  /** Missing until this membership has its records. */
  records: RecordsOfPage | undefined;
  people: TeamProps;
  nav: Navigation;
  children: ReactNode;
}) {
  const [trails, setTrails] = useState<Record<string, Query | "table">>({});
  /** What the table of each tab shows, by the same key. */
  const [tables, setTables] = useState<Record<string, Query>>({});
  const latestTables = useRef(tables);
  useLayoutEffect(() => void (latestTables.current = tables));
  const latest = useRef(nav);
  useLayoutEffect(() => void (latest.current = nav));
  const zone = people.workspace.time_zone;
  const knownZone = useRef(zone);
  useEffect(() => {
    if (knownZone.current === zone) return;
    knownZone.current = zone;
    records?.otherDays();
  }, [records, zone]);
  // It stays the same, or every cell would be drawn again with the page.
  const open = useCallback(
    (kind: RecordKind | "changes", id: string, { separate, from, as, isPassed }: Opening = {}) => {
      const { go, open: opens, tab } = latest.current;
      if (kind === "changes") return void go(changesPlace(id), separate);
      // From anywhere else it opens over the page with all of its kind.
      const over = isUnderRecords(tab.place) ? tab.place : recordKinds[kind].page;
      const shown = opens(recordPlace(kind, id), {
        over,
        ...(as && { as }),
        ...(separate && { separate }),
        ...(isPassed && { isPassed }),
      });
      if (!from) return;
      const key = trailKey(shown, kind);
      const isTable = JSON.stringify(from) === JSON.stringify(latestTables.current[key]);
      setTrails((all) => ({ ...all, [key]: isTable ? "table" : from }));
    },
    [],
  );
  const { active } = nav;
  const follow = useCallback(
    (kind: RecordKind, now: Query) =>
      setTables((all) => ({ ...all, [trailKey(active, kind)]: now })),
    [active],
  );
  const canEdit = !!records && editsRecords(people.workspace.role);

  const [about, setAbout] = useState<{ kind: RecordKind; known?: Partial<Draft> | undefined }>({
    kind: "company",
  });
  const [isAdding, setAdding] = useState(false);
  /** Each time it is a new window. One that still fades out is saving, and would stay locked. */
  const [opened, setOpened] = useState(0);
  /** What had the keyboard. The window takes it before anything else could note that. */
  const opener = useRef<Element>(null);
  const wasAdded = useRef(false);
  const add = useCallback((kind: RecordKind, known?: Partial<Draft>) => {
    wasAdded.current = false;
    opener.current = document.activeElement;
    setAbout({ kind, known });
    setOpened((times) => times + 1);
    setAdding(true);
  }, []);
  const crm = useMemo<Crm>(
    () => ({
      add: canEdit ? add : undefined,
      trail(kind) {
        const [from, table] = [trails, tables].map((all) => all[trailKey(active, kind)]);
        const query = !from || from === "table" ? (table as Query | undefined) : from;
        return query && { query, isOpener: !!from };
      },
      follow,
      isAdding: isAdding && canEdit,
    }),
    [canEdit, add, trails, tables, follow, active, isAdding],
  );
  return (
    <RecordsProvider
      {...{ people, records, open, canEdit }}
      canErase={managesTeam(people.workspace.role)}
    >
      <Toast.Provider>
        <InCrm value={crm}>
          <KeepsLines records={records}>{children}</KeepsLines>
          {records && (
            <>
              <Messages />
              <Dialog.Root
                open={crm.isAdding}
                // A stray click must not throw away what someone typed.
                disablePointerDismissal
                onOpenChange={(open) => !open && setAdding(false)}
              >
                <Dialog.Portal>
                  <Scrim />
                  <AddRecord
                    key={opened}
                    {...about}
                    close={() => setAdding(false)}
                    // The table selects the new one, and has the keyboard then.
                    finalFocus={() => {
                      const from = opener.current;
                      if (wasAdded.current) return false;
                      return from instanceof HTMLElement && from.isConnected ? from : true;
                    }}
                    added={(id) => {
                      setAdding(false);
                      wasAdded.current = true;
                      open(about.kind, id);
                    }}
                  />
                </Dialog.Portal>
              </Dialog.Root>
            </>
          )}
        </InCrm>
      </Toast.Provider>
    </RecordsProvider>
  );
}
