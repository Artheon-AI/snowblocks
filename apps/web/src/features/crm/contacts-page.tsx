import { Plus } from "lucide-react";
import { useState } from "react";

import { Centred } from "@/components/centred";
import { Button } from "@/components/ui/button";
import { needsYou, reasonFor } from "@/features/records/notice";
import { useSource, wordsOf } from "@/features/records/source";
import type { RecordKind } from "@/lib/place";
import type { At } from "@/sync/records/edits";
import { useCell, useFields, useList, useNeeding } from "@/sync/records/use-records";
import { contactColumns, contacts } from "./contacts";
import { Table } from "./table";
import { useKeys } from "./use-keys";

/** The table of all contacts. */
export function ContactsPage({
  add,
}: {
  /** Missing for whoever only reads. */
  add: ((kind: RecordKind) => void) | undefined;
}) {
  const { records } = useSource();
  useKeys({ n: add && (() => add("contact")) });
  const { list, count, ids, failed } = useList(records, { kind: contacts.name });
  const { fields, failed: hasNoFields } = useFields(records, contacts.name);
  /** The cell of the table that shows this one, such as that of all addresses for the second. */
  const columnFor = (at: At) => {
    const { of } = records.column(at)!;
    const shows = contactColumns.find((column) => records.column({ ...at, column })!.of === of);
    return (of && shows) || at.column;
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
            if (!fields) void records.learn(contacts.name);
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
        <Table kind={contacts.name} columns={contactColumns} asked={asked} label="Contacts" />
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
