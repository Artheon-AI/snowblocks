import type { ReactNode } from "react";

import { useLooks } from "@/features/records/record-mark";
import { textOf } from "@/sync/records/columns";
import type { ChangedField } from "@/sync/records/types";

const Name = ({ children }: { children: ReactNode }) => (
  <span className="wrap-anywhere text-foreground">{children}</span>
);

/** What a change did to a field of the team, such as "renamed the field Tier of companies to Size". */
export function SaidOfField({ change }: { change: ChangedField }) {
  const looks = useLooks();
  const { kind, name, what, fields } = change;
  const many = looks(kind)?.many.toLowerCase() ?? "records";
  const renamed = fields.find(({ field }) => field === "name");
  if (what === "edited" && renamed)
    return (
      <>
        renamed the field <Name>{textOf(renamed.before)}</Name> of {many} to{" "}
        <Name>{textOf(renamed.after)}</Name>
      </>
    );
  const it = (
    <>
      the field <Name>{name}</Name> of {many}
    </>
  );
  switch (what) {
    case "added":
      return <>added {it}</>;
    case "removed":
      return <>deleted {it}</>;
    case "restored":
      return <>brought {it} back</>;
    case "erased":
      return <>erased {it} for good</>;
    default:
      return <>changed {it}</>;
  }
}
