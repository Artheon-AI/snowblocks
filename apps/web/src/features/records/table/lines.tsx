import { Check } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

import { RecordMark } from "@/features/records/record-mark";
import { useShown as useValue, useSource } from "@/features/records/source";
import { Value } from "@/features/records/value";
import { goneFrom, useLinked } from "@/features/records/way";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { At } from "@/sync/records/edits";
import type { Query } from "@/sync/records/types";
import { useCell, useOf, useShown } from "@/sync/records/use-records";
import type { Shown, Sort } from "./layout";
import type { Ticks } from "./ticks";
import type { RowsHeld } from "./use-rows-held";
import { useRows } from "./use-rows";
import type { Spot } from "./views";

/**
 * The same rows on a phone. A press on the mark ticks, and a press on the rest opens the record.
 * What they are sorted by stands at the right, so that the order explains itself.
 */
export function Lines({
  kind,
  many,
  query,
  rows,
  columns,
  sort,
  ticks,
  start,
  leave,
  after,
}: {
  kind: RecordKind;
  /** What all of them are called. */
  many: string;
  query: Query;
  rows: RowsHeld;
  /** Those of the table. The first two that say something stand below the name. */
  columns: Shown[];
  sort: Sort[];
  /** Missing for whoever only reads. */
  ticks: Ticks | undefined;
  start: Spot | undefined;
  leave: (spot: Spot) => void;
  /** Stands under the last one. */
  after: ReactNode;
}) {
  const { records } = useSource();
  const { list, ids, count = 0, isReading, failed } = rows;
  const box = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const length = Math.max(count, ids.length);
  const { height, from, to } = useRows(box, probe, length);
  const shown = ids.slice(from, to);
  useShown(records, shown);
  const far = ticks?.isWaiting ? length : to;
  useEffect(() => void list.reach(far), [list, far, ids]);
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
  const columnOf = (column: string) => records.column({ kind, column })!;
  const sorted = [...columns.map(({ name }) => name), ...records.cellsOf(kind)].find(
    (name) => name !== "name" && columnOf(name).by === sort[0]?.field,
  );
  const below = columns
    .slice(1)
    .map(({ name }) => name)
    .filter((name) => name !== sorted && columnOf(name).is.type !== "email")
    .slice(0, 2);
  const isPicking = !!ticks && ticks.ids.size > 0;
  return (
    <div ref={box} className="relative min-h-0 flex-1 overflow-y-auto pb-20">
      <span ref={probe} aria-hidden className="invisible absolute h-16 w-0" />
      <ul
        aria-label={many}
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
            className={cn(
              "absolute inset-x-0 flex h-16 border-b border-hair",
              ticks?.ids.has(id) && "bg-(--wash-on)",
            )}
          >
            <Line {...{ kind, id, query, sorted, below, ticks, isPicking }} />
          </li>
        ))}
      </ul>
      {failed && (
        <p role="alert" className="flex items-center gap-2 px-(--space-4) py-2 text-text-2">
          {ids.length < count ? "Could not load more" : "Could not update this list"}
          <button
            type="button"
            onClick={list.retry}
            className="min-h-11 rounded-md px-1.5 underline underline-offset-2"
          >
            Retry
          </button>
        </p>
      )}
      {after}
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
  sorted,
  below,
  ticks,
  isPicking,
}: {
  kind: RecordKind;
  id: string;
  query: Query;
  /** The cell that says why it stands here. */
  sorted: string | undefined;
  below: string[];
  ticks: Ticks | undefined;
  /** Some are ticked, and the next press ticks one more. */
  isPicking: boolean;
}) {
  const { records, open } = useSource();
  const name = useOf(records, id, () => records.called(id));
  const gone = useOf(records, id, () => goneFrom(records, id));
  const isTicked = !!ticks?.ids.has(id);
  return (
    <>
      {ticks && (
        <button
          type="button"
          role="checkbox"
          aria-checked={isTicked}
          aria-label={`Select ${name ?? ""}`}
          disabled={!!gone}
          onClick={() => ticks.toggle(id)}
          className="grid w-14 shrink-0 place-items-center pl-2 -outline-offset-2"
        >
          {isTicked ? (
            <span className="grid size-8 place-items-center rounded-full bg-acc-fill text-on-acc">
              <Check aria-hidden className="size-4" />
            </span>
          ) : (
            <RecordMark kind={kind} name={name} className="size-7 text-xs" />
          )}
        </button>
      )}
      <button
        type="button"
        id={`line-${id}`}
        onClick={() => (isPicking ? ticks!.toggle(id) : open(kind, id, { from: query }))}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-3 py-2 pr-(--space-4) text-left -outline-offset-2 active:bg-(--wash-on)",
          !ticks && "pl-(--space-4)",
          gone && "opacity-55",
        )}
      >
        {name === undefined && !gone ? (
          <span aria-label="Loading…" className="skeleton h-3 w-2/5 rounded-xs" />
        ) : (
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex min-w-0 items-baseline gap-3">
              <span className="min-w-0 flex-1 truncate text-base font-medium">
                {name ?? "Erased"}
              </span>
              <span className="flex max-w-1/2 min-w-0 shrink-0 text-text-2">
                {gone ? "In the trash" : sorted && <Says at={{ kind, id, column: sorted }} />}
              </span>
            </span>
            <span className="flex h-5 min-w-0 items-center gap-3 text-text-2">
              {below.map((column) => (
                <Says key={column} at={{ kind, id, column }} />
              ))}
            </span>
          </span>
        )}
      </button>
    </>
  );
}
/** What a cell of the table says. */
function Says({ at }: { at: At }) {
  const { records } = useSource();
  const linked = useLinked(records, at);
  const borrows = records.borrows(at);
  const from = borrows && linked ? { ...at, kind: borrows.kind, id: linked } : at;
  const { is, through } = records.column(from)!;
  const { text } = useCell(records, from);
  const says = useValue(is, linked === "" && through ? "" : text);
  return says ? (
    <span className="flex min-w-0 shrink-0 last:shrink">
      <Value is={is} text={says} isBare />
    </span>
  ) : null;
}
