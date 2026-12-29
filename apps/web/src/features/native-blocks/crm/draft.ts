import type { RecordKind } from "@/lib/place";
import type { Adding, RecordData, SimilarTo } from "@/sync/records/types";
import { contacts } from "./contacts";
import { readLine } from "./naming";

/** What somebody said about a new contact or a new company. */
export type Draft = {
  /** The first line: a name, or the address of a contact or the website of a company. */
  who: string;
  email: string;
  phone: string;
  /** The ID of the company. Undefined until they choose one, and empty for none. */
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
/**
 * What a new one starts with where a table is filtered, so that it stays in it. `values` are the
 * values that a filter names alone, by their field.
 */
export function draftFor(kind: RecordKind, values: Record<string, string>): Partial<Draft> {
  const { owner, companies, emails, phones, domains: _, ...rest } = values;
  const known = owner === undefined ? {} : { owner };
  if (kind === "contact") {
    // It has the status of its company.
    const { status: _, ...also } = rest;
    return {
      ...{ ...known, also },
      ...(companies && { company: companies }),
      ...(emails && { email: emails }),
      ...(phones && { phone: phones }),
    };
  }
  const { status, industry, location, website, ...also } = rest;
  const own = Object.entries({ status, industry, location, website }).filter(([, one]) => one);
  return { ...known, ...Object.fromEntries(own), also };
}
/** The company that the server finds for the address, or would add. */
export type Known = NonNullable<SimilarTo["links_to"]>;

/** What the first line says, or else the field with the address. */
export function readDraft(kind: RecordKind, { who, email, website }: Draft) {
  if (kind === "contact") return readLine(kind, who) ?? readLine(kind, email);
  // Some are called like their website, and say it in both.
  return who.trim() && website.trim() ? { name: who.trim() } : readLine(kind, who || website);
}

/** The fields of the new record, as far as somebody said them. */
export function asked(kind: RecordKind, draft: Draft): Record<string, unknown> {
  const read = readDraft(kind, draft);
  const all: Record<string, unknown> = { ...draft.also };
  const put = (field: string, value: string | undefined) => {
    if (value?.trim()) all[field] = value.trim();
  };
  if (draft.owner !== undefined) all["owner"] = draft.owner || null;
  if (kind === "company") {
    put("name", read?.name);
    put("website", draft.website.trim() || read?.website);
    for (const field of ["status", "industry", "location"] as const) put(field, draft[field]);
    return all;
  }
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
}
const linkTo = (id: string, { title }: Draft) => ({
  id,
  ...(title.trim() && { job_title: title.trim() }),
});

/**
 * What to save. The server finds the company of an address by itself. Only with a job title the
 * page has to say which one it is, and adds one that is not there yet in the same save.
 */
export function saving(
  kind: RecordKind,
  draft: Draft,
  known: Known | undefined,
  id: string,
  companyId: string,
): Adding[] {
  const add = asked(kind, draft);
  if (kind === "company" || draft.company !== undefined || !known || !draft.title.trim())
    return [{ kind, id, add }];
  const own = { kind, id, add: { ...add, companies: [linkTo(known.id ?? companyId, draft)] } };
  if (known.id) return [own];
  return [{ kind: "company", id: companyId, add: { website: known.domain } }, own];
}
