import { readMoney, typeMoney } from "@/lib/amounts";
import { isOffered, valueFrom } from "@/sync/records/columns";
import { chosen, leadsTo, newName } from "@/sync/records/newcomers";
import type { RecordsOfPage } from "@/sync/records/records";
import type { RecordKind } from "@/lib/place";
import type { Field, Option } from "@/sync/records/types";
import type { Around, Draft, Making } from "@/features/native-blocks/crm/making";
import { readCompany, readContact } from "@/features/native-blocks/crm/naming";

const optionsIn = (fields: Field[] | undefined, name: string): Option[] => {
  const field = fields?.find((one) => one.field === name);
  return field?.type === "choice" ? field.options : [];
};
/** The stage of a draft. Whoever named none begins in the first one. */
export function stageOf({ stage }: Pick<Draft, "stage">, fields: Field[] | undefined) {
  const all = optionsIn(fields, "stage");
  return all.find(({ id }) => id === stage) ?? all.find((one) => isOffered(one) && !one.means);
}

/** Whom a deal is named after: its company, or else its first contact. */
export function nameOfWhom(
  { company, contacts: [contact = ""] }: Pick<Draft, "company" | "contacts">,
  { called }: Pick<Around, "called">,
) {
  const [who, read] = company ? [company, readCompany] : [contact, readContact];
  const typed = newName(who);
  if (typed === undefined) return who ? called(who) : undefined;
  // Somebody can be new by their address or their website.
  return read(typed)?.name || typed;
}
export const isWithSomebody = ({ company, contacts }: Pick<Draft, "company" | "contacts">) =>
  !!company || contacts.length > 0;

/** An amount as it is saved, in the currency of the workspace if it says none. */
const amount = (text: string, fields: Field[] | undefined) => {
  const is = fields?.find(({ field }) => field === "value");
  return is ? valueFrom(is, text) : text.trim() || null;
};

/** What only a deal says that has ended, so that a filter by it makes no open one. */
const ofEnds = ["lost_because", "closed", "name", "value"];

/** How somebody adds a deal: with whom it is, what it is about, and how it stands. */
export const dealMaking: Making = {
  start({ stage = "", company, contacts, ...values }, { fields }) {
    const means = optionsIn(fields("deal"), "stage").find(({ id }) => id === stage)?.means;
    // What a link says has a dot in its name, and stands at nobody here.
    const also = Object.entries(values).filter(
      ([field]) => !ofEnds.includes(field) && !field.includes("."),
    );
    return {
      // Nobody ends a deal by looking at those that did.
      ...(stage && !means && { stage }),
      ...(company && { company }),
      ...(contacts && { contacts: [contacts] }),
      also: Object.fromEntries(also),
    };
  },
  named: (about) => ({ about }),
  read(draft, around) {
    if (!isWithSomebody(draft)) return undefined;
    const parts = [nameOfWhom(draft, around), draft.about.trim()];
    return { name: parts.filter(Boolean).join(", ") };
  },
  fields(draft, read, { fields }) {
    const all = fields("deal");
    const stage = stageOf(draft, all);
    const isLost = stage?.means === "lost";
    const said: Record<string, string> = {
      // Without more to say the instance calls it like whom it is with.
      ...(draft.about.trim() && { name: read?.name ?? draft.about }),
      stage: draft.stage,
      ...(stage?.means ? { closed: draft.closed } : { expected_close: draft.expected_close }),
      ...(isLost && {
        ...{ lost_because: draft.lost_because, lost_note: draft.lost_note },
        try_again_on: draft.try_again_on,
      }),
    };
    const value = amount(draft.value, all);
    return {
      ...Object.fromEntries(
        Object.entries(said).flatMap(([field, one]) =>
          one.trim() ? [[field, chosen(one.trim())]] : [],
        ),
      ),
      ...(draft.company && { company: leadsTo(draft.company) }),
      ...(draft.contacts.length && { contacts: draft.contacts.map(leadsTo) }),
      ...(value !== null && { value }),
    };
  },
};

/** An amount that somebody typed, with the currency that stands beside it. */
export function amountOf(text: string, chosen: string | undefined, currencies: string[]) {
  const read = text.trim() ? readMoney(text) : undefined;
  const money = typeof read === "string" ? undefined : read;
  const currency = money?.currency ?? chosen ?? currencies[0] ?? "";
  const isKnown = currencies.includes(currency);
  const value = money && { ...money, currency };
  return {
    currency,
    /** Nothing while nothing is typed, or once it cannot be an amount here. */
    money: isKnown ? value : undefined,
    /** Why it is none. */
    refused: typeof read === "string" ? read : value && !isKnown ? value : undefined,
    /** The text that the draft keeps. What cannot be read stays as it was typed. */
    text: value ? typeMoney(value) : text.trim(),
  };
}

/** The company at which a contact works, unless that is in the trash or they are not there yet. */
export function companyOf(records: RecordsOfPage, contact: string) {
  if (newName(contact) !== undefined || !records.fields("contact")) return undefined;
  const { text } = records.cell({ kind: "contact", id: contact, column: "main_company" });
  return text && !records.get(text)?.trashed_at && !records.isMissing(text) ? text : undefined;
}
/** What a new deal starts with on the page of this record. */
const starts: Record<RecordKind, (records: RecordsOfPage, id: string) => Partial<Draft>> = {
  company: (_, company) => ({ company }),
  contact: (records, id) => ({ contacts: [id], company: companyOf(records, id) }),
  deal: () => ({}),
};
export const withRecord = (records: RecordsOfPage, kind: RecordKind, id: string) =>
  starts[kind](records, id);

/** What somebody typed in the form on a board, to change it and send it again. */
export type Typed = { draft: Draft; value: string; currency: string | undefined };
/** The same with what they wrote about whom and did not choose yet. */
export type TypedDeal = Typed & { text: string };
