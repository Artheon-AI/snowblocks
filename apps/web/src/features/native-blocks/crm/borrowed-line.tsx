import { small } from "@/features/records/changes";
import { FieldLine, Line } from "@/features/records/field-line";
import { useShown, useSource } from "@/features/records/source";
import { Value } from "@/features/records/value";
import type { At } from "@/sync/records/edits";
import { useCell, useFields } from "@/sync/records/use-records";

/**
 * What a record has from another one, once there is something. Whoever works at a company has the
 * status of it, which is changed at the company.
 */
export function BorrowedLine({ at }: { at: At }) {
  const { records } = useSource();
  const { through, kind } = records.borrows(at)!;
  const link = { ...at, column: through };
  const linked = useShown(records.column(link)!.is, useCell(records, link).text);
  const own = useCell(records, at).text;
  const { fields } = useFields(records, kind);
  if (!linked) return own ? <FieldLine at={at} /> : null;
  if (!fields) return null;
  return <OfLinked label={records.column(at)!.label} its={{ ...at, kind, id: linked }} />;
}
function OfLinked({ label, its }: { label: string; its: At }) {
  const { records } = useSource();
  const { text } = useCell(records, its);
  if (!text) return null;
  return (
    <Line {...{ label }} about={its} source={`The ${small(label)} of the ${its.kind}`}>
      <div className="flex min-h-(--row-h) items-center px-2 pr-7 max-sm:min-h-11">
        <Value is={records.column(its)!.is} text={text} />
      </div>
    </Line>
  );
}
