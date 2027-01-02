import type { ReactNode } from "react";

import type { ChangedOption } from "@/sync/records/types";
import { colourNames } from "@/features/records/option-colour";
import { deals, wordsOf } from "./why";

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
 * What a change did to a stage or a reason, such as "renamed the stage Meeting to Demo". The
 * command line says it in the same words, but calls a colour what it takes for one. `records` are
 * the deals that went with it.
 */
export function sayOption({ list, name, what, fields, to }: ChangedOption, records: number) {
  const { one } = wordsOf(list);
  const it = (
    <>
      the {one} <Said>{name}</Said>
    </>
  );
  const other = records > 0 && to && <Said>{to.name}</Said>;
  if (what === "added") return <>added {it}</>;
  if (what === "removed")
    return (
      <>
        removed {it}
        {other &&
          (one === "stage" ? (
            <>
              {" "}
              and moved its {deals(records)} to {other}
            </>
          ) : (
            <>
              {" "}
              and gave its {deals(records)} {other}
            </>
          ))}
      </>
    );
  if (what === "restored")
    return (
      <>
        brought {it} back
        {other && (
          <>
            , with {deals(records)} from {other}
          </>
        )}
      </>
    );
  const [only, ...more] = fields;
  if (only && !more.length && only.field === "name")
    return (
      <>
        renamed the {one} <Said>{valueOf("name", only.before)}</Said> to{" "}
        <Said>{valueOf("name", only.after)}</Said>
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
