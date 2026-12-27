import { useState } from "react";

import { Centred } from "@/components/centred";
import { Button } from "@/components/ui/button";
import type { At } from "@/sync/records/edits";
import type { RecordsOfPage } from "@/sync/records/records";
import { useCell, useList, useNeeding } from "@/sync/records/use-records";
import { needsYou, reasonFor } from "./cell-notice";
import { contacts } from "./contacts";
import { Table } from "./table";

/** The table of all contacts. */
export function ContactsPage({ records, canEdit }: { records: RecordsOfPage; canEdit: boolean }) {
  const { list, count, ids, failed } = useList(records, { kind: contacts.name });
  const [asked, ask] = useState<At>();
  const needing = useNeeding(records);
  if (count === undefined)
    return failed ? (
      <Centred role="alert">
        <h2 className="type-title text-lg">Could not load the contacts</h2>
        <Button variant="outline" className="max-sm:h-11" onClick={list.retry}>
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
              {...{ records, at }}
              open={ids.includes(at.id) ? () => ask({ ...at }) : undefined}
            />
          ))}
        </section>
      )}
      {count ? (
        <Table {...{ records, canEdit, asked }} kind={contacts} label="Contacts" />
      ) : (
        <Centred>
          <p className="text-text-2">{canEdit ? "No contacts yet" : "Nobody here yet"}</p>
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
  records,
  at,
  open,
}: {
  records: RecordsOfPage;
  at: At;
  /** Missing when the record is in no row. */
  open: (() => void) | undefined;
}) {
  const cell = useCell(records, at);
  if (!needsYou(cell)) return null;
  const name = records.nameOf(at) || "No name";
  if (open)
    return (
      <Button variant="outline" size="sm" className="max-w-60" onClick={open}>
        <span className="truncate">
          {name}, {contacts.columns[at.column]!.label.toLowerCase()}
        </span>
      </Button>
    );
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="min-w-0 wrap-anywhere">
        {name}: {cell.text}. {reasonFor(cell)}
      </span>
      <Button variant="outline" size="sm" onClick={() => records.useSaved(at)}>
        Discard
      </Button>
    </span>
  );
}
