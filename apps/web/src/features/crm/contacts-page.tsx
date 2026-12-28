import { Plus } from "lucide-react";
import { useState } from "react";

import { Centred } from "@/components/centred";
import { Button } from "@/components/ui/button";
import { needsYou, reasonFor } from "@/features/records/notice";
import { useSource, wordsOf } from "@/features/records/source";
import { RecordTable } from "@/features/records/table/record-table";
import type { RecordKind } from "@/lib/place";
import type { At } from "@/sync/records/edits";
import { useCell, useFields, useList, useNeeding } from "@/sync/records/use-records";
import { companies } from "./companies";
import { contacts } from "./contacts";
import { recordKinds } from "./kinds";
import { startColumns } from "./tables";
import { useKeys } from "./use-keys";

const query = { kind: contacts.name };
const columns = startColumns.contact;
/** The table of all contacts. */
export function ContactsPage({
  add,
}: {
  /** Missing for whoever only reads. */
  add: ((kind: RecordKind) => void) | undefined;
}) {
  const { records } = useSource();
  useKeys({ n: add && (() => add("contact")) });
  const { list, count, ids, failed } = useList(records, query);
  const own = useFields(records, contacts.name);
  // A contact shows the status of its company.
  const theirs = useFields(records, companies.name);
  const fields = own.fields && theirs.fields;
  const hasNoFields = own.failed || theirs.failed;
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
  const needing = useNeeding(records);
  if (count === undefined || !fields)
    return (count === undefined && failed) || (!fields && hasNoFields) ? (
      <Centred role="alert">
        <h2 className="type-title text-lg">Could not load the contacts</h2>
        <Button
          variant="outline"
          className="max-sm:h-11"
          onClick={() => {
            list.retry();
            for (const kind of [contacts.name, companies.name])
              if (!records.fields(kind)) void records.learn(kind);
          }}
        >
          Retry
        </Button>
      </Centred>
    ) : (
      <p role="status" className="p-(--space-4) text-text-3">
        Loading contacts…
      </p>
    );
  return (
    <>
      {add && (
        <div className="flex shrink-0 justify-end gap-2 border-b border-hair px-(--space-4) py-(--space-1-5)">
          <Button variant="ghost" size="sm" className="max-sm:h-11" onClick={() => add("company")}>
            New company
          </Button>
          <Button
            size="sm"
            className="max-sm:h-11"
            aria-keyshortcuts="N"
            title="New contact  N"
            onClick={() => add("contact")}
          >
            <Plus aria-hidden /> New contact
          </Button>
        </div>
      )}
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
        <RecordTable
          kind={contacts.name}
          {...{ query, columns, asked }}
          label={recordKinds.contact.many}
        />
      ) : (
        <Centred>
          <p className="text-text-2">{add ? "No contacts yet" : "Nobody here yet"}</p>
        </Centred>
      )}
      <p
        role="status"
        className="flex h-(--strip-h) shrink-0 items-center border-t border-hair px-(--space-4) text-xs text-text-2 tabular-nums"
      >
        {count.toLocaleString("en")} {count === 1 ? "contact" : "contacts"}
      </p>
    </>
  );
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
