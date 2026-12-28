import { ArrowUpDown, Plus } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { Centred } from "@/components/centred";
import { Button } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import { ColumnsButton } from "@/features/records/table/columns";
import { Conditions, FilterButton } from "@/features/records/table/filter";
import type { TableLayout } from "@/features/records/table/layout";
import { Lines } from "@/features/records/table/lines";
import { RecordTable } from "@/features/records/table/record-table";
import { SearchField, usePaused } from "@/features/records/table/search";
import { SortButton } from "@/features/records/table/sort";
import { Ticked } from "@/features/records/table/ticked";
import { useTicks } from "@/features/records/table/ticks";
import { useRowsHeld } from "@/features/records/table/use-rows-held";
import type { Asked, Spot } from "@/features/records/table/views";
import { useNarrow } from "@/lib/narrow";
import type { RecordKind } from "@/lib/place";
import type { At } from "@/sync/records/edits";
import type { Query } from "@/sync/records/types";
import { useNeeding } from "@/sync/records/use-records";
import { kinds, recordKinds } from "./kinds";
import { NotSaved } from "./not-saved";
import { lineCells, startColumns } from "./tables";
import { useAllFields } from "./use-all-fields";
import { useFind, useKeys } from "./use-keys";

/** What stands there while there are none. */
const nothing: Record<RecordKind, { toAdd: string; toRead: string }> = {
  contact: { toAdd: "No contacts yet", toRead: "Nobody here yet" },
  company: { toAdd: "No companies yet", toRead: "No companies yet" },
};
/** The kinds whose fields the table of a kind needs. */
const needs = (kind: RecordKind) => [
  kind,
  ...Object.values(kinds.find(({ name }) => name === kind)?.borrows ?? {}).map((one) => one.kind),
];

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
  /** Opens the window for a new one, and says its ID then. Missing for whoever only reads. */
  add: ((added: (id: string) => void) => void) | undefined;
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

function Known({ kind, layout = {}, arrange, asked, ask, start, leave, add }: Props) {
  const { records, canEdit, open } = useSource();
  const isNarrow = useNarrow();
  const { one, many } = recordKinds[kind];
  const columnOf = (column: string) => records.column({ kind, column });
  // A field can be gone since, and the name always leads.
  const kept = layout.columns?.filter(({ name }) => columnOf(name));
  const columns = kept?.[0]?.name === "name" ? kept : startColumns[kind];
  const sorted = columns.find(({ name }) => columnOf(name)!.by === layout.sort?.field);
  const sort = sorted && layout.sort;
  const [field, descending] = [sort?.field, !!sort?.descending];
  const { where } = asked;
  const search = usePaused(asked.search);
  const query = useMemo<Query>(
    () => ({
      ...{ kind, where, search },
      ...(field && { sort: { field, descending } }),
    }),
    [kind, field, descending, where, search],
  );
  const rows = useRowsHeld(records, query);
  const { list, count, ids, failed, isReading } = rows;
  // From the first letter of another search on, the rows are those of the last one.
  const isLate = isReading || search !== asked.search;
  const ticks = useTicks(
    records,
    { ids, count, isReading: isLate },
    JSON.stringify([where, asked.search]),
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
  const addOne =
    add &&
    (() =>
      add((id) => {
        rows.add(id);
        goTo({ kind, id, column: columns[0]!.name });
      }));
  /** To the first row, once the rows are those of this search. Another search is no wish for it. */
  const [begun, begin] = useState<{ search: string }>();
  if (begun && begun.search !== asked.search) begin(undefined);
  const [wantsSearch, openSearch] = useState<object>();
  const [isChoosing, choose] = useState(false);
  /** The field of a new condition. */
  const [about, setAbout] = useState<string>();
  const filterButton = useRef<HTMLButtonElement>(null);
  const toFilter = () => setTimeout(() => filterButton.current?.focus());
  useKeys({ n: addOne, "/": () => choose(true) });
  useFind(() => openSearch({}));
  // What was not saved in the other table waits there.
  const needing = useNeeding(records).filter((at) => at.kind === kind);
  const isAsked = where.length > 0 || !!search;
  const button = "max-sm:h-11";
  const newButton = addOne && (
    <Button
      size="sm"
      className="max-sm:ml-auto max-sm:size-11 max-sm:px-0"
      aria-keyshortcuts="N"
      aria-label={`New ${one.toLowerCase()}`}
      title={`New ${one.toLowerCase()}  N`}
      onClick={addOne}
    >
      <Plus aria-hidden /> <span className="max-sm:hidden">New {one.toLowerCase()}</span>
    </Button>
  );
  const shared = { ...{ kind, query, rows, start, leave }, label: many };
  return (
    <>
      <div className="flex shrink-0 items-center gap-2 border-b border-hair px-(--space-4) py-(--space-1-5) max-sm:gap-0 max-sm:px-(--space-2) max-sm:py-0.5">
        <FilterButton
          {...{ kind, where }}
          isOpen={isChoosing}
          setOpen={choose}
          begin={setAbout}
          buttonRef={filterButton}
        />
        {isNarrow && <SortButton {...{ kind, columns, sort, arrange }} icon={<ArrowUpDown />} />}
        <SearchField
          label={`Search ${many.toLowerCase()}`}
          text={asked.search}
          search={(text) => ask({ search: text })}
          goOn={() => begin({ search: asked.search })}
          opened={wantsSearch}
        />
        <span className="flex-1 max-sm:hidden" />
        {rows.canUpdate && (
          <Button
            variant="outline"
            size="sm"
            className={button}
            // The cell in which they work stays selected.
            data-no-focus
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              // The button goes away, and the keyboard goes on in the table. What they typed is
              // saved by that.
              document.querySelector<HTMLElement>('[role="grid"]')?.focus();
              void rows.update().then(() => ticks.keep(list.get()));
            }}
          >
            Update rows
          </Button>
        )}
        {!isNarrow && <ColumnsButton {...{ kind, columns, arrange }} />}
        {newButton}
      </div>
      <Conditions
        {...{ kind, where }}
        begun={about}
        change={(next) => ask({ where: next })}
        end={() => setAbout(undefined)}
        leave={toFilter}
      />
      <NotSaved
        needing={needing}
        openerOf={(at) => {
          // On a phone a cell is changed on the page of its record. That has no line for the main
          // one of several, and there is none for a record that was erased.
          const isShown = records.column(at)!.main !== at.column && !records.isMissing(at.id);
          if (isNarrow) return isShown ? () => open(kind, at.id) : undefined;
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
      ) : !count ? (
        <Centred className={isReading ? "opacity-50 transition-opacity delay-150" : ""}>
          <p className="text-pretty wrap-anywhere text-text-2">
            {search
              ? `Nothing matches “${search}”`
              : where.length
                ? `No ${many.toLowerCase()} fit this view`
                : nothing[kind][add ? "toAdd" : "toRead"]}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {search && (
              <Button
                variant="outline"
                className={button}
                onClick={() => {
                  ask({ search: "" });
                  openSearch({});
                }}
              >
                Clear the search
              </Button>
            )}
            {where.length > 0 && (
              <Button
                variant="outline"
                className={button}
                onClick={() => {
                  ask({ where: [] });
                  toFilter();
                }}
              >
                Remove the filters
              </Button>
            )}
            {!isAsked && addOne && (
              <Button variant="outline" className={button} onClick={addOne}>
                New {one.toLowerCase()}
              </Button>
            )}
          </div>
        </Centred>
      ) : isNarrow ? (
        <Lines {...shared} cells={lineCells[kind]} sorted={sorted?.name ?? "name"} />
      ) : (
        <RecordTable
          {...{ ...shared, columns, sort, arrange }}
          asked={goal}
          begun={search === asked.search ? begun : undefined}
          ticks={canEdit ? ticks : undefined}
          filter={setAbout}
        />
      )}
      {count !== undefined && (
        <div className="flex h-(--strip-h) shrink-0 items-center gap-3 border-t border-hair px-(--space-4) text-xs text-text-2 tabular-nums">
          <p role="status">
            {count.toLocaleString("en")} {(count === 1 ? one : many).toLowerCase()}
          </p>
          {canEdit && (
            <Ticked
              ticks={ticks}
              remove={(ids) => {
                records.deleteAll(
                  ids.map((id) => ({ kind, id })),
                  many.toLowerCase(),
                );
                ticks.clear();
                document.querySelector<HTMLElement>('[role="grid"]')?.focus();
              }}
              clear={() => {
                ticks.clear();
                document.querySelector<HTMLElement>('[role="grid"]')?.focus();
              }}
            />
          )}
          {failed && (
            <p role="alert" className="flex items-center gap-2">
              {ids.length < count ? "Could not load more" : "Could not update this list"}
              <button
                type="button"
                onClick={list.retry}
                className="cursor-pointer rounded-md px-1.5 underline underline-offset-2 hover:text-foreground"
              >
                Retry
              </button>
            </p>
          )}
        </div>
      )}
    </>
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
