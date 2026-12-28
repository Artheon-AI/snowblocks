import { Menu } from "@base-ui/react/menu";
import { Building2, MoreHorizontal, Plus, RefreshCw, Trash2, Users } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { Centred } from "@/components/centred";
import { MenuItem, menuSurface } from "@/components/menu";
import { Button, buttonVariants } from "@/components/ui/button";
import { useSay } from "@/features/records/messages";
import { useSource } from "@/features/records/source";
import { ColumnsButton } from "@/features/records/table/columns";
import {
  conditionsOf,
  MOST,
  valuesOf,
  type Condition,
  type Filter,
} from "@/features/records/table/condition";
import {
  askedOf,
  FilterButton,
  filterFor,
  Filters,
  tooMany,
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
import type { Asked, Spot } from "@/features/records/table/views";
import { useNarrow } from "@/lib/narrow";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { At } from "@/sync/records/edits";
import type { Query } from "@/sync/records/types";
import { useNeeding } from "@/sync/records/use-records";
import { AddLine } from "./add-line";
import { useCrm } from "./around";
import { draftFor } from "./draft";
import { kinds, recordKinds } from "./kinds";
import { NotSaved } from "./not-saved";
import { byName, startColumns, widthOf } from "./tables";
import { useTrashCount } from "./trash-window";
import { useAllFields } from "./use-all-fields";
import { useFind, useKeys } from "./use-keys";

/** What stands there while there are none. */
const nothing: Record<RecordKind, { icon: ReactNode; text: string }> = {
  contact: {
    icon: <Users aria-hidden />,
    text: "Contacts are the people you talk to, with or without a company.",
  },
  company: { icon: <Building2 aria-hidden />, text: "Add one by its name or its website." },
};
/** The kinds whose fields the table of a kind needs. */
const needs = (kind: RecordKind) => [
  kind,
  ...Object.values(kinds.find(({ name }) => name === kind)?.borrows ?? {}).map((one) => one.kind),
];
const noConditions: Condition[] = [];

type Props = {
  kind: RecordKind;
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

/** The table of all contacts, or of all companies. */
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
  const known = (all: Shown[] = []) => all.filter(({ name }) => columnOf(name));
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
  const listed = useRef(query);
  useEffect(() => {
    if (listed.current !== query) follow(kind, listed.current, query);
    listed.current = query;
  }, [follow, kind, query]);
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
  /** The condition that was just added, and asks for its value. */
  const [fresh, setFresh] = useState<string>();
  const filterButton = useRef<HTMLButtonElement>(null);
  const toFilter = () => setTimeout(() => filterButton.current?.focus());
  function addFilter(filter: Filter, isFinished: boolean) {
    if (filters.length >= MOST) return say(tooMany);
    setFresh(isFinished ? undefined : filter.id);
    ask({ filters: [...filters, filter] });
  }
  useKeys({ n: addOne, "/": () => choose(true) });
  useFind(() => openSearch({}));
  // Also those of the other kind, which somebody opened over this table.
  const needing = useNeeding(records);
  const shared = { ...{ kind, many, query, rows, columns, sort, start, leave } };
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
        {...{ kind, filters, fresh }}
        change={(next) => ask({ filters: next })}
        leave={toFilter}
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
            if (filter) addFilter(filter, false);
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

/** What can be done with the page itself. */
function More({ trash, label }: { trash: () => void; label: string }) {
  const count = useTrashCount();
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={label}
        title={label}
        className={cn(buttonVariants({ variant: "tool", size: "icon-sm" }), "max-sm:size-11!")}
      >
        <MoreHorizontal aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="z-50">
          <Menu.Popup className={cn(menuSurface, "w-52 outline-none")}>
            <MenuItem onClick={trash}>
              <Trash2 aria-hidden /> Trash
              {!!count && (
                <span className="ml-auto text-xs text-text-3 tabular-nums">
                  {count.toLocaleString("en")}
                </span>
              )}
            </MenuItem>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** A page with nothing on it yet: what belongs here, and the way to start. */
function Nothing({ kind, add }: { kind: RecordKind; add: (() => void) | undefined }) {
  const { one, many } = recordKinds[kind];
  const { icon, text } = nothing[kind];
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center text-balance">
      <div className="flex max-w-sm flex-col items-center gap-2">
        <span className="mb-2 grid size-8 place-items-center rounded-lg border border-hair-2 text-foreground [&_svg]:size-4">
          {icon}
        </span>
        <h2 className="text-sm font-semibold">
          {add ? `No ${many.toLowerCase()} yet` : "Nobody here yet"}
        </h2>
        <p className="text-sm/relaxed text-text-2">
          {add ? text : "Companies and contacts appear here once your team adds them."}
        </p>
      </div>
      {add && (
        <Button className="max-sm:h-11" onClick={add}>
          <Plus aria-hidden /> New {one.toLowerCase()}
        </Button>
      )}
    </div>
  );
}

function Failed({ many, retry }: { many: string; retry: () => void }) {
  return (
    <Centred role="alert">
      <h2 className="type-title text-lg">Could not load the {many.toLowerCase()}</h2>
      <Button variant="outline" className="max-sm:h-11" onClick={retry}>
        Retry
      </Button>
    </Centred>
  );
}

/** Grey bars, but only for an answer that takes a while. */
function Loading({ many }: { many: string }) {
  return (
    <div
      role="status"
      className="min-h-0 flex-1 animate-in overflow-hidden duration-0 fade-in fill-mode-backwards delay-150"
    >
      <span className="sr-only">Loading {many.toLowerCase()}…</span>
      {Array.from({ length: 12 }, (_, at) => (
        <span
          key={at}
          aria-hidden
          className="flex h-(--line-h) items-center gap-8 border-b border-hair px-(--space-4) max-sm:h-16"
        >
          <span className="skeleton h-3 w-40 rounded-xs" />
          <span className="skeleton h-3 w-24 rounded-xs" />
          <span className="skeleton h-3 w-32 rounded-xs max-sm:hidden" />
        </span>
      ))}
    </div>
  );
}
