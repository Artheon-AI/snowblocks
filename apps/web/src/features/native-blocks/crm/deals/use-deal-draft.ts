import { useMemo, useState } from "react";

import { useSource } from "@/features/records/source";
import { newName } from "@/sync/records/newcomers";
import { useFields, useShown } from "@/sync/records/use-records";
import { empty, type Draft } from "@/features/native-blocks/crm/making";
import { companyOf, nameOfWhom } from "./deal-draft";

/**
 * What somebody says about a new deal. The form in a column and the window share it, so what was
 * begun in one can be finished in the other.
 */
export function useDealDraft(start: Partial<Draft> | undefined) {
  const { records } = useSource();
  const { fields } = useFields(records, "deal");
  // The company of a contact is one of their fields.
  useFields(records, "contact");
  const [draft, setDraft] = useState<Draft>({ ...empty, ...start });
  const change = (patch: Partial<Draft>) => setDraft((now) => ({ ...now, ...patch }));
  const who = [draft.company ?? "", ...draft.contacts].filter(
    (id) => id && newName(id) === undefined,
  );
  const ids = who.join(" ");
  useShown(
    records,
    useMemo(() => (ids ? ids.split(" ") : []), [ids]),
  );
  return {
    ...{ draft, change, fields, setDraft },
    typeOf: (name: string) => fields?.find(({ field }) => field === name),
    /** Whom it is named after. */
    called: nameOfWhom(draft, records),
    /** These contacts instead. The first one brings their company along. */
    withContacts: (contacts: string[], { company }: Pick<Draft, "company"> = draft) => ({
      contacts,
      company: company || (contacts[0] ? companyOf(records, contacts[0]) : undefined),
    }),
  };
}
