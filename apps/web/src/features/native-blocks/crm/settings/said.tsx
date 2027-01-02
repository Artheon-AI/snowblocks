import type { ReactNode } from "react";

import { colourNames } from "@/features/records/options/colour";
import { countOf } from "@/features/records/options/words";
import type { RecordsOfPage } from "@/sync/records/records";
import type { ChangedOption } from "@/sync/records/types";
import { counted, wordsOf } from "./why";

const called: Record<string, string> = {
  ...{ name: "name", colour: "colour", chance: "chance", most_days: "days", place: "place" },
};
const Said = ({ children }: { children: ReactNode }) => (
  <span className="wrap-anywhere text-foreground">{children}</span>
);
function valueOf(field: string, value: unknown) {
  if (value === null || value === undefined) return "none";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (field === "chance") return `${text}%`;
  return field === "colour" ? (colourNames[text] ?? text).toLowerCase() : text;
}

/**
 * What a change did to an option, such as "renamed the stage Meeting to Demo", or "removed the
 * option Top of Level and gave its 250 contacts High". The command line says it in the same words,
 * but calls a colour what it takes for one. `count` are the records that went with it.
 */
export function sayOption(
  records: RecordsOfPage | undefined,
  { list, name, what, fields, to, empty }: ChangedOption,
  count: number,
) {
  const words = wordsOf(records, list);
  const { one, field } = words;
  const ofField = field && ` of ${field}`;
  const it = (
    <>
      the {one} <Said>{name}</Said>
      {ofField}
    </>
  );
  const all = countOf(words, count, counted);
  const other = count > 0 && to && <Said>{to.name}</Said>;
  if (what === "added") return <>added {it}</>;
  if (what === "removed")
    return (
      <>
        removed {it}
        {other ? (
          list === "stage" ? (
            <>
              {" "}
              and moved its {all} to {other}
            </>
          ) : (
            <>
              {" "}
              and gave its {all} {other}
            </>
          )
        ) : (
          empty && count > 0 && ` and left its ${all} without one`
        )}
      </>
    );
  if (what === "restored")
    return (
      <>
        brought {it} back
        {other ? (
          <>
            , with {all} from {other}
          </>
        ) : (
          empty && count > 0 && `, with its ${all}`
        )}
      </>
    );
  const [only, ...more] = fields;
  if (only && !more.length && only.field === "name")
    return (
      <>
        renamed the {one} <Said>{valueOf("name", only.before)}</Said>
        {ofField} to <Said>{valueOf("name", only.after)}</Said>
      </>
    );
  if (only && !more.length && only.field === "place") return <>moved {it}</>;
  const parts = fields.map(({ field, before, after }) =>
    field === "place"
      ? "its place"
      : `${called[field] ?? field} from ${valueOf(field, before)} to ${valueOf(field, after)}`,
  );
  return (
    <>
      changed {it}: {parts.join(", ")}
    </>
  );
}
