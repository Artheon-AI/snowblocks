import { Dialog } from "@base-ui/react/dialog";
import { Toast } from "@base-ui/react/toast";
import type { LucideIcon } from "lucide-react";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FC,
  type ReactNode,
  type RefObject,
} from "react";

import { FormWindow } from "@/components/form-window";
import { later } from "@/components/later";
import { Scrim } from "@/components/window";
import { Messages } from "@/features/records/messages";
import type { KindsOnTimeline } from "@/features/records/on-timeline";
import {
  RecordsProvider,
  type Opening,
  type OpeningBeside,
  type Source,
} from "@/features/records/source";
import type { Views } from "@/features/records/table/views";
import { keptOf, type Trails, type Way } from "@/features/records/way-back";
import { goneFrom } from "@/features/records/way";
import type { Navigation } from "@/features/tabs/use-navigation";
import type { TeamProps } from "@/features/team/types";
import { goOnHere } from "@/lib/focus";
import { hasPage, type KindWith } from "@/lib/kinds";
import {
  changesPlace,
  isUnderRecords,
  notePlace,
  recordPlace,
  type Place,
  type RecordKind,
} from "@/lib/place";
import { editsRecords, managesTeam } from "@/lib/roles";
import { hasJustBegun, useToday, useTodayHere } from "@/lib/today";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Named, Query } from "@/sync/records/types";
import { useTypedForm } from "@/sync/unsaved";
import { DealWindows, useAsking } from "./deals/deal-windows";
import type { TypedDeal } from "./deals/deal-draft";
import { EndingOfDeals } from "./deals/use-ending";
import { ofDeals } from "./deals/of-deals";
import type { Draft } from "./making";
import type { NewOneProps, OwnWindow } from "./forms";
import { allKinds, allOf } from "./kinds";
import { KeepsLines } from "./lines";
import { useRates } from "./settings-query";
import { createQuestions, type Questions } from "./tasks/questions";
import { createStepLines, type StepLines } from "./tasks/step-lines";
import type { TaskData } from "./tasks/tasks-of";
import { useTasksShown, type TasksShown } from "./tasks/tasks-shown";

/** The windows that add a record. A page is there before their code is, which follows it at once. */
const NewOne = later<NewOneProps>(
  "window",
  () => import("./forms").then(({ NewOne }) => NewOne),
  (words, { isOpen, close }) => (
    <Dialog.Root open={isOpen} onOpenChange={(open) => !open && close()}>
      <Dialog.Portal>
        <Scrim />
        {/* The one that takes its place has the keyboard then. */}
        <FormWindow title="New in CRM" finalFocus={false}>
          {words}
        </FormWindow>
      </Dialog.Portal>
    </Dialog.Root>
  ),
);
const AFTER = 1_000;
/** A window for a new one that another block brings, with a `ready` that asks for its code. */
export type OtherWindow = FC<Omit<NewOneProps, "kind">> & { ready: () => Promise<unknown> };
/** They go by the kind that they add. */
export type OtherWindows = Record<Exclude<KindWith<"window">, OwnWindow>, OtherWindow>;

/**
 * All open pages of an instance see midnight in the same quarter of a minute, so each of them asks
 * at another moment of the first minute: a hundred pages with six lists are ten questions a second.
 * The first seconds are for clocks that are a little ahead. Whoever comes later waits for nothing.
 */
const [EARLIEST, LATEST] = [5_000, 60_000];
const spread = () => EARLIEST + Math.random() * (LATEST - EARLIEST);

const wayOf = (from: Query | Way): Way => ("query" in from ? from : { query: from });
/** Whether a table shows the very list that they opened a record from. */
const isListOf = (table: Way | undefined, from: Query | Way | undefined) =>
  !!table &&
  !!from &&
  !table.fixed &&
  !wayOf(from).fixed &&
  JSON.stringify(table.query) === JSON.stringify(wayOf(from).query);
/** What the table of a kind shows in a tab. */
const tableKey = (tab: string, kind: string) => `${tab} ${kind}`;

/** The list that somebody goes through. */
export type Trail = Way & {
  /** They opened the record from it, so it is somewhere in there. */
  isOpener: boolean;
};
/** A part of the page of every record that another block brings, such as its notes. */
export type PartOfRecord = {
  name: string;
  Count: FC<{ id: string }>;
  Shows: FC<{ id: string }>;
  /** What it says wherever somebody is. */
  Everywhere?: FC;
  /** Begins a new one from the top of the page, with a button and a key. Then the part opens. */
  begins?: Begins;
};
export type Begins = {
  /** What stands on the button. */
  name: string;
  key: string;
  icon: LucideIcon;
} & (
  | {
      /** What it begins. With a record in front nobody needs the window for that. */
      kind: KindWith<"window">;
      begin: (records: RecordsOfPage, about: Named) => void;
    }
  /** It is typed in the field with this `data-line`. Where that is in sight nobody goes elsewhere. */
  | { line: string }
);
export type Crm = {
  /** What stands on the page of a record after its own parts. */
  more: PartOfRecord[];
  /** Opens the window for a new one, which knows this already. Missing for whoever only reads. */
  add: ((kind: KindWith<"window">, known?: Partial<Draft>) => void) | undefined;
  /**
   * The list from which somebody opened the record of the page, or the one beside it, or else that
   * of the table of its kind in this tab.
   */
  trail: (of: keyof Trails, kind: RecordKind) => Trail | undefined;
  /** The table of this kind shows this list now, and whoever goes through it goes on in it. */
  follow: (kind: RecordKind, now: Query, view: string | undefined) => void;
  /** Opens the stages and the reasons, from one of them. Missing for whoever cannot change them. */
  arrange: ((stage?: string) => void) | undefined;
  /** The page of a record that was opened at one of its parts, each time as another object. */
  openedAt: { place: Place; part: string } | undefined;
  /** Whether the window for a new one is open. */
  isAdding: boolean;
  /**
   * What stands in the form of a board. It waits here while its column is folded, after that was
   * removed, and while they look at another page.
   */
  typed: RefObject<TypedDeal | undefined>;
  keepTyped: (now: TypedDeal | undefined) => void;
  /** What the page with all tasks shows. */
  tasks: TasksShown;
  /** Leads to that page. */
  toTasks: () => void;
  /** Deals of which somebody has to say what comes next. */
  questions: Questions;
  /** The lines on the cards in which somebody says the next step. */
  steps: StepLines;
  /** Leads to the line for a new task on the page of the record in front, if it has one. */
  toTaskLine: () => boolean;
  /** That page has one now, until the answer is called. */
  hasTaskLine: (go: () => void) => () => void;
  /** The page of the record in front begins one of this kind itself, until the answer is called. */
  begins: (begin: Beginner) => () => void;
};
/** False if it has no place for one of this kind. */
type Beginner = (kind: KindWith<"window">) => boolean;
const none: PartOfRecord[] = [];
/** Nobody did anything before the records are there. */
const nothingDone = { acts: () => [], watchActs: () => () => {} };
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
  views: { way },
  more = none,
  windows,
  onTimeline,
  children,
}: {
  /** Missing until this membership has its records. */
  records: RecordsOfPage | undefined;
  people: TeamProps;
  nav: Navigation;
  views: Views;
  more?: PartOfRecord[];
  windows: OtherWindows;
  /** What stands on the timeline of a record beside its changes. */
  onTimeline: KindsOnTimeline;
  children: ReactNode;
}) {
  /** By the step of the tab at which they opened the record. */
  const [trails, setTrails] = useState(way.kept.trails);
  /** What the table of each tab shows. */
  const [tables, setTables] = useState(way.kept.tables);
  const keep = useEffectEvent(() => {
    if (!records) return;
    const kept = (one: Way | "table" | undefined) =>
      one && one !== "table" ? keptOf(records, one) : one;
    way.goOn({
      trails: Object.fromEntries(
        Object.entries(trails).map(([step, { page, beside }]) => [
          step,
          { page: kept(page), beside: kept(beside) },
        ]),
      ),
      tables: Object.fromEntries(
        Object.entries(tables).flatMap(([key, one]) => {
          const list = keptOf(records, one);
          return list ? [[key, list]] : [];
        }),
      ),
    });
  });
  useEffect(() => keep(), [trails, tables]);
  useEffect(() => {
    const last = () => keep();
    window.addEventListener("pagehide", last);
    return () => window.removeEventListener("pagehide", last);
  }, []);
  const latestTables = useRef(tables);
  useLayoutEffect(() => void (latestTables.current = tables));
  const latest = useRef(nav);
  useLayoutEffect(() => void (latest.current = nav));
  const { rates, askRates } = useRates(people);
  const zone = people.workspace.time_zone;
  // What is late and what this month brought are other records once a day is over.
  const today = useToday(zone);
  useEffect(
    () => records?.days.begin(today, hasJustBegun(zone, LATEST) ? spread() : 0),
    [records, today, zone],
  );
  const knownZone = useRef(zone);
  useEffect(() => {
    if (knownZone.current === zone) return;
    knownZone.current = zone;
    records?.days.moved();
  }, [records, zone]);
  const todayHere = useTodayHere();
  const knownHere = useRef(todayHere);
  useEffect(() => {
    if (knownHere.current === todayHere) return;
    knownHere.current = todayHere;
    records?.days.beganHere();
  }, [records, todayHere]);
  /** They go on through this list from the record that they opened just now. */
  const goOn = useCallback((step: string, change: Trails, from?: string) => {
    setTrails((all) => ({
      ...all,
      [step]: { ...(from && all[from]), ...change },
    }));
  }, []);
  const [openedAt, setOpenedAt] = useState<Crm["openedAt"]>();
  // They stay the same, or every cell would be drawn again with the page.
  const open = useCallback(
    (said: Parameters<Source["open"]>[0], of: string, how: Opening = {}) => {
      const { tab, go, pass } = latest.current;
      const { separate, from, isNext } = how;
      let [kind, id, part] = [said, of, how.part];
      if (kind === "changes") return void go(changesPlace(id), separate);
      if (kind === "note") return void go(notePlace(id), separate);
      if (kind === "task") {
        const { about } = (records?.get(id) ?? {}) as Partial<TaskData>;
        const to = about?.find((one) => hasPage(one.kind) && !goneFrom(records!, one.id));
        if (!to || !hasPage(to.kind)) return void go("crm-tasks", separate);
        [kind, id, part] = [to.kind, to.id, "Tasks"];
      }
      const place = recordPlace(kind, id);
      if (part) setOpenedAt({ place, part });
      if (isNext) return void pass(place);
      const table = latestTables.current[tableKey(tab.id, kind)];
      // The table knows which view it is.
      goOn(go(place, separate).step, {
        page: from && (isListOf(table, from) ? table : wayOf(from)),
      });
    },
    [goOn, records],
  );
  const beside = useCallback(
    (kind: RecordKind, id: string, { from, isNext, isToggle }: OpeningBeside = {}) => {
      const { tab, beside: show, closePeek } = latest.current;
      const place = recordPlace(kind, id);
      if (isToggle && tab.peek === place) return closePeek();
      // One in the trash stands only on its page.
      if (records && goneFrom(records, id)) return;
      // From anywhere else it opens beside the page with all of its kind.
      const next = show(place, isUnderRecords(tab.place) ? tab.place : allOf(kind).page);
      if (isNext) return;
      const table = latestTables.current[tableKey(next.id, kind)];
      const its = isListOf(table, from) ? "table" : from && wayOf(from);
      // The page under it goes on in its own list.
      goOn(next.step, { beside: its }, next.place === tab.place ? tab.step : undefined);
    },
    [goOn, records],
  );
  const { active } = nav;
  const { step } = nav.tab;
  const follow = useCallback(
    (kind: RecordKind, query: Query, view: string | undefined) =>
      setTables((all) => ({ ...all, [tableKey(active, kind)]: { query, view } })),
    [active],
  );
  const canEdit = !!records && editsRecords(people.workspace.role);

  const [about, setAbout] = useState<{
    kind: KindWith<"window">;
    known?: Partial<Draft> | undefined;
  }>();
  const [isAdding, setAdding] = useState(false);
  /** Each time it is a new window. One that still fades out is saving, and would stay locked. */
  const [opened, setOpened] = useState(0);
  /** What had the keyboard. The window takes it before anything else could note that. */
  const opener = useRef<Element>(null);
  const isShowing = useRef(false);
  const beginner = useRef<Beginner>(undefined);
  const begins = useCallback((begin: Beginner) => {
    beginner.current = begin;
    return () => {
      if (beginner.current === begin) beginner.current = undefined;
    };
  }, []);
  const add = useCallback((kind: KindWith<"window">, known?: Partial<Draft>) => {
    if (beginner.current?.(kind)) return;
    isShowing.current = false;
    opener.current = document.activeElement;
    setAbout({ kind, known });
    setOpened((times) => times + 1);
    setAdding(true);
  }, []);
  const typed = useRef<TypedDeal>(undefined);
  const [hasTyped, setHasTyped] = useState(false);
  useTypedForm(hasTyped);
  const keepTyped = useCallback((now: TypedDeal | undefined) => {
    typed.current = now;
    setHasTyped(!!now);
  }, []);
  const tasks = useTasksShown(nav.tab.place === "crm-tasks");
  const toTasks = useCallback(() => void latest.current.go("crm-tasks"), []);
  const questions = useMemo(() => createQuestions(records ?? nothingDone), [records]);
  useEffect(() => questions.follow(), [questions]);
  const [steps] = useState(createStepLines);
  const taskLine = useRef<() => void>(undefined);
  const hasTaskLine = useCallback((go: () => void) => {
    taskLine.current = go;
    return () => {
      if (taskLine.current === go) taskLine.current = undefined;
    };
  }, []);
  const toTaskLine = useCallback(() => {
    const { current: go } = taskLine;
    go?.();
    return !!go;
  }, []);
  const { ask, ...asking } = useAsking();
  const manages = canEdit && managesTeam(people.workspace.role);
  const crm = useMemo<Crm>(
    () => ({
      arrange: manages ? (start) => ask({ window: "stages", start }) : undefined,
      add: canEdit ? add : undefined,
      trail(of, kind) {
        const from = trails[step]?.[of];
        const way = !from || from === "table" ? tables[tableKey(active, kind)] : from;
        return way && { ...way, isOpener: !!from };
      },
      follow,
      isAdding: isAdding && canEdit,
      ...{ openedAt, typed, keepTyped, more, tasks, toTasks },
      ...{ questions, steps, toTaskLine, hasTaskLine, begins },
    }),
    [
      canEdit,
      manages,
      ask,
      add,
      trails,
      tables,
      follow,
      active,
      step,
      isAdding,
      openedAt,
      keepTyped,
      more,
      tasks,
      toTasks,
      questions,
      steps,
      toTaskLine,
      hasTaskLine,
      begins,
    ],
  );
  const { ending, block } = useMemo(
    () => ofDeals(canEdit ? records : undefined, zone, ask, manages),
    [canEdit, records, zone, ask, manages],
  );
  useEffect(() => {
    if (!canEdit) return;
    // One that does not load now is asked for again once somebody opens it.
    const all = [NewOne, ...Object.values(windows)];
    const timer = setTimeout(() => all.forEach((one) => void one.ready().catch(() => {})), AFTER);
    return () => clearTimeout(timer);
  }, [canEdit, windows]);
  /** What the window is told, whichever it is. */
  const given = {
    ...{ opened, isOpen: crm.isAdding, known: about?.known },
    toAll() {
      const page = about && allKinds[about.kind].all;
      if (page) latest.current.go(page);
    },
    close: () => setAdding(false),
    // They go on in the one that opens beside the page.
    finalFocus() {
      const from = opener.current;
      if (isShowing.current) {
        setTimeout(() => goOnHere(document.querySelector("[data-peek]")));
        return false;
      }
      if (!(from instanceof HTMLElement) || !from.isConnected) return true;
      if (from.tabIndex >= 0) return from;
      // A line of a list has it itself, and not the first button in it.
      setTimeout(() => from.focus({ preventScroll: true }));
      return false;
    },
    show(kind: RecordKind, id: string) {
      setAdding(false);
      isShowing.current = true;
      beside(kind, id);
    },
  };
  const Other = about && windows[about.kind as keyof OtherWindows];
  return (
    <RecordsProvider
      {...{ people, records, open, beside, canEdit, rates, askRates, block, onTimeline }}
      kinds={allKinds}
      canErase={managesTeam(people.workspace.role)}
    >
      <Toast.Provider>
        <InCrm value={crm}>
          <EndingOfDeals value={ending}>
            <KeepsLines records={records}>{children}</KeepsLines>
          </EndingOfDeals>
          {records && (
            <>
              <Messages />
              {more.map(({ name, Everywhere }) => Everywhere && <Everywhere key={name} />)}
              <DealWindows {...asking} />
              {Other ? (
                <Other {...given} />
              ) : (
                about && <NewOne {...given} kind={about.kind as OwnWindow} />
              )}
            </>
          )}
        </InCrm>
      </Toast.Provider>
    </RecordsProvider>
  );
}
