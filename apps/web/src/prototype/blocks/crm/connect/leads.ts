// PROTOTYPE ONLY. Where a lead and a contact meet. They stay two records that link to each other: the
// lead keeps its list and its signals, the contact its deals and conversations.
import { openWindow, told, type Ask } from "../actions";
import {
  addTo,
  commit,
  make,
  recordIn,
  recordsOf,
  stageOf,
  type Data,
  type Rec,
  type Ref,
  type Value,
} from "../model";
import { plainName } from "../naming";
import { readLine } from "../when";

/** Somebody another block knows: a lead, whoever replied, the guest of a meeting. */
export type Person = {
  name: string;
  /** The lead's own ref. Without one it is made of the name. */
  lead?: string | undefined;
  title?: string | undefined;
  company?: string | undefined;
  /** Where it comes from, by the id of the block. */
  from: "leads" | "outreach" | "booking";
};

const slug = (text: string) => plainName(text).replace(/\s+/g, "-");
export const leadRef = ({ lead, name }: Pick<Person, "lead" | "name">): string =>
  lead ?? `lead:${slug(name)}`;

/** The contact a lead became, by its link, or by its name at the same company. */
export function contactOf(data: Data, person: Person): Rec | undefined {
  const ref = leadRef(person);
  const named = plainName(person.name);
  const at = plainName(person.company ?? "");
  const all = recordsOf(data, "person");
  return (
    all.find((rec) => rec.links?.includes(ref)) ??
    all.find((rec) => {
      if (plainName(rec.name) !== named) return false;
      const company = recordIn(data, String(rec.values.company ?? ""))?.name;
      return !at || !company || plainName(company) === at;
    })
  );
}
export const companyNamed = (data: Data, name = ""): Rec | undefined => {
  const plain = plainName(name);
  return plain
    ? recordsOf(data, "company").find((rec) => plainName(rec.name) === plain)
    : undefined;
};
export const openDealOf = (data: Data, contact: Rec): Rec | undefined =>
  recordsOf(data, "deal").find(
    (deal) =>
      !stageOf(data, deal.values.stage)?.end &&
      ((Array.isArray(deal.values.contacts) && deal.values.contacts.includes(contact.ref)) ||
        (!!contact.values.company && deal.values.company === contact.values.company)),
  );

/** What the window starts from travels as a question like any other. */
export const askFor = (person: Person): Ask => ({
  name: person.name,
  values: {
    lead: leadRef(person),
    title: person.title,
    company: person.company,
    from: person.from,
  },
});
export const addLead = (person: Person): void => openWindow("lead", askFor(person));

/** Several at once, without a deal, because each deal is about something of its own. */
export const addLeads = (leads: Person[]): void => {
  const [one] = leads;
  if (one && leads.length === 1) addLead(one);
  else if (one) openWindow("leads", { leads });
};
export function moveLeads(leads: Person[], owner: Value): void {
  const id = commit(`Added ${String(leads.length)} contacts`, (change) => {
    // A company that comes with two of them is made once.
    const made = new Map<string, Ref>();
    for (const lead of leads) {
      const source = FROM[lead.from];
      const { company = "" } = lead;
      const at =
        companyNamed(change.data, company)?.ref ??
        made.get(plainName(company)) ??
        (company
          ? make(change, { kind: "company", name: company, values: { owner, source } })
          : undefined);
      if (at) made.set(plainName(company), at);
      const ref = make(change, {
        kind: "person",
        name: lead.name,
        links: [leadRef(lead)],
        values: {
          owner,
          source,
          ...(lead.title ? { title: lead.title } : {}),
          ...(at ? { company: at } : {}),
        },
      });
      change.log({ ref, what: "block", text: `brought the lead over from ${source}` });
    }
  });
  told(`${String(leads.length)} leads are in the CRM`, id);
}

const FROM = { leads: "Leads", outreach: "Outreach", booking: "Booking" } as const;

/** One step for everything the window made, so one undo. */
export function moveLead({
  lead,
  from,
  contact,
  name,
  values,
  company,
  deal,
}: {
  lead: string;
  from: Person["from"];
  /** The contact who is there already. */
  contact?: Ref | undefined;
  name: string;
  values: Record<string, Value>;
  /** A ref, or the name of a new one. */
  company?: string | undefined;
  deal?: { name: string; values: Record<string, Value>; step: string } | undefined;
}): void {
  const source = FROM[from];
  const id = commit(`Added ${name}`, (change) => {
    const known = !company || company.startsWith("company:");
    const at = known
      ? company
      : make(change, { kind: "company", name: company, values: { source } });
    let ref = contact;
    if (ref) {
      const rec = change.all("records")[ref];
      if (rec)
        change.set("records", ref, {
          ...rec,
          links: [...new Set([...(rec.links ?? []), lead])],
        });
    } else
      ref = make(change, {
        kind: "person",
        name,
        links: [lead],
        values: { ...values, source, ...(at ? { company: at } : {}) },
      });
    change.log({ ref, what: "block", text: `brought the lead over from ${source}` });
    if (!deal) return;
    const made = make(change, {
      kind: "deal",
      name: deal.name,
      values: { ...deal.values, source, contacts: [ref], ...(at ? { company: at } : {}) },
    });
    const { title, due } = readLine(deal.step);
    if (title) addTo(change, { title, due, about: [made] });
  });
  told(deal ? `${name} is in the CRM, with a deal` : `${name} is in the CRM`, id);
}
