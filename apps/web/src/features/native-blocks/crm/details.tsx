import { useState } from "react";

import { FieldLine, PartLine } from "@/features/records/field-line";
import { useSource } from "@/features/records/source";
import type { RecordKind } from "@/lib/place";
import type { Field } from "@/sync/records/types";
import { useOpen, useSeen } from "@/sync/records/use-records";
import { BorrowedLine } from "./borrowed-line";
import { recordKinds } from "./kinds";

/** These stand at the top of the page. */
const elsewhere = ["name", "first_name", "last_name", "description"];

/** Everything that a record says, each changed where it stands. */
export function Details({ kind, id, fields }: { kind: RecordKind; id: string; fields: Field[] }) {
  const { records } = useSource();
  const { shows, leads = [] } = recordKinds[kind];
  const seen = useSeen(records, id)!;
  const open = useOpen(records, id);
  const [all, setAll] = useState(false);
  // The main one of several is the first of them.
  const listed = fields.filter(({ field, type }) => type !== "main" && !elsewhere.includes(field));
  // What it has from another record, such as the status of a company, stands behind the owner.
  const isBorrowed = ({ field }: Field) => !!records.borrows({ kind, column: field });
  const own = listed.filter((one) => !isBorrowed(one));
  const owner = own.findIndex(({ field }) => field === "owner");
  own.splice(owner < 0 ? own.length : owner + 1, 0, ...listed.filter(isBorrowed));
  const columnOf = (column: string) => records.column({ kind, column })!;
  const isFilled = ({ field }: Field) =>
    columnOf(field).read(seen) !== "" ||
    open.some(({ column }) => column === field || columnOf(column).of === field);
  /** A line stays when its value goes, so that nothing jumps under their hands. */
  const [kept, setKept] = useState<string[]>([]);
  const filled = own.filter((one) => isFilled(one) && !kept.includes(one.field));
  if (filled.length) setKept([...kept, ...filled.map(({ field }) => field)]);
  // A borrowed one shows by itself once there is one.
  const empty = own.filter(
    (one) => !shows.includes(one.field) && !kept.includes(one.field) && !isBorrowed(one),
  );
  const shown = all ? own : own.filter((one) => !empty.includes(one));
  return (
    <section aria-label="Details" className="flex min-w-0 flex-col gap-1">
      <h3 className="flex h-6 items-center font-semibold">Details</h3>
      <dl className="-mr-2 flex flex-col gap-px">
        {leads.map((column) => (
          <PartLine key={column} at={{ kind, id, column }} />
        ))}
        {shown.map((one) => {
          const Line = isBorrowed(one) ? BorrowedLine : FieldLine;
          return <Line key={one.field} at={{ kind, id, column: one.field }} />;
        })}
      </dl>
      {(empty.length > 0 || all) && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="self-start rounded-sm py-1 text-text-3 hover:text-foreground max-sm:min-h-11"
        >
          {all
            ? "Hide empty fields"
            : `${String(empty.length)} empty ${empty.length === 1 ? "field" : "fields"}`}
        </button>
      )}
    </section>
  );
}
