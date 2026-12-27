// PROTOTYPE ONLY. What is asked for a new deal, wherever it is made: the line in a column and the
// window share it, so what was begun in one can be finished in the other.
import { useState } from "react";

import type { Ask } from "./actions";
import { openDeals } from "./derive";
import { createDeal, MY_ID, recordIn, useCrm, type Data, type Rec, type Value } from "./model";
import { readLine } from "./when";

export type DealDraft = {
  /** A ref, or the name of one that is made with the deal. */
  company?: string | undefined;
  contacts: string[];
  about: string;
  step: string;
  /** Stage, value, owner and expected close. */
  values: Record<string, Value>;
};

export const isRef = (who: string): boolean => /^(company|person):/.test(who);
export const nameIn = (data: Data, who: string | undefined): string =>
  who ? (isRef(who) ? (recordIn(data, who)?.name ?? "") : who) : "";

export function useNewDeal(ask: Ask) {
  const data = useCrm();
  const { company, contacts, ...values } = ask.values ?? {};
  const [draft, setDraft] = useState<DealDraft>({
    company: typeof company === "string" ? company : undefined,
    contacts: Array.isArray(contacts) ? contacts : [],
    about: ask.name ?? "",
    step: ask.line ?? "",
    values: {
      owner: MY_ID,
      stage: data.config.all.stages[0]?.id,
      ...values,
    },
  });
  const change = (patch: Partial<DealDraft>) => setDraft((now) => ({ ...now, ...patch }));
  const who = nameIn(data, draft.company) || nameIn(data, draft.contacts[0]);
  /** Deals that are open there already. */
  const twins: Rec[] = [
    ...new Map(
      [draft.company, ...draft.contacts]
        .filter((one): one is string => one !== undefined && isRef(one))
        .flatMap((ref) => openDeals(data, ref))
        .map((deal) => [deal.ref, deal]),
    ).values(),
  ];
  const save = () => {
    const about = draft.about.trim();
    const { title, due } = readLine(draft.step);
    return createDeal({
      name: [who, about].filter(Boolean).join(", "),
      company: draft.company,
      contacts: draft.contacts,
      values: Object.fromEntries(
        Object.entries(draft.values).filter(([, value]) => value !== null && value !== undefined),
      ),
      ...(title ? { step: { title, ...(due ? { due } : {}) } } : {}),
    });
  };
  return { data, draft, change, who, twins, save };
}
