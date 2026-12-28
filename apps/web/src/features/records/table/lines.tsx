import { useEffect, useLayoutEffect, useRef } from "react";

import { NewMark } from "@/features/records/new-mark";
import { useRecordLink } from "@/features/records/record-link";
import { RecordMark } from "@/features/records/record-mark";
import { useShown as useValue, useSource } from "@/features/records/source";
import { Value } from "@/features/records/value";
import { goneFrom, useLinked } from "@/features/records/way";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { At } from "@/sync/records/edits";
import type { Query } from "@/sync/records/types";
import { useCell, useOf, useShown } from "@/sync/records/use-records";
import type { RowsHeld } from "./use-rows-held";
import { useRows } from "./use-rows";
import type { Spot } from "./views";

/** Which cells a line on a phone has. */
export type LineCells = {
  /** Beside the name, unless the list is sorted by something else. */
  beside: string;
  /** Below it. */
  below: string[];
  /** Below it while those say nothing. */
  instead?: string;
};

/** The same rows on a phone. Each leads to the page of its record, where it can be changed. */
export function Lines({
  kind,
  query,
  rows,
  cells,
  sorted,
  label,
  start,
  leave,
}: {
  kind: RecordKind;
  query: Query;
  rows: RowsHeld;
  cells: LineCells;
  /** The cell that the list is sorted by. */
  sorted: string;
  label: string;
  start: Spot | undefined;
  leave: (spot: Spot) => void;
}) {
  const { records } = useSource();
  const { list, ids, count = 0, added, isReading } = rows;
  const box = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const length = Math.max(count, ids.length);
  const { height, from, to } = useRows(box, probe, length);
  const shown = ids.slice(from, to);
  useShown(records, shown);
  useEffect(() => void list.reach(to), [list, to, ids]);
  const latest = useRef({ ids, start, leave });
  useLayoutEffect(() => void (latest.current = { ...latest.current, ids, leave }));
  useLayoutEffect(() => {
    const [at, row] = [box.current!, probe.current!.offsetHeight];
    at.scrollTop = rowOf(latest.current.start, latest.current.ids) * row;
    return () => {
      const first = Math.round(at.scrollTop / row);
      const { ids, leave } = latest.current;
      leave({ top: ids[first] === undefined ? undefined : { id: ids[first], row: first } });
    };
  }, []);
  const known = useRef(list);
  useLayoutEffect(() => {
    if (known.current !== list) box.current!.scrollTop = 0;
    known.current = list;
  }, [list]);
  const beside = sorted === "name" || cells.below.includes(sorted) ? cells.beside : sorted;
  return (
    <div ref={box} className="page-scroll relative min-h-0 flex-1 overflow-y-auto">
      <span ref={probe} aria-hidden className="invisible absolute h-16 w-0" />
      <ul
        aria-label={label}
        inert={isReading}
        className="relative inert:opacity-50 inert:transition-opacity inert:delay-150"
        style={{ height: length * height }}
      >
        {shown.map((id, index) => (
          <li
            key={id}
            aria-posinset={from + index + 1}
            aria-setsize={length}
            style={{ top: (from + index) * height }}
            className="absolute inset-x-0 h-16 border-b border-hair"
          >
            <Line {...{ kind, id, query, cells, beside }} isNew={added.includes(id)} />
          </li>
        ))}
      </ul>
    </div>
  );
}
/** Which row somebody saw first. The list can have another order since. */
export function rowOf(spot: Spot | undefined, ids: string[]) {
  if (!spot?.top) return 0;
  const now = ids.indexOf(spot.top.id);
  return now < 0 ? spot.top.row : now;
}

function Line({
  kind,
  id,
  query,
  cells,
  beside,
  isNew,
}: {
  kind: RecordKind;
  id: string;
  query: Query;
  cells: LineCells;
  beside: string;
  isNew: boolean;
}) {
  const { records } = useSource();
  const name = useOf(records, id, () => records.called(id));
  const gone = useOf(records, id, () => goneFrom(records, id));
  const isEmpty = useOf(records, id, () =>
    cells.below.every((column) => !records.cell({ kind, id, column }).text),
  );
  return (
    <a
      {...useRecordLink(kind, id, { from: query })}
      id={`line-${id}`}
      className={cn(
        "flex h-full items-center gap-3 px-(--space-4) -outline-offset-2 active:bg-(--wash-on)",
        gone && "opacity-55",
      )}
    >
      <RecordMark kind={kind} name={name} className="size-9 text-sm" />
      {name === undefined && !gone ? (
        <span aria-label="Loading…" className="skeleton h-3 w-2/5 rounded-xs" />
      ) : (
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-3">
            <span className="flex min-w-0 flex-1 items-center gap-2">
              <span className="truncate text-base font-medium">{name ?? "Erased"}</span>
              {isNew && !gone && <NewMark />}
            </span>
            <span className="flex max-w-1/2 min-w-0 shrink-0 text-text-2">
              {gone ? "In the trash" : <Shown at={{ kind, id, column: beside }} />}
            </span>
          </span>
          <span className="flex min-w-0 gap-3 text-text-2 empty:hidden">
            {(isEmpty && cells.instead ? [cells.instead] : cells.below).map((column) => (
              <Shown key={column} at={{ kind, id, column }} />
            ))}
          </span>
        </span>
      )}
    </a>
  );
}
/** What a cell of the table says. */
function Shown({ at }: { at: At }) {
  const { records } = useSource();
  const linked = useLinked(records, at);
  const borrows = records.borrows(at);
  const from = borrows && linked ? { ...at, kind: borrows.kind, id: linked } : at;
  const { is, through } = records.column(from)!;
  const { text } = useCell(records, from);
  const says = useValue(is, linked === "" && through ? "" : text);
  return says ? (
    <span className="flex min-w-0">
      <Value is={is} text={says} />
    </span>
  ) : null;
}
