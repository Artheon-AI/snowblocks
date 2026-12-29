import { FieldLine, Line } from "@/features/records/field-line";
import { useShown, useSource } from "@/features/records/source";
import { Value } from "@/features/records/value";
import type { At } from "@/sync/records/edits";
import { useCell, useFields } from "@/sync/records/use-records";
import { companies } from "./companies";

/**
 * The status of a contact, once there is one. Whoever works at a company has the status of it,
 * which is changed at the company.
 */
export function StatusLine({ at }: { at: At }) {
  const { records } = useSource();
  const main = { ...at, column: "companies" };
  const company = useShown(records.column(main)!.is, useCell(records, main).text);
  const own = useCell(records, at).text;
  const { fields } = useFields(records, companies.name);
  if (!company) return own ? <FieldLine at={at} /> : null;
  if (!fields) return null;
  return <OfCompany at={at} company={company} />;
}
function OfCompany({ at, company }: { at: At; company: string }) {
  const { records } = useSource();
  const its = { kind: companies.name, id: company, column: "status" };
  const { text } = useCell(records, its);
  if (!text) return null;
  return (
    <Line label={records.column(at)!.label} about={its} source="The status of the company">
      <div className="flex min-h-(--row-h) items-center px-2 pr-7 max-sm:min-h-11">
        <Value is={records.column(its)!.is} text={text} />
      </div>
    </Line>
  );
}
