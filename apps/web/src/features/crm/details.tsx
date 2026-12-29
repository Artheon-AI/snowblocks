import { useState } from "react";

import { FieldLine, TitleLine } from "@/features/records/field-line";
import { useSource } from "@/features/records/source";
import type { RecordKind } from "@/lib/place";
import type { Field } from "@/sync/records/types";
import { useOpen, useSeen } from "@/sync/records/use-records";
import { StatusLine } from "./status-line";

/** These stand at the top of the page. */
const elsewhere = ["name", "first_name", "last_name", "description"];
/** These stand there while they are empty too, so that somebody sees what is missing. */
const always: Record<RecordKind, string[]> = {
  contact: ["companies", "emails", "phones", "owner"],
  company: ["status", "owner", "domains", "industry", "employees"],
};

/** Everything that a record says, each changed where it stands. */
export function Details({ kind, id, fields }: { kind: RecordKind; id: string; fields: Field[] }) {
  const { records } = useSource();
  const seen = useSeen(records, id)!;
  const open = useOpen(records, id);
  const [all, setAll] = useState(false);
  // The main one of several is the first of them.
  const listed = fields.filter(({ field, type }) => type !== "main" && !elsewhere.includes(field));
  // The status of a contact is that of the company, and stands behind the owner.
  const status = kind === "contact" && listed.find(({ field }) => field === "status");
  const own = status
    ? listed.flatMap((one) => (one === status ? [] : one.field === "owner" ? [one, status] : [one]))
    : listed;
  const columnOf = (column: string) => records.column({ kind, column })!;
  const isFilled = ({ field }: Field) =>
    columnOf(field).read(seen) !== "" ||
    open.some(({ column }) => column === field || columnOf(column).of === field);
  /** A line stays when its value goes, so that nothing jumps under their hands. */
  const [kept, setKept] = useState<string[]>([]);
  const filled = own.filter((one) => isFilled(one) && !kept.includes(one.field));
  if (filled.length) setKept([...kept, ...filled.map(({ field }) => field)]);
  /** It shows by itself once there is one. */
  const isStatus = (field: string) => kind === "contact" && field === "status";
  const empty = own.filter(
    ({ field }) => !always[kind].includes(field) && !kept.includes(field) && !isStatus(field),
  );
  const shown = all ? own : own.filter((one) => !empty.includes(one));
  return (
    <section aria-label="Details" className="flex min-w-0 flex-col gap-1">
      <h3 className="flex h-6 items-center font-semibold">Details</h3>
      <dl className="-mr-2 flex flex-col gap-px">
        {kind === "contact" && <TitleLine {...{ kind, id }} field="companies" />}
        {shown.map(({ field }) => {
          const at = { kind, id, column: field };
          return isStatus(field) ? (
            <StatusLine key={field} at={at} />
          ) : (
            <FieldLine key={field} at={at} />
          );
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
