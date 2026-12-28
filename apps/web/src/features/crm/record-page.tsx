import { useEffect, useRef } from "react";

import { Centred } from "@/components/centred";
import { Button } from "@/components/ui/button";
import { Activity } from "@/features/records/activity";
import { Fixed, useSource } from "@/features/records/source";
import { useOnePart } from "@/lib/narrow";
import type { RecordKind } from "@/lib/place";
import type { Query } from "@/sync/records/types";
import { useFields, useOf } from "@/sync/records/use-records";
import { companyIn, CompanyContacts, ContactCount } from "./company-contacts";
import { Details } from "./details";
import { Head } from "./head";
import { InTheTrash } from "./in-the-trash";
import { recordKinds } from "./kinds";
import { Parts } from "./parts";
import { Stepper } from "./stepper";

type About = {
  kind: RecordKind;
  id: string;
  /** The list from which somebody opened it, in this tab. */
  trail: Query | undefined;
  /** Opens the window for a new contact of a company, and says the ID once it is saved. */
  add: ((company: string, added: (id: string) => void) => void) | undefined;
  /** Leads away once somebody erased it here. */
  erased: () => void;
};

/** The page of a contact or a company. One in the trash can be read there, and brought back. */
export function RecordPage(about: About) {
  const { kind, id, erased } = about;
  const { records } = useSource();
  const trashedAt = useOf(records, id, () => records.get(id)?.trashed_at ?? undefined);
  const page = useRef<HTMLDivElement>(null);
  // The button that had the keyboard is gone.
  useEffect(() => {
    if (!trashedAt && document.activeElement === document.body)
      page.current?.focus({ preventScroll: true });
  }, [trashedAt]);
  return (
    <div ref={page} tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
      {trashedAt && <InTheTrash {...{ kind, id, trashedAt, erased }} />}
      <Fixed when={!!trashedAt}>
        <Page {...about} />
      </Fixed>
    </div>
  );
}
function Page({ kind, id, trail, add: adds }: About) {
  const { records, canEdit } = useSource();
  const add = canEdit ? adds : undefined;
  const isNarrow = useOnePart();
  const { fields, failed } = useFields(records, kind);
  const isRead = useOf(records, id, () => !!records.get(id));
  // Whoever goes to another page while they type leaves the field.
  useEffect(() => () => records.finish(id), [records, id]);
  const what = recordKinds[kind].one.toLowerCase();
  if (!fields && failed)
    return (
      <Centred role="alert">
        <h2 className="type-title text-lg">Could not load this {what}</h2>
        <Button variant="outline" className="max-sm:h-11" onClick={() => void records.learn(kind)}>
          Retry
        </Button>
      </Centred>
    );
  if (!isRead || !fields)
    return (
      <p role="status" className="p-(--space-4) text-text-3">
        Loading…
      </p>
    );
  const head = (
    <Head
      {...{ kind, id }}
      stepper={trail?.kind === kind && <Stepper {...{ kind, id, trail }} />}
    />
  );
  const details = <Details key={id} {...{ kind, id, fields }} />;
  const activity = <Activity key={id} about={{ kind, id }} empty="Nothing happened here yet." />;
  const contacts = kind === "company" && {
    name: "Contacts",
    count: <ContactCount company={id} />,
    shows: <CompanyContacts company={id} add={add && ((added) => add(id, added))} />,
  };
  // Whoever comes back from one of its contacts goes on in the list.
  const isBack = kind === "company" && companyIn(trail) === id;
  const tabs = { label: `Parts of this ${what}` };
  if (isNarrow)
    return (
      <div className="page-scroll min-h-0 flex-1 overflow-y-auto">
        <div className="px-(--space-4) pt-(--space-4) pb-(--space-2) sm:px-(--space-6)">{head}</div>
        <Parts
          key={id}
          {...tabs}
          // What somebody looks up on the way stands first.
          parts={[
            { name: "Details", shows: details },
            { name: "Activity", shows: activity },
            ...(contacts ? [contacts] : []),
          ]}
          start={isBack ? "Contacts" : "Details"}
          className="px-(--space-4) sm:px-(--space-6)"
        />
      </div>
    );
  return (
    <div className="flex min-h-0 flex-1">
      <div className="page-scroll min-w-0 flex-1 overflow-y-auto">
        <div className="border-b border-hair px-(--space-6) py-(--space-5)">{head}</div>
        {contacts ? (
          <Parts
            key={id}
            {...tabs}
            parts={[{ name: "Activity", shows: activity }, contacts]}
            start={isBack ? "Contacts" : "Activity"}
            className="px-(--space-6) *:max-w-3xl"
          />
        ) : (
          <section
            aria-label="Activity"
            className="flex max-w-3xl flex-col gap-(--space-3) px-(--space-6) pt-(--space-4) pb-(--space-10)"
          >
            <h3 className="flex h-6 items-center font-semibold">Activity</h3>
            {activity}
          </section>
        )}
      </div>
      <aside className="page-scroll w-80 shrink-0 overflow-y-auto border-l border-hair p-(--space-5) pr-(--space-4) max-lg:w-72 max-lg:px-(--space-4)">
        {details}
      </aside>
    </div>
  );
}
