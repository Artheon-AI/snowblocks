import { FieldLine, Line } from "@/features/records/field-line";
import { RecordLink } from "@/features/records/record-link";
import { useShown, useSource } from "@/features/records/source";
import { Value } from "@/features/records/value";
import type { At } from "@/sync/records/edits";
import { useCell, useFields } from "@/sync/records/use-records";
import { companies } from "./companies";

/**
 * The status of a contact. Whoever works at a company has the status of it, which is changed on
 * the page of the company.
 */
export function StatusLine({ at }: { at: At }) {
  const { records } = useSource();
  const main = { ...at, column: "companies" };
  const company = useShown(records.column(main)!.is, useCell(records, main).text);
  if (!company) return <FieldLine at={at} />;
  return (
    <Line
      label={records.column(at)!.label}
      about={{ kind: companies.name, id: company, column: "status" }}
    >
      <StatusOf company={company} />
      <p className="px-2 pb-1 text-text-2">
        This is the status of <RecordLink kind="company" id={company} className="wrap-anywhere" />.
      </p>
    </Line>
  );
}
function StatusOf({ company }: { company: string }) {
  const { records } = useSource();
  const { fields } = useFields(records, companies.name);
  return (
    <div className="flex min-h-(--row-h) items-center px-2 py-1 max-sm:min-h-11">
      {fields && <Shown at={{ kind: companies.name, id: company, column: "status" }} />}
    </div>
  );
}
function Shown({ at }: { at: At }) {
  const { records } = useSource();
  const { text } = useCell(records, at);
  if (!text) return <span className="text-text-3">None</span>;
  return <Value is={records.column(at)!.is} text={text} whole />;
}
