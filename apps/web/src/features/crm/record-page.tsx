import { Tabs } from "@base-ui/react/tabs";
import { useEffect } from "react";

import { Centred } from "@/components/centred";
import { Button } from "@/components/ui/button";
import { Activity } from "@/features/records/activity";
import { useSource } from "@/features/records/source";
import { useOnePart } from "@/lib/narrow";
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
  const isNarrow = useOnePart();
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
  const head = <Head {...{ kind, id }} stepper={trail && <Stepper {...{ kind, id, trail }} />} />;
  const details = <Details key={id} {...{ kind, id, fields }} />;
  const activity = <Activity key={id} about={{ kind, id }} empty="Nothing happened here yet." />;
  if (isNarrow)
    return (
      <div className="page-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="px-(--space-4) pt-(--space-4) pb-(--space-2) sm:px-(--space-6)">{head}</div>
        {/* What somebody looks up on the way stands first. */}
        <Tabs.Root key={id} defaultValue="details">
          <Tabs.List
            aria-label={`Parts of this ${what}`}
            className="sticky top-0 z-10 flex h-11 gap-(--space-4) border-b border-hair bg-panel px-(--space-4) sm:px-(--space-6)"
          >
            {["Details", "Activity"].map((name) => (
              <Tabs.Tab
                key={name}
                value={name.toLowerCase()}
                className="relative flex min-w-11 items-center justify-center text-text-2 -outline-offset-2 after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 hover:text-foreground data-active:font-medium data-active:text-foreground data-active:after:bg-foreground"
              >
                {name}
              </Tabs.Tab>
            ))}
          </Tabs.List>
          <Tabs.Panel value="details" className="px-(--space-4) py-(--space-4) sm:px-(--space-6)">
            {details}
          </Tabs.Panel>
          <Tabs.Panel value="activity" className="px-(--space-4) py-(--space-4) sm:px-(--space-6)">
            {activity}
          </Tabs.Panel>
        </Tabs.Root>
      </div>
    );
  return (
    <div className="flex min-h-0 flex-1">
      <div className="page-scroll min-w-0 flex-1 overflow-y-auto">
        <div className="border-b border-hair px-(--space-6) py-(--space-5)">{head}</div>
        <section
          aria-label="Activity"
          className="flex max-w-3xl flex-col gap-(--space-3) px-(--space-6) pt-(--space-4) pb-(--space-10)"
        >
          <h3 className="flex h-6 items-center font-semibold">Activity</h3>
          {activity}
        </section>
      </div>
      <aside className="page-scroll w-80 shrink-0 overflow-y-auto border-l border-hair p-(--space-5) pr-(--space-4) max-lg:w-72 max-lg:px-(--space-4)">
        {details}
      </aside>
    </div>
  );
}
