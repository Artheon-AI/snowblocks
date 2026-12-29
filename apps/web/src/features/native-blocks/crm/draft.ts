import type { RecordKind } from "@/lib/place";
import { leadsTo } from "@/sync/records/newcomers";
import type { Adding, RecordData, SimilarTo } from "@/sync/records/types";
import { companies } from "./companies";
import { contacts } from "./contacts";
import { readCompany, readContact, type Read } from "./naming";

/** What somebody said about a new record, of whatever kind. */
export type Draft = {
  /** The first line: a name, or the address of a contact or the website of a company. */
  who: string;
  email: string;
  phone: string;
  /** The ID of the company, or a new one. Undefined until they choose one, and empty for none. */
  company: string | undefined;
  title: string;
  website: string;
  status: string;
  /** Undefined is whoever adds it, and empty nobody. */
  owner: string | undefined;
  industry: string;
  location: string;
  /** What else it starts with, such as what the filters of the table ask for. */
  also: Record<string, unknown>;
};
export const empty: Draft = {
  ...{ who: "", email: "", phone: "", company: undefined, title: "", website: "" },
  ...{ status: "", owner: undefined, industry: "", location: "", also: {} },
};
/** The company that the server finds for the address, or would add. */
export type Known = NonNullable<SimilarTo["links_to"]>;

/** How a draft becomes a record of a kind. */
type Making = {
  /** What it starts with, from the values that the filters of a table name alone. */
  start: (values: Record<string, string>) => Partial<Draft>;
  /** What the first line says, or else the field with the address. */
  read: (draft: Draft) => Read | undefined;
  /** The fields of the new record beside those that every kind has. */
  fields: (draft: Draft, read: Read | undefined) => Record<string, unknown>;
  /** What is saved with it, when that is more than the record itself. */
  saving?: (draft: Draft, own: Adding, known: Known, id: string) => Adding[] | undefined;
};
const filled = (all: Record<string, string | undefined>) =>
  Object.fromEntries(
    Object.entries(all).flatMap(([key, one]) => (one?.trim() ? [[key, one.trim()]] : [])),
  );

const making: Record<RecordKind, Making> = {
  company: {
    start(values) {
      const { status, industry, location, website, domains: _, ...also } = values;
      return { ...filled({ status, industry, location, website }), also };
    },
    // Some are called like their website, and say it in both.
    read: ({ who, website }) =>
      who.trim() && website.trim() ? { name: who.trim() } : readCompany(who || website),
    fields: ({ website, status, industry, location }, read) =>
      filled({
        name: read?.name,
        website: website.trim() || read?.website,
        ...{ status, industry, location },
      }),
  },
  contact: {
    start(values) {
      // It has the status of its company.
      const { companies, emails, phones, status: _, ...also } = values;
      return { ...filled({ company: companies, email: emails, phone: phones }), also };
    },
    read: ({ who, email }) => readContact(who) ?? readContact(email),
    fields(draft, read) {
      const all: Record<string, unknown> = {};
      if (read?.name)
        for (const { field, want } of contacts.columns!["name"]!.edit({} as RecordData, read.name))
          all[field] = want;
      // What was typed in its own field is the main one.
      const [first, second] = [draft.email.trim(), read?.email ?? ""].filter(Boolean);
      // Letter case makes no other address.
      const isOther = second?.toLowerCase() !== first?.toLowerCase();
      if (first) all["emails"] = [first, ...(second && isOther ? [second] : [])];
      if (draft.phone.trim()) all["phones"] = [draft.phone.trim()];
      if (draft.company !== undefined)
        all["companies"] = draft.company ? [linkTo(draft.company, draft)] : [];
      return all;
    },
    /**
     * The server finds the company of an address by itself. Only with a job title the page has to
     * say which one it is, and adds one that is not there yet in the same save.
     */
    saving(draft, { add, ...own }, known, id) {
      if (draft.company !== undefined || !draft.title.trim()) return undefined;
      const contact = { ...own, add: { ...add, companies: [linkTo(known.id ?? id, draft)] } };
      const company = { kind: companies.name, id, add: { website: known.domain } };
      return known.id ? [contact] : [company, contact];
    },
  },
};
const linkTo = (id: string, { title }: Draft) => ({
  ...leadsTo(id),
  ...(title.trim() && { job_title: title.trim() }),
});

/**
 * What a new one starts with where a table is filtered, so that it stays in it. `values` are the
 * values that a filter names alone, by their field.
 */
export function draftFor(
  kind: RecordKind,
  { owner, ...values }: Record<string, string>,
): Partial<Draft> {
  return { ...(owner !== undefined && { owner }), ...making[kind].start(values) };
}
/** What the first line says, or else the field with the address. */
export const readDraft = (kind: RecordKind, draft: Draft) => making[kind].read(draft);

/** The fields of the new record, as far as somebody said them. */
export function asked(kind: RecordKind, draft: Draft): Record<string, unknown> {
  return {
    ...draft.also,
    ...(draft.owner !== undefined && { owner: draft.owner || null }),
    ...making[kind].fields(draft, readDraft(kind, draft)),
  };
}
/** What to save, with a company that is not there yet under `companyId`. */
export function saving(
  kind: RecordKind,
  draft: Draft,
  known: Known | undefined,
  id: string,
  companyId: string,
): Adding[] {
  const own = { kind, id, add: asked(kind, draft) };
  return (known && making[kind].saving?.(draft, own, known, companyId)) ?? [own];
}
