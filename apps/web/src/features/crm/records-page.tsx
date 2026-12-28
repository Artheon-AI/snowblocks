import { Plus } from "lucide-react";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";

import { Centred } from "@/components/centred";
import { Button } from "@/components/ui/button";
import { needsYou, reasonFor } from "@/features/records/notice";
import { useSource, wordsOf } from "@/features/records/source";
import { ColumnsButton } from "@/features/records/table/columns";
import type { TableLayout } from "@/features/records/table/layout";
import { useRowsHeld } from "@/features/records/table/use-rows-held";
import { RecordTable } from "@/features/records/table/record-table";
import type { RecordKind } from "@/lib/place";
import type { At } from "@/sync/records/edits";
import type { RecordsOfPage } from "@/sync/records/records";
import { useCell, useNeeding } from "@/sync/records/use-records";
import { kinds, recordKinds } from "./kinds";
import { startColumns } from "./tables";
import { useKeys } from "./use-keys";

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

/** The table of all contacts, or of all companies. */
export function RecordsPage({
  kind,
  layout = {},
  arrange,
  add,
}: {
  kind: RecordKind;
  /** What this person made of the table. */
  layout: TableLayout | undefined;
  arrange: (change: TableLayout) => void;
  /** Opens the window for a new one, and says its ID then. Missing for whoever only reads. */
  add: ((added: (id: string) => void) => void) | undefined;
}) {
  const { records } = useSource();
  const { one, many } = recordKinds[kind];
  const { isKnown, hasFailed, learn } = useAllFields(records, needs(kind));
  const columnOf = (column: string) => records.column({ kind, column });
  // A field can be gone since, and the name always leads.
  const kept = layout.columns?.filter(({ name }) => !isKnown || columnOf(name));
  const columns = kept?.[0]?.name === "name" ? kept : startColumns[kind];
  const isSorted = columns.some(
    ({ name }) => !isKnown || columnOf(name)!.by === layout.sort?.field,
  );
  const sort = isSorted ? layout.sort : undefined;
  const [field, descending] = [sort?.field, !!sort?.descending];
  const query = useMemo(
    () => ({ kind, ...(field && { sort: { field, descending } }) }),
    [kind, field, descending],
  );
  const rows = useRowsHeld(records, query);
  const { list, count, ids, failed } = rows;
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
  const [asked, ask] = useState<At>();
  const addOne =
    add &&
    (() =>
      add((id) => {
        rows.add(id);
        ask({ kind, id, column: columns[0]!.name });
      }));
  useKeys({ n: addOne });
  // What was not saved in the other table waits there.
  const needing = useNeeding(records).filter((at) => at.kind === kind);
  if (count === undefined || !isKnown)
    return (count === undefined && failed) || (!isKnown && hasFailed) ? (
      <Centred role="alert">
        <h2 className="type-title text-lg">Could not load the {many.toLowerCase()}</h2>
        <Button
          variant="outline"
          className="max-sm:h-11"
          onClick={() => {
            list.retry();
            learn();
          }}
        >
          Retry
        </Button>
      </Centred>
    ) : (
      <p role="status" className="p-(--space-4) text-text-3">
        Loading {many.toLowerCase()}…
      </p>
    );
  return (
    <>
      <div className="flex shrink-0 justify-end gap-2 border-b border-hair px-(--space-4) py-(--space-1-5)">
        {rows.canUpdate && (
          <Button
            variant="outline"
            size="sm"
            className="max-sm:h-11"
            // The cell in which they work stays selected.
            data-no-focus
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              // The button goes away, and the keyboard goes on in the table. What they typed is
              // saved by that.
              document.querySelector<HTMLElement>('[role="grid"]')?.focus();
              void rows.update();
            }}
          >
            Update rows
          </Button>
        )}
        <ColumnsButton {...{ kind, columns, arrange }} />
        {add && (
          <Button
            size="sm"
            className="max-sm:h-11"
            aria-keyshortcuts="N"
            title={`New ${one.toLowerCase()}  N`}
            onClick={addOne}
          >
            <Plus aria-hidden /> New {one.toLowerCase()}
          </Button>
        )}
      </div>
      {needing.length > 0 && (
        <section
          aria-label="Not saved"
          className="flex max-h-[30dvh] shrink-0 flex-wrap items-center gap-2 overflow-y-auto border-b border-hair bg-(--wash) px-(--space-4) py-(--space-1-5)"
        >
          <span className="flex items-center gap-2.5">
            <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-mark-amber" />
            Not saved
          </span>
          {needing.map((at) => (
            <Needing
              key={`${at.id} ${at.column}`}
              at={at}
              open={ids.includes(at.id) ? () => ask({ ...at, column: columnFor(at) }) : undefined}
            />
          ))}
        </section>
      )}
      {count ? (
        <RecordTable {...{ kind, query, rows, columns, sort, arrange, asked }} label={many} />
      ) : (
        <Centred>
          <p className="text-text-2">{nothing[kind][add ? "toAdd" : "toRead"]}</p>
        </Centred>
      )}
      <p
        role="status"
        className="flex h-(--strip-h) shrink-0 items-center border-t border-hair px-(--space-4) text-xs text-text-2 tabular-nums"
      >
        {count.toLocaleString("en")} {(count === 1 ? one : many).toLowerCase()}
      </p>
    </>
  );
}

/** Whether the fields of all these kinds are known, or could not be read. */
function useAllFields(records: RecordsOfPage, all: string[]) {
  const names = all.join(" ");
  const watch = useCallback((changed: () => void) => records.watch("fields", changed), [records]);
  const missing = useSyncExternalStore(watch, () =>
    names
      .split(" ")
      .filter((kind) => !records.fields(kind))
      .join(" "),
  );
  const hasFailed = useSyncExternalStore(watch, () =>
    names.split(" ").some((kind) => records.hasNoFields(kind)),
  );
  const learn = () => missing.split(" ").forEach((kind) => kind && void records.learn(kind));
  const onMissing = useEffectEvent(learn);
  useEffect(() => onMissing(), [records, names]);
  return { isKnown: !missing, hasFailed, learn };
}

/** One cell that waits for its person, also when its row is far away or gone. */
function Needing({
  at,
  open,
}: {
  at: At;
  /** Missing when the record is in no row. */
  open: (() => void) | undefined;
}) {
  const source = useSource();
  const { records } = source;
  const cell = useCell(records, at);
  const column = records.column(at)!;
  const words = (text: string) => wordsOf(source, column.is, text);
  if (!needsYou(cell)) return null;
  const name = records.nameOf(at) || "No name";
  if (open)
    return (
      <Button variant="outline" size="sm" className="max-w-60" onClick={open}>
        <span className="truncate">
          {name}, {column.label.toLowerCase()}
        </span>
      </Button>
    );
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="min-w-0 wrap-anywhere">
        {name}: {words(cell.text)}. {reasonFor(cell, column, words)}
      </span>
      <Button variant="outline" size="sm" onClick={() => records.useSaved(at)}>
        Discard
      </Button>
    </span>
  );
}
