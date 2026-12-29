import { useCallback, useEffect, useEffectEvent, useMemo, useRef } from "react";

import { Button } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import { SearchField } from "@/features/records/table/search";
import { SortedBy } from "@/features/records/table/sort";
import { useTicks } from "@/features/records/table/ticks";
import type { Spot } from "@/features/records/way-back";
import { monthName, todayIn } from "@/lib/days";
import type { RecordKind } from "@/lib/place";
import { useBoard } from "@/sync/records/use-board";
import { useFields, useNeeding } from "@/sync/records/use-records";
import { recordKinds } from "@/features/native-blocks/crm/kinds";
import { Failed, Loading, Nothing } from "@/features/native-blocks/crm/list-states";
import { NotSaved } from "@/features/native-blocks/crm/not-saved";
import { PageBars } from "@/features/native-blocks/crm/page-bars";
import { useKeys } from "@/features/native-blocks/crm/use-keys";
import { useIsEmpty, type Looking, type PageProps } from "@/features/native-blocks/crm/use-view";
import { usual } from "./card-shows";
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
  const { records, canEdit, zone, open, beside } = useSource();
  const { kind, view, query, sort, isNarrow, asked, ask, arrange, turned, card, search } = looking;
  const { many, board: by } = recordKinds[kind];
  const { fields } = useFields(records, kind);
  const { board, stages, failed, isReading } = useBoard(records, query);
  const lanes = useMemo(() => {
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
  const ids = useMemo(() => stages?.flatMap((stage) => stage.ids) ?? [], [stages]);
  const all = stages?.reduce((sum, { count }) => sum + count, 0);
  const going = stages?.reduce((sum, { count, ended }) => (ended ? sum : sum + count), 0);
  const ever = stages?.reduce((sum, { count, ended }) => sum + (ended?.all ?? count), 0);
  const ticks = useTicks(
    records,
    { ids, count: all, isReading: isReading || looking.isTyping },
    JSON.stringify([looking.conditions, asked.search]),
    start?.ticked,
  );
  // One that somebody else took off the board is not ticked any more.
  const onCards = useEffectEvent(
    () => ticks.ids.size && all !== undefined && ticks.keep({ ids, count: all }),
  );
  useEffect(() => void onCards(), [ids]);
  const needing = useNeeding(records);
  const isEmpty = useIsEmpty(looking, ever);
  const hands = useRef<Hands>(null);
  const toBoard = () => hands.current?.toFirst();
  // The keys of the side view are for the record in it.
  const first = closePeek ? undefined : toBoard;
  useKeys({ j: first, k: first, arrowdown: first, arrowup: first, arrowright: first });
  const reach = useCallback((stage: string, at: number) => void board.reach(stage, at), [board]);
  const leaveIt = (spot: Spot) =>
    leave({ ...spot, ...(ticks.ids.size && { ticked: [...ticks.ids] }) });
  async function selectAll(stage: string) {
    await board.readAll(stage);
    ticks.add(board.get().stages?.find((one) => one.stage === stage)?.ids ?? []);
  }
  if (isEmpty && !needing.length && !asked.search)
    return <Nothing {...{ kind }} add={looking.addOne} />;
  const isNothing = going === 0 && (!!search || looking.chips.length > 0);
  return (
    <div
      className="@container/page relative flex min-h-0 min-w-0 flex-1 flex-col"
      onKeyDown={(event) => {
        // First it closes the side view.
        if (event.key !== "Escape" || event.defaultPrevented || closePeek || !ticks.ids.size)
          return;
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
        openerOf={(at) =>
          records.column(at)!.main !== at.column && !records.isMissing(at.id)
            ? () => open(at.kind as RecordKind, at.id)
            : undefined
        }
      />
      {!lanes ? (
        failed ? (
          <Failed many={many} retry={board.retry} />
        ) : (
          <Loading many={many} />
        )
      ) : (
        <>
          {failed && (
            <Line role="alert" says="Could not update this board" act="Retry" press={board.retry} />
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
            shows={card ?? usual}
            label={view?.name ?? many}
            month={monthName(todayIn(zone)).split(" ")[0]!}
            leave={leaveIt}
            hasSide={!isNarrow}
            ticked={ticks.ids}
            toggle={canEdit ? (id) => ticks.toggle(id) : undefined}
            open={(id, separate) => open(kind, id, { from: query, separate })}
            beside={(id) => beside(kind, id, { from: query, isToggle: true })}
            follow={closePeek && ((id) => beside(kind, id, { from: query }))}
            turn={(stage) =>
              arrange({
                turned: turned.includes(stage)
                  ? turned.filter((one) => one !== stage)
                  : [...turned, stage],
              })
            }
            selectAll={canEdit ? (stage) => void selectAll(stage) : undefined}
            asTable={(lane) => showView(lane.option.means!)}
          />
        </>
      )}
    </div>
  );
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
