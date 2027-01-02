import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import { SearchField } from "@/features/records/table/search";
import { SortedBy } from "@/features/records/table/sort";
import { Ticked } from "@/features/records/table/ticked";
import { useTicks } from "@/features/records/table/ticks";
import type { Spot } from "@/features/records/way-back";
import { goOnHere } from "@/lib/focus";
import { monthName } from "@/lib/days";
import { hasPage } from "@/lib/kinds";
import { useToday } from "@/lib/today";
import { useBoard } from "@/sync/records/use-board";
import { useFields, useNeeding } from "@/sync/records/use-records";
import { useCrm } from "@/features/native-blocks/crm/around";
import { recordKinds } from "@/features/native-blocks/crm/kinds";
import { QuickDeal } from "@/features/native-blocks/crm/deals/quick-deal";
import { Failed, Loading, Nothing, NotThere } from "@/features/native-blocks/crm/list-states";
import { NotSaved } from "@/features/native-blocks/crm/not-saved";
import { PageBars } from "@/features/native-blocks/crm/page-bars";
import { useKeys } from "@/features/records/use-keys";
import { useIsEmpty, type Looking, type PageProps } from "@/features/native-blocks/crm/use-view";
import { usual } from "./card-shows";
import { useInSight } from "./in-sight";
import { Board, type Hands, type Shown } from "./board";

/** The records of a page as a board by their stage. */
export function BoardPage({
  looking,
  start,
  leave,
  opened,
  closePeek,
  trash,
  showView,
}: PageProps & { looking: Looking }) {
  const { records, canEdit, zone, open: openPage, beside } = useSource();
  const { kind, view, query, sort, isNarrow, asked, ask, arrange, turned, card, search } = looking;
  const { many, board: by } = recordKinds[kind];
  const { fields } = useFields(records, kind);
  const now = useBoard(records, query);
  const { board, stages, day, failed: hasFailed, isReading, missing: notThere } = now;
  const nowLanes = useMemo(() => {
    const field = fields?.find((one) => one.field === by);
    const options = field?.type === "choice" ? field.options : [];
    return stages?.flatMap((stage): Shown[] => {
      // One that somebody added just now has a name as soon as the fields are read again.
      const option = options.find(({ id }) => id === stage.stage);
      // What ended starts folded.
      return option
        ? [{ ...stage, option, isOpen: turned.includes(stage.stage) === !!stage.ended }]
        : [];
    });
  }, [stages, fields, by, turned]);
  // Whatever others do meanwhile, nothing moves under a card that somebody drags.
  const [isHeld, setHeld] = useState(false);
  const { typed, keepTyped, steps } = useCrm();
  /** Somebody says a next step on a card, which stays where it is until they are done. */
  const isSaying = useSyncExternalStore(steps.watch, () => !!steps.line());
  const lanes = useStill(nowLanes, isHeld || isSaying);
  const failed = useStill(hasFailed, isHeld);
  const missing = useStill(notThere, isHeld || isSaying);
  const release = useRef<() => void>(undefined);
  const holds = (isHeld: boolean) => {
    release.current?.();
    release.current = isHeld ? records.hush() : undefined;
    setHeld(isHeld);
  };
  // Whoever leaves the page in the middle of a drag lets go too.
  useEffect(() => () => release.current?.(), []);
  const ids = useMemo(() => stages?.flatMap((stage) => stage.ids) ?? [], [stages]);
  const all = stages?.reduce((sum, { count }) => sum + count, 0);
  const going = stages?.reduce((sum, { count, ended }) => (ended ? sum : sum + count), 0);
  const ever = stages?.reduce((sum, { count, ended }) => sum + (ended?.all ?? count), 0);
  const ticks = useTicks(
    records,
    { ids, count: all, isReading: isReading || looking.isTyping || !!notThere },
    // A filter or a search only hides what is ticked.
    "",
    start?.ticked,
  );
  const ticked = useInSight(records, ticks.ids, nowLanes);
  const open = stages?.filter(({ ended }) => !ended) ?? [];
  const isAll = open.every((one) => one.isWhole && one.ids.every((id) => ticked.has(id)));
  const needing = useNeeding(records);
  const isEmpty = useIsEmpty(looking, ever);
  /** The column in which they add one, and the one that they added last. */
  const [adding, setAdding] = useState<string>();
  const [added, setAdded] = useState<string>();
  const addsIn = canEdit ? lanes?.find((lane) => lane.stage === adding && lane.isOpen) : undefined;
  // What was won is counted for a day, and a month can be over before there is a newer number.
  const today = useToday(zone);
  const hands = useRef<Hands>(null);
  const toBoard = () => hands.current?.toFirst();
  // The keys of the side view are for the record in it.
  const first = closePeek ? undefined : toBoard;
  useKeys({ j: first, k: first, arrowdown: first, arrowup: first, arrowright: first });
  // Also while nothing has the keyboard.
  useKeys({ escape: !closePeek && ticked.size ? ticks.clear : undefined });
  const reach = useCallback((stage: string, at: number) => void board.reach(stage, at), [board]);
  const leaveIt = (spot: Spot) =>
    leave({ ...spot, ...(ticks.ids.size && { ticked: [...ticks.ids] }) });
  /** The columns of which not every card could be read, so that none is ticked. */
  const [missed, setMissed] = useState<string[]>();
  async function selectAll(of: string[]) {
    setMissed(undefined);
    // One after another, because a board asks for one thing at a time.
    for (const stage of of) if (!(await board.readAll(stage))) return setMissed(of);
    ticks.add(board.get().stages?.flatMap((one) => (of.includes(one.stage) ? one.ids : [])) ?? []);
  }
  if (isEmpty && !needing.length && !asked.search)
    return <Nothing {...{ kind }} add={looking.addOne} />;
  const isNothing = going === 0 && (!!search || looking.chips.length > 0);
  return (
    <div
      className="@container/page relative flex min-h-0 min-w-0 flex-1 flex-col"
      onKeyDown={(event) => {
        // First it closes the side view.
        if (event.key !== "Escape" || event.defaultPrevented || closePeek || !ticked.size) return;
        event.preventDefault();
        ticks.clear();
      }}
    >
      <PageBars
        {...{ looking, trash }}
        show={(isBoard) => {
          leaveIt({});
          arrange({ board: isBoard });
        }}
      >
        <SearchField
          label={`Search ${many.toLowerCase()}`}
          text={asked.search}
          search={(text) => ask({ search: text })}
          only
          setOnly={undefined}
          finds={undefined}
          close={() => {
            ask({ search: "", only: false });
            toBoard();
          }}
          toTable={toBoard}
          opened={looking.wantsSearch}
        />
      </PageBars>
      <NotSaved
        needing={needing}
        openerOf={(at) => {
          const { kind, id, column } = at;
          const isThere = records.column(at)!.main !== column && !records.isMissing(id);
          return isThere && hasPage(kind) ? () => openPage(kind, id) : undefined;
        }}
      />
      {missing ? (
        <NotThere {...{ missing }} />
      ) : !lanes ? (
        failed ? (
          <Failed many={many} retry={board.retry} />
        ) : (
          <Loading many={many} isBoard />
        )
      ) : (
        <>
          {failed && (
            <Line role="alert" says="Could not update this board" act="Retry" press={board.retry} />
          )}
          {missed && (
            <Line
              role="alert"
              says="Could not select all cards"
              act="Try again"
              press={() => void selectAll(missed)}
            />
          )}
          {isNothing && (
            <Line
              says={search ? `No open deal matches “${search}”.` : "No open deals fit this view."}
              {...(search
                ? { act: "Clear the search", press: looking.clearSearch }
                : looking.isChanged && {
                    act: "Remove the filters",
                    press: looking.removeFilters,
                  })}
            />
          )}
          {sort.length > 0 && <SortedBy {...{ kind, sort }} />}
          <Board
            ref={hands}
            {...{ kind, lanes, start, reach, opened, query }}
            add={canEdit ? setAdding : undefined}
            added={added}
            form={
              addsIn && {
                stage: addsIn.stage,
                is: (
                  <QuickDeal
                    key={addsIn.stage}
                    stage={addsIn.option}
                    start={looking.begins}
                    added={setAdded}
                    typed={() => typed.current}
                    keep={keepTyped}
                    close={() => {
                      keepTyped(undefined);
                      setAdding(undefined);
                      toAdd(addsIn.stage);
                    }}
                  />
                ),
              }
            }
            shows={card ?? usual}
            label={view?.name ?? many}
            month={monthName(day ?? today).split(" ")[0]!}
            leave={leaveIt}
            hasSide={!isNarrow}
            ticked={ticked}
            holds={holds}
            untick={ticks.clear}
            toggle={canEdit ? (id) => ticks.toggle(id) : undefined}
            open={(id, separate) => openPage(kind, id, { from: query, separate })}
            beside={(id) => beside(kind, id, { from: query, isToggle: true })}
            follow={closePeek && ((id) => beside(kind, id, { from: query }))}
            turn={(stage) =>
              arrange({
                turned: turned.includes(stage)
                  ? turned.filter((one) => one !== stage)
                  : [...turned, stage],
              })
            }
            selectAll={canEdit ? (stage) => void selectAll([stage]) : undefined}
            asTable={(lane) => showView(lane.option.means!)}
          />
          {canEdit && (
            <Ticked
              {...{ kind }}
              isOver={false}
              label="Selected cards"
              ticks={{
                ...{ ids: ticked, isAll, isWaiting: false },
                all: () => void selectAll(open.map(({ stage }) => stage)),
              }}
              count={going ?? 0}
              remove={(some) => {
                records.deleteAll(
                  some.map((id) => ({ kind, id })),
                  many.toLowerCase(),
                );
                ticks.clear();
                toBoard();
              }}
              clear={() => {
                ticks.clear();
                toBoard();
              }}
            />
          )}
        </>
      )}
    </div>
  );
}

/** The keyboard goes on at the button that opened the form of this column. */
const toAdd = (stage: string) =>
  setTimeout(() =>
    goOnHere(document.querySelector(`[data-stage="${CSS.escape(stage)}"] header button[data-add]`)),
  );

/** The same as before for as long as it has to hold still. */
function useStill<T>(value: T, isStill: boolean) {
  const [kept, keep] = useState(value);
  if (!isStill && kept !== value) keep(value);
  return isStill ? kept : value;
}

/** Says something over the columns, and what to do about it. */
function Line({
  role = "status",
  says,
  act,
  press,
}: {
  role?: "status" | "alert";
  says: string;
  act?: string;
  press?: () => void;
}) {
  return (
    <p
      {...{ role }}
      className="flex shrink-0 items-center gap-2 border-b border-hair px-(--space-4) py-(--space-1-5) text-text-2"
    >
      <span className="min-w-0 wrap-anywhere">{says}</span>
      {act && (
        <Button variant="ghost" size="xs" onClick={press}>
          {act}
        </Button>
      )}
    </p>
  );
}
