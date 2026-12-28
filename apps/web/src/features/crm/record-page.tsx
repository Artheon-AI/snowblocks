import { useEffect } from "react";

import { Centred } from "@/components/centred";
import { Button } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import type { RecordKind } from "@/lib/place";
import type { Query } from "@/sync/records/types";
import { useFields, useOf } from "@/sync/records/use-records";
import { Details } from "./details";
import { Head } from "./head";
import { recordKinds } from "./kinds";
import { Stepper } from "./stepper";

/** The page of a contact or a company. */
export function RecordPage({
  kind,
  id,
  trail,
}: {
  kind: RecordKind;
  id: string;
  /** The list from which somebody opened it, in this tab. */
  trail: Query | undefined;
}) {
  const { records } = useSource();
  const { fields, failed } = useFields(records, kind);
  const state = useOf(records, id, () => {
    const record = records.get(id);
    return record && (record.trashed_at ? "trashed" : "here");
  });
  // Whoever goes to another page while they type leaves the field.
  useEffect(() => () => records.finish(id), [records, id]);
  const what = recordKinds[kind].one.toLowerCase();
  if (state === "trashed")
    return (
      <Centred>
        <h2 className="type-title text-lg">This {what} is in the trash</h2>
      </Centred>
    );
  if (!fields && failed)
    return (
      <Centred role="alert">
        <h2 className="type-title text-lg">Could not load this {what}</h2>
        <Button variant="outline" className="max-sm:h-11" onClick={() => void records.learn(kind)}>
          Retry
        </Button>
      </Centred>
    );
  if (!state || !fields)
    return (
      <p role="status" className="p-(--space-4) text-text-3">
        Loading…
      </p>
    );
  return (
    <div className="page-scroll min-h-0 flex-1 overflow-y-auto">
      <div className="border-b border-hair px-(--space-4) py-(--space-4) sm:px-(--space-6) sm:py-(--space-5)">
        <Head {...{ kind, id }} stepper={trail && <Stepper {...{ kind, id, trail }} />} />
      </div>
      <div className="max-w-3xl px-(--space-4) pt-(--space-4) pb-(--space-10) sm:px-(--space-6)">
        <Details key={id} {...{ kind, id, fields }} />
      </div>
    </div>
  );
}
