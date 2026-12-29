import { Plus, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { useSay } from "@/features/records/messages";
import { useSource } from "@/features/records/source";
import { ColumnsButton } from "@/features/records/table/columns";
import {
  conditionsOf,
  isBlank,
  MOST,
  valuesOf,
  type Condition,
  type Filter,
} from "@/features/records/table/condition";
import { askedOf } from "@/features/records/table/chip";
import {
  FilterButton,
  filterFor,
  Filters,
  tooMany,
  type Unfinished,
} from "@/features/records/table/filter";
import type { Shown, TableLayout } from "@/features/records/table/layout";
import { Lines } from "@/features/records/table/lines";
import { RecordTable } from "@/features/records/table/record-table";
import { SearchField, usePaused } from "@/features/records/table/search";
import { SortButton } from "@/features/records/table/sort";
import { Ticked } from "@/features/records/table/ticked";
import { useTicks } from "@/features/records/table/ticks";
import { useFinds } from "@/features/records/table/use-finds";
import { useRowsHeld } from "@/features/records/table/use-rows-held";
import type { Asked } from "@/features/records/table/views";
import type { Spot } from "@/features/records/way-back";
import { useNarrow } from "@/lib/narrow";
import type { ListedKind, RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { At } from "@/sync/records/edits";
import type { Query } from "@/sync/records/types";
import { useNeeding } from "@/sync/records/use-records";
import { AddLine } from "./add-line";
import { useCrm } from "./around";
import { draftFor } from "./draft";
import { kinds, recordKinds } from "./kinds";
import { Failed, Loading, Nothing } from "./list-states";
import { NotSaved } from "./not-saved";
import { More } from "./page-menus";
import { byName, nameNow, startColumns, widthOf } from "./tables";
import { useAllFields } from "./use-all-fields";
import { useFind, useKeys } from "./use-keys";

/** The kinds whose fields the table of a kind needs. */
const needs = (kind: ListedKind) => [
  kind,
  ...Object.values(kinds.find(({ name }) => name === kind)?.borrows ?? {}).map((one) => one.kind),
];
const noConditions: Condition[] = [];

type Props = {
  kind: ListedKind;
  /** What this person made of the table. */
  layout: TableLayout | undefined;
  arrange: (change: TableLayout) => void;
  /** What this tab looks for in it. */
  asked: Asked;
  ask: (change: Partial<Asked>) => void;
  /** Where they were in it when they left it. */
  start: Spot | undefined;
  leave: (spot: Spot) => void;
  /** The record of this kind that is open over it. */
  opened: string | undefined;
  /** Missing while nothing is open over it. */
  closePeek: (() => void) | undefined;
  /** Opens the window with what was deleted. */
  trash: () => void;
};

/** The table of all records of a kind. */
export function RecordsPage(props: Props) {
  const { records } = useSource();
  const { isKnown, hasFailed, learn } = useAllFields(records, needs(props.kind));
  const { many } = recordKinds[props.kind];
  // Nobody can say what stands in a column before its field is known.
  if (isKnown) return <Known {...props} />;
  return hasFailed ? <Failed {...{ many }} retry={learn} /> : <Loading {...{ many }} />;
}

function Known({
  kind,
  layout = {},
  arrange,
  asked,
  ask,
  start,
  leave,
  opened,
  closePeek,
  trash,
}: Props) {
  const { records, canEdit, open } = useSource();
  const { add, follow } = useCrm();
  const say = useSay();
  const isNarrow = useNarrow();
  const { one, many } = recordKinds[kind];
  const columnOf = (column: string) => records.column({ kind, column });
  // A field can be gone since, and the name always leads.
  const known = (all: Shown[] = []) =>
    all.map((one) => ({ ...one, name: nameNow(one.name) })).filter(({ name }) => columnOf(name));
  const kept = known(layout.columns);
  const columns = kept[0]?.name === "name" ? kept : known(startColumns(kind));
  const fieldsOf = records.cellsOf(kind).map((name) => columnOf(name)!.by);
  const sort = (layout.sort ?? [byName]).filter(({ field }) => fieldsOf.includes(field));
  const { filters, only } = asked;
  const search = usePaused(asked.search);
  /** On a phone nobody goes from cell to cell, so the search always leaves out the rest. */
  const hides = isNarrow || only;
  const where = usePaused(useConditions(filters, (field) => askedOf(records, kind, field)));
  const [first, ...others] = sort;
  // The instance does this by itself, and everyone who opens the table shares that answer.
  const isUsual = !first || (first.field === "name" && !first.descending && !others.length);
  const wanted = JSON.stringify({
    ...{ kind, where },
    ...(!isUsual && { sort }),
    ...(hides && search && { search, shown: columns.map(({ name }) => columnOf(name)!.by) }),
  });
  const query = useMemo(() => JSON.parse(wanted) as Query, [wanted]);
  useEffect(() => follow(kind, query), [follow, kind, query]);
  const rows = useRowsHeld(records, query);
  const { list, count, ids, failed, isReading } = rows;
  const { finds, found } = useFinds(
    records,
    query,
    columns.map(({ name }) => name),
    isNarrow ? "" : search.trim(),
    start?.found?.search === search ? start.found : undefined,
  );
  // From the first letter of another search on, the rows are those of the last one.
  const isLate = isReading || (hides && search !== asked.search);
  const ticks = useTicks(
    records,
    { ids, count, isReading: isLate },
    JSON.stringify([where, hides && asked.search]),
    start?.ticked,
  );
  /** The cell of the table that shows this one, such as that of all addresses for the second. */
  const columnFor = (at: At) => {
    if (columns.some(({ name }) => name === at.column)) return at.column;
    const { of, through } = records.column(at)!;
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
  const fields = records.fields(kind) ?? [];
  const begins = draftFor(
    kind,
    Object.fromEntries(
      Object.entries(valuesOf(filters)).filter(
        ([field]) => !fields.find((is) => is.field === field)?.made,
      ),
    ),
  );
  const addOne = add && (() => add(kind, begins));
  const [wantsSearch, openSearch] = useState<object>();
  const [isChoosing, choose] = useState(false);
  /** A condition without a value. It is gone once somebody leaves it, or the page. */
  const [unfinished, setUnfinished] = useState<Unfinished & { kind: string }>();
  const filterButton = useRef<HTMLButtonElement>(null);
  const toFilter = () => setTimeout(() => filterButton.current?.focus());
  function addFilter(filter: Filter) {
    if (filters.length >= MOST) return say(tooMany);
    if (isBlank(filter)) setUnfinished({ kind, filter, at: filters.length, isNew: true });
    else ask({ filters: [...filters, filter] });
  }
  useKeys({ n: addOne, "/": () => choose(true) });
  useFind(() => openSearch({}));
  // Also those of the other kind, which somebody opened over this table.
  const needing = useNeeding(records);
  const shared = {
    ...{ kind, many, query, rows, columns, sort, start },
    leave: (spot: Spot) => leave({ ...spot, ...(ticks.ids.size && { ticked: [...ticks.ids] }) }),
  };
  const remove = (some: string[]) => {
    records.deleteAll(
      some.map((id) => ({ kind, id })),
      many.toLowerCase(),
    );
    ticks.clear();
    toTable();
  };
  const isEmpty = count === 0 && !where.length && !(hides && search);
  if (isEmpty && !needing.length && !filters.length && !asked.search)
    return <Nothing {...{ kind }} add={addOne} />;
  return (
    <div ref={table} className="@container/page relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-h-[calc(var(--line-h)+4px)] shrink-0 flex-wrap items-center justify-end gap-1 border-b border-hair py-(--space-1-5) pr-3 pl-(--space-2)">
        <div className="mr-auto flex min-w-0 flex-1 items-center gap-1">
          <FilterButton
            {...{ kind }}
            count={filters.length}
            isOpen={isChoosing}
            setOpen={choose}
            add={addFilter}
            buttonRef={filterButton}
          />
          <SortButton {...{ kind, sort, arrange }} />
        </div>
        {rows.canUpdate && (
          <Button
            variant="tool"
            size="sm"
            className="px-2 max-sm:h-11"
            title="Something changed since the rows were put in order"
            // The cell in which they work stays selected.
            data-no-focus
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              // The button goes away, and the keyboard goes on in the table. What they typed is
              // saved by that.
              toTable();
              void rows.update().then(() => ticks.keep(list.get()));
            }}
          >
            <RefreshCw aria-hidden /> <span className="@max-3xl/page:sr-only">Update rows</span>
          </Button>
        )}
        <SearchField
          label={`Search ${many.toLowerCase()}`}
          text={asked.search}
          search={(text) => ask({ search: text })}
          only={only}
          setOnly={isNarrow ? undefined : (next) => ask({ only: next })}
          finds={finds}
          close={() => {
            ask({ search: "", only: false });
            toTable();
          }}
          toTable={toTable}
          opened={wantsSearch}
        />
        {!isNarrow && (
          <ColumnsButton {...{ kind, columns, arrange }} widthOf={(name) => widthOf(kind, name)} />
        )}
        {canEdit && <More {...{ trash }} label={`More for ${many.toLowerCase()}`} />}
        {addOne && (
          <Button
            size="sm"
            className="ml-1 @max-lg/page:w-(--ctl-sm) @max-lg/page:px-0! max-sm:size-11!"
            aria-keyshortcuts="N"
            aria-label={`New ${one.toLowerCase()}`}
            title={`New ${one.toLowerCase()}  N`}
            onClick={addOne}
          >
            <Plus aria-hidden />{" "}
            <span className="@max-lg/page:hidden">New {one.toLowerCase()}</span>
          </Button>
        )}
      </div>
      <Filters
        {...{ kind, filters }}
        change={(next) => ask({ filters: next })}
        unfinished={unfinished?.kind === kind ? unfinished : undefined}
        setUnfinished={(next) => setUnfinished(next && { kind, ...next })}
        toButton={() => filterButton.current?.focus()}
      />
      <NotSaved
        needing={needing}
        openerOf={(at) => {
          // On a phone, and in the other table, a cell is changed at its record. That has no line for the main
          // one of several, and there is none for a record that was erased.
          const isThere = records.column(at)!.main !== at.column && !records.isMissing(at.id);
          if (isNarrow || at.kind !== kind)
            return isThere ? () => open(at.kind as RecordKind, at.id) : undefined;
          const column = columnFor(at);
          if (ids.includes(at.id) && columns.some(({ name }) => name === column))
            return () => goTo({ ...at, column });
          return undefined;
        }}
      />
      {count === undefined ? (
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
          <Button
            variant="outline"
            size="sm"
            className="max-sm:h-11"
            onClick={() => {
              if (hides && search) {
                ask({ search: "", only: false });
                openSearch({});
              } else {
                ask({ filters: [] });
                toFilter();
              }
            }}
          >
            {hides && search ? "Clear the search" : "Remove the filters"}
          </Button>
        </div>
      ) : isNarrow ? (
        <Lines
          {...shared}
          ticks={canEdit ? ticks : undefined}
          after={canEdit && <AddLine {...{ kind }} start={begins} end={() => {}} />}
        />
      ) : (
        <RecordTable
          {...{ ...shared, arrange, found, opened, closePeek, remove }}
          widthOf={(name) => widthOf(kind, name)}
          look={search}
          asked={goal}
          ticks={canEdit ? ticks : undefined}
          filter={(name) => {
            const filter = filterFor(records, kind, name);
            if (filter) addFilter(filter);
          }}
          after={canEdit && <AddLine {...{ kind }} start={begins} end={toTable} />}
        />
      )}
      {canEdit && !!count && (
        <Ticked
          {...{ ticks, count, remove }}
          clear={() => {
            ticks.clear();
            toTable();
          }}
        />
      )}
    </div>
  );
}

/** What the filters ask for. The same object while that is the same. */
function useConditions(
  filters: Filter[],
  columnOf: Parameters<typeof conditionsOf>[1],
): Condition[] {
  const said = JSON.stringify(conditionsOf(filters, columnOf));
  return useMemo(() => {
    const all = JSON.parse(said) as Condition[];
    return all.length ? all : noConditions;
  }, [said]);
}
