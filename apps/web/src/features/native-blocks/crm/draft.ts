import type { RecordKind } from "@/lib/place";
import { chosen, leadsTo } from "@/sync/records/newcomers";
import type { Adding, RecordData } from "@/sync/records/types";
import { companies } from "./companies";
import { contacts } from "./contacts";
import { dealMaking } from "./deals/deal-draft";
import type { Around, Draft, Known, Making } from "./making";
import { readCompany, readContact } from "./naming";
import { besides } from "./own-values";

/** The kinds with a form of several fields. A task is one line, which `tasks/new-task.tsx` reads. */
type Added = RecordKind;

/** For whoever names no record that is there. */
const nothing: Around = { called: () => undefined, fields: () => undefined };

export const filled = (all: Record<string, string | undefined>) =>
  Object.fromEntries(
    Object.entries(all).flatMap(([key, one]) => (one?.trim() ? [[key, one.trim()]] : [])),
  );

const making: Record<Added, Making> = {
  company: {
    start(values) {
      const { status, industry, location, website, domains: _, ...also } = values;
      return { ...filled({ status, industry, location, website }), also };
    },
    named: (who) => ({ who }),
    // Some are called like their website, and say it in both.
    read: ({ who, website }) =>
      who.trim() && website.trim() ? { name: who.trim() } : readCompany(who || website),
    fields: ({ website, status, industry, location }, read) => ({
      ...filled({ name: read?.name, website: website.trim() || read?.website, location }),
      ...(status && { status: chosen(status) }),
      ...(industry && { industry: chosen(industry) }),
    }),
  },
  contact: {
    start(values) {
      // It has the status of its company.
      const { companies, emails, phones, status: _, ...also } = values;
      return { ...filled({ company: companies, email: emails, phone: phones }), also };
    },
    named: (who) => ({ who }),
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
  deal: dealMaking,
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
  kind: Added,
  { owner, ...values }: Record<string, string>,
  around = nothing,
): Partial<Draft> {
  return { ...(owner !== undefined && { owner }), ...making[kind].start(values, around) };
}
/** What a new one starts with for whoever typed only this. */
export const draftNamed = (kind: Added, text: string) => making[kind].named(text);
/** What it is called, as far as somebody said it. */
export const readDraft = (kind: Added, draft: Draft, around = nothing) =>
  making[kind].read(draft, around);

/** The fields of the new record, as far as somebody said them. */
export function asked(kind: Added, draft: Draft, around = nothing): Record<string, unknown> {
  return {
    ...besides(draft, around.fields(kind)),
    ...(draft.owner !== undefined && { owner: draft.owner || null }),
    ...making[kind].fields(draft, readDraft(kind, draft, around), around),
  };
}
/** What to save, with a company that is not there yet under `companyId`. */
export function saving(
  kind: Added,
  draft: Draft,
  known: Known | undefined,
  id: string,
  companyId: string,
  around = nothing,
): Adding[] {
  const own = { kind, id, add: asked(kind, draft, around) };
  return (known && making[kind].saving?.(draft, own, known, companyId)) ?? [own];
}
