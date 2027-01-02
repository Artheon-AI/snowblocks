import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import { filterFor } from "@/features/records/table/filter";
import { Lines } from "@/features/records/table/lines";
import { RecordTable } from "@/features/records/table/record-table";
import { SearchField } from "@/features/records/table/search";
import { Ticked } from "@/features/records/table/ticked";
import { useTicks } from "@/features/records/table/ticks";
import { searched, useFinds } from "@/features/records/table/use-finds";
import { useRowsHeld } from "@/features/records/table/use-rows-held";
import type { Spot } from "@/features/records/way-back";
import { hasPage } from "@/lib/kinds";
import { cn } from "@/lib/utils";
import { filterOf } from "@/sync/records/act";
import type { At } from "@/sync/records/edits";
import { useNeeding } from "@/sync/records/use-records";
import { AddLine } from "./add-line";
import { recordKinds } from "./kinds";
import { Failed, Loading, Nothing, NotThere } from "./list-states";
import { NotSaved } from "./not-saved";
import { PageBars } from "./page-bars";
import { useOwnCells } from "./tasks/step-cell";
import { widthIn } from "./tables";
import { useIsEmpty, type Looking, type PageProps } from "./use-view";

/** The records of a page as a table, or on a phone as lines. */
export function TablePage({
  looking,
  start,
  leave,
  opened,
  closePeek,
  trash,
}: PageProps & { looking: Looking }) {
  const { records, canEdit, open } = useSource();
  const { kind, isNarrow, columns, sort, query, conditions, begins, addOne, addFilter } = looking;
  const { asked, ask, arrange, search, hides, isChanged, wantsSearch } = looking;
  const { many } = recordKinds[kind];
  const own = useOwnCells(kind);
  const rows = useRowsHeld(records, query);
  const { list, count, ids, failed, isReading, missing } = rows;
  const { finds, found } = useFinds(
    records,
    query,
    searched(records, kind, columns),
    isNarrow ? "" : search.trim(),
    start?.found?.search === search ? start.found : undefined,
  );
  // Without rows nothing can be ticked either, and what was ticked waits for them.
  const isLate = isReading || looking.isTyping || !!missing;
  const ticks = useTicks(
    records,
    { ids, count, isReading: isLate },
    JSON.stringify([conditions, hides && asked.search]),
    start?.ticked,
  );
  /** The cell of the table that shows this one, such as that of all addresses for the second. */
  const columnFor = (at: At) => {
    if (columns.some(({ name }) => name === at.column)) return at.column;
    const { of, through } = records.columnOnce(at)!;
    const shows = columns.find(({ name }) => {
      const other = records.column({ ...at, column: name })!;
      return other.of === of && !!other.through === !!through;
    });
    return (of && shows?.name) || at.column;
  };
  const [goal, goTo] = useState<At>();
  const table = useRef<HTMLDivElement>(null);
  const toTable = () =>
    table.current?.querySelector<HTMLElement>('[role="grid"]')?.focus({ preventScroll: true });
  // Also those of the other kind, which somebody opened over this table.
  const needing = useNeeding(records);
  const shared = {
    ...{ kind, many, query, rows, columns, own, sort, start },
    leave: (spot: Spot) => leave({ ...spot, ...(ticks.ids.size && { ticked: [...ticks.ids] }) }),
  };
  /** For the line under the last row, which adds one more. */
  const line = canEdit && recordKinds[kind].line ? { kind, start: begins } : undefined;
  // Rows that stand still while others fit by now are not what the list would give.
  const filter = rows.canUpdate ? undefined : filterOf(query);
  const remove = (some: string[]) => {
    const isAll = ticks.isAll && some.length === ticks.ids.size;
    records.deleteAll(
      some.map((id) => ({ kind, id })),
      many.toLowerCase(),
      { filter: isAll ? filter : undefined },
    );
    ticks.clear();
    toTable();
  };
  const isEmpty = useIsEmpty(looking, count);
  if (isEmpty && !needing.length && !asked.search) return <Nothing {...{ kind }} add={addOne} />;
  return (
    <div ref={table} className="@container/page relative flex min-h-0 min-w-0 flex-1 flex-col">
      <PageBars
        {...{ looking, trash }}
        show={(isBoard) => {
          shared.leave({});
          arrange({ board: isBoard });
        }}
        update={
          rows.canUpdate
            ? () => {
                // The button goes away, and the keyboard goes on in the table. What they typed is
                // saved by that.
                toTable();
                void rows.update().then(() => ticks.keep(list.get()));
              }
            : undefined
        }
      >
        <SearchField
          label={`Search ${many.toLowerCase()}`}
          text={asked.search}
          search={(text) => ask({ search: text })}
          only={asked.only}
          setOnly={isNarrow ? undefined : (next) => ask({ only: next })}
          finds={finds}
          close={() => {
            ask({ search: "", only: false });
            toTable();
          }}
          toTable={toTable}
          opened={wantsSearch}
        />
      </PageBars>
      <NotSaved
        needing={needing}
        openerOf={(at) => {
          // On a phone, and in the other table, a cell is changed at its record. That has no line for the main
          // one of several, and there is none for a record that was erased.
          const is = records.column(at);
          // Nowhere is a place for a field that somebody deleted, so it is said right here.
          if (!is) return undefined;
          const isThere = is.main !== at.column && !records.isMissing(at.id);
          const { kind: its, id } = at;
          if (isNarrow || its !== kind)
            return isThere && hasPage(its) ? () => open(its, id) : undefined;
          const column = columnFor(at);
          if (ids.includes(at.id) && columns.some(({ name }) => name === column))
            return () => goTo({ ...at, column });
          return undefined;
        }}
      />
      {missing ? (
        <NotThere {...{ missing }} />
      ) : count === undefined ? (
        failed ? (
          <Failed many={many} retry={list.retry} />
        ) : (
          <Loading many={many} />
        )
      ) : !count && !isEmpty ? (
        <div
          role="status"
          className={cn(
            "flex flex-1 flex-col items-center justify-center gap-(--space-3) p-6 text-center",
            isReading && "opacity-50 transition-opacity delay-150",
          )}
        >
          <p className="text-pretty wrap-anywhere text-text-2">
            {hides && search
              ? `Nothing matches “${search}”.`
              : `No ${many.toLowerCase()} fit this view.`}
          </p>
          {((hides && search) || isChanged) && (
            <Button
              variant="outline"
              size="sm"
              className="max-sm:h-11"
              onClick={hides && search ? looking.clearSearch : looking.removeFilters}
            >
              {hides && search ? "Clear the search" : "Remove the filters"}
            </Button>
          )}
        </div>
      ) : isNarrow ? (
        <Lines
          {...shared}
          ticks={canEdit ? ticks : undefined}
          after={line && <AddLine {...line} end={() => {}} />}
        />
      ) : (
        <RecordTable
          {...{ ...shared, arrange, found, opened, closePeek, remove }}
          widthOf={(name) => widthIn(records, kind, name)}
          look={search}
          asked={goal}
          ticks={canEdit ? ticks : undefined}
          filter={(name) => {
            const filter = filterFor(records, kind, name);
            if (filter) addFilter(filter);
          }}
          after={line && <AddLine {...line} end={toTable} />}
        />
      )}
      {!!count && (
        <Ticked
          {...{ kind, ticks, count, filter, remove }}
          clear={() => {
            ticks.clear();
            toTable();
          }}
        />
      )}
    </div>
  );
}
