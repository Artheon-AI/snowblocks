import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { ChangesPage } from "@/features/records/changes-page";
import { useUndoLast } from "@/features/records/messages";
import { PeekFrame } from "@/features/records/peek";
import { OwnRunLine, type RunShown } from "@/features/records/run-line";
import { RunWindows } from "@/features/records/run-window";
import { useSource } from "@/features/records/source";
import { useAsked, type Views } from "@/features/records/table/views";
import { useScene } from "@/features/records/use-scene";
import type { Navigation } from "@/features/tabs/use-navigation";
import {
  changesIn,
  listedOn,
  noteIn,
  pageOf,
  recordIn,
  recordPages,
  viewIn,
  viewPlace,
  type RecordKind,
} from "@/lib/place";
import type { RecordsOfPage } from "@/sync/records/records";
import { useOf } from "@/sync/records/use-records";
import { useCrm } from "./around";
import { allOf, recordKinds } from "./kinds";
import { RecordPage } from "./record-page";
import { RecordsPage } from "./records-page";
import { Stepper } from "./stepper";
import { TasksPage } from "./tasks/tasks-page";
import { lastLine } from "./tasks/use-line-focus";
import { besideOf } from "./tasks/walk";
import { useKeys, useLeaveKey, useUndoKey } from "@/features/records/use-keys";
import type { TaskData } from "./tasks/tasks-of";
import { ViewTabs } from "./view-tabs";

type Props = {
  nav: Navigation;
  views: Views;
  /** The end of the header, and the place beside the page. Missing until they are drawn. */
  headEnd: HTMLElement | null;
  side: HTMLElement | null;
  /** A window lies over all of it. */
  covered: boolean;
  /** Opens the window with what was deleted. */
  trash: () => void;
  /** The page with all notes, which another block brings. */
  Notes?: ComponentType<{
    nav: Navigation;
    isBeside: boolean;
    part: string | undefined;
    setPart: (part: string | undefined) => void;
  }>;
};

/** Every page of the CRM, with the record that is open beside it. */
export function CrmPage({
  records,
  ...props
}: Props & {
  /** Missing until this membership has its records. */
  records: RecordsOfPage | undefined;
}) {
  return records ? <Pages {...props} /> : null;
}

function Pages({ nav, views, headEnd, side, covered, trash, Notes }: Props) {
  const { canEdit, records } = useSource();
  const { trail, isAdding, openedAt, add, tasks, toTaskLine } = useCrm();
  const undoLast = useUndoLast();
  useUndoKey(canEdit ? undoLast : undefined);
  const { active: tab } = nav;
  const { place, peek, step } = nav.tab;
  const record = recordIn(place);
  const listed = listedOn(place);
  const { way } = views;
  /** The part of a record that they look at, which stays while they go from one to the next. */
  const [partOfPage, setPartOfPage] = useState(way.kept.scenes[step]?.part);
  const [partOfPeek, setPartOfPeek] = useState<string>();
  const [lastStep, setLastStep] = useState(step);
  if (lastStep !== step) {
    setLastStep(step);
    const before = way.kept.scenes[step];
    if (before) setPartOfPage(before.part);
  }
  const [lastOpened, setLastOpened] = useState<typeof openedAt>();
  if (lastOpened !== openedAt && openedAt?.place === place) {
    setLastOpened(openedAt);
    setPartOfPage(openedAt.part);
  }
  const page = useRef<HTMLDivElement>(null);
  // Whichever note is open, the page around it is the same.
  useScene(page, way, { step, place: noteIn(place) ? "crm-notes" : place, part: partOfPage });
  /** What an agent changed, in a window over all of it. */
  const [run, setRun] = useState<RunShown>();
  const opener = useRef<Element>(null);
  function showRun(what: RunShown) {
    opener.current = document.activeElement;
    setRun(what);
  }
  const isAway = covered || isAdding || !!run;
  const changes = changesIn(place);
  const tabsOf = listed && recordKinds[listed].views;
  // The page alone is the first of its tabs.
  const view = tabsOf && (viewIn(place) ?? Object.keys(tabsOf)[0]);
  function showView(next: string, separate = false) {
    const to = viewPlace(recordPages[listed!], next);
    if (next === view && !separate) return;
    // The record beside it stays there.
    if (peek && !separate) nav.beside(peek, to);
    else nav.go(to, separate);
  }
  const open = peek && recordIn(peek);
  const toAll = record && (() => void nav.go(allOf(record.kind).page));
  const leave = record && (() => nav.leave(allOf(record.kind).page));
  useLeaveKey(peek || isAway ? undefined : leave);
  /** The record whose page or side view is in front, also beside the task that somebody is at. */
  function recordInFront() {
    const { walk } = tasks;
    const isWalking = place === "crm-tasks" && canEdit && walk?.records === records;
    const task = isWalking ? walk.ids[walk.at] : undefined;
    if (!open && task !== undefined) return besideOf(walk!, task);
    return open ?? record;
  }
  /** That one, or the one that the card or the line with the keyboard is about. */
  function inFront() {
    const there = recordInFront();
    if (there) return there;
    const { activeElement } = document;
    const card = activeElement?.closest('[id^="card-"]')?.id.slice("card-".length);
    if (card) return { kind: "deal", id: card };
    const line = activeElement?.closest<HTMLElement>("[data-task]")?.dataset["task"];
    return line === undefined ? undefined : (records.get(line) as TaskData | undefined)?.about?.[0];
  }
  /** Nothing new is about what is in the trash. */
  const isThere = (one: { id: string } | undefined) =>
    !!one && !records.get(one.id)?.trashed_at && !records.isMissing(one.id);
  function addTask() {
    if (toTaskLine()) return;
    const about = inFront();
    add?.(
      "task",
      about && isThere(about) ? { records: [{ kind: about.kind, id: about.id }] } : undefined,
    );
  }
  /** The record in front begins it itself, once it is read. */
  function addNote() {
    const there = recordInFront();
    const isReading = there && !records.get(there.id) && !records.isMissing(there.id);
    if (!isReading) add?.("note");
  }
  const isHere = !!add && !isAway;
  useKeys({ t: isHere ? addTask : undefined, c: isHere ? addNote : undefined }, !!peek);
  return (
    <>
      <div
        ref={page}
        tabIndex={-1}
        data-holds=""
        className="flex min-h-0 flex-1 flex-col outline-none"
      >
        {/* A record has a line of its own. */}
        {!record && <OwnRunLine show={showRun} />}
        {record ? (
          <RecordPage
            {...{ ...record, showRun }}
            part={partOfPage}
            setPart={setPartOfPage}
            under="page"
            isCovered={!!peek}
            leave={leave!}
            toAll={toAll!}
          />
        ) : listed ? (
          <>
            {tabsOf && (
              <ViewTabs
                views={tabsOf}
                chosen={view!}
                isBoard={(one) => !!(nav.tables[keyOf(listed, one)]?.board ?? tabsOf[one]!.isBoard)}
                open={showView}
              />
            )}
            {/* Each tab looks for something else. */}
            <Table
              key={`${tab} ${keyOf(listed, view)}`}
              kind={listed}
              {...{ view, nav, views, trash, showView }}
            />
          </>
        ) : place === "crm-tasks" ? (
          <TasksPage
            key={tab}
            isBeside={!!peek}
            showRun={showRun}
            toAll={(kind) => void nav.go(allOf(kind).page)}
          />
        ) : pageOf(place) === "crm-notes" ? (
          Notes && (
            <Notes {...{ nav }} isBeside={!!peek} part={partOfPage} setPart={setPartOfPage} />
          )
        ) : (
          <ChangesPage key={place} id={changes} />
        )}
      </div>
      {headEnd &&
        record &&
        createPortal(
          <Stepper
            {...record}
            trail={trail("page", record.kind)}
            // The keys are for the record in front.
            isSilent={!!peek}
          />,
          headEnd,
        )}
      {side &&
        open &&
        createPortal(
          <Over
            {...{ nav, isAway, open }}
            isBack={!!way.kept.scenes[step]}
            under={() =>
              page.current?.querySelector<HTMLElement>(
                `[role=grid], [id="line-${open.id}"], [id="card-${open.id}"]`,
              ) ??
              lastLine(page.current) ??
              page.current
            }
          >
            <RecordPage
              {...{ ...open, showRun }}
              part={partOfPeek}
              setPart={setPartOfPeek}
              under="peek"
              isCovered={false}
              leave={() => nav.closePeek()}
              toAll={() => nav.closePeek()}
            />
          </Over>,
          side,
        )}
      <RunWindows
        shown={run}
        close={() => setRun(undefined)}
        finalFocus={() => {
          const from = opener.current;
          // The line can be gone together with what was undone or kept.
          return from instanceof HTMLElement && from.isConnected ? from : page.current;
        }}
      />
    </>
  );
}

/** Under what a device keeps how somebody arranged a table, and a tab what they look for in it. */
const keyOf = (kind: RecordKind, view: string | undefined) => (view ? `${kind}/${view}` : kind);
/** All records of a kind, as this person arranged them and with what this tab looks for. */
function Table({
  kind,
  view,
  nav,
  views,
  trash,
  showView,
}: Pick<Props, "nav" | "views" | "trash"> & {
  kind: RecordKind;
  view: string | undefined;
  showView: (view: string) => void;
}) {
  const key = keyOf(kind, view);
  const { active: tab, tables, arrange } = nav;
  const { peek } = nav.tab;
  const open = peek && recordIn(peek);
  return (
    <RecordsPage
      {...{ kind, view, trash, showView }}
      // What is folded on a board is folded in every view.
      layout={{ ...tables[key], turned: tables[kind]?.turned }}
      arrange={({ turned, ...change }) =>
        turned ? arrange(kind, { turned }) : arrange(key, change)
      }
      asked={useAsked(views, tab, key)}
      ask={(change) => views.ask(tab, key, change)}
      start={views.spot(tab, key)}
      leave={(spot) => views.leave(tab, key, spot)}
      opened={open?.kind === kind ? open.id : undefined}
      closePeek={peek && (() => nav.closePeek())}
    />
  );
}

/** The record that is open beside the page. */
function Over({
  nav,
  open: { kind, id },
  under,
  children,
  isAway,
  isBack,
}: {
  nav: Navigation;
  open: NonNullable<ReturnType<typeof recordIn>>;
  isAway: boolean;
  isBack: boolean;
  under: () => HTMLElement | null;
  children: ReactNode;
}) {
  const { records, open } = useSource();
  const trail = useCrm().trail("beside", kind);
  // A link can have the ID of another kind.
  const name = useOf(records, id, () =>
    records.isGone(kind, id) ? undefined : records.called(id),
  );
  const isTrashed = useOf(records, id, () => !!records.get(id)?.trashed_at);
  const close = useEffectEvent(() => nav.closePeek(true));
  useEffect(() => {
    if (isTrashed) close();
  }, [isTrashed]);
  return (
    <PeekFrame
      {...{ under }}
      label={name || recordKinds[kind].one}
      stepper={<Stepper {...{ kind, id, trail }} isInPeek />}
      away={isAway}
      width={nav.besideWidth}
      resize={nav.resizeBeside}
      isBack={isBack}
      close={() => nav.closePeek()}
      // The page goes on in the same list.
      open={() =>
        open(kind, id, {
          from: trail && { query: trail.query, fixed: trail.fixed, view: trail.view },
        })
      }
    >
      {children}
    </PeekFrame>
  );
}
