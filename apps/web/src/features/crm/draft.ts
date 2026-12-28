import type { RecordKind } from "@/lib/place";
import type { Adding, RecordData, SimilarTo } from "@/sync/records/types";
import { contacts } from "./contacts";

/** What somebody typed about a new contact or a new company. */
export type Draft = {
  /** A name, or else the address of a contact or the website of a company. */
  who: string;
  email: string;
  phone: string;
  /** The ID of the company. Undefined until they choose one, and empty for none. */
  company: string | undefined;
  title: string;
  website: string;
  status: string;
  owner: string;
  industry: string;
  location: string;
};
export const empty: Draft = {
  ...{ who: "", email: "", phone: "", company: undefined, title: "", website: "" },
  ...{ status: "", owner: "", industry: "", location: "" },
};
/** The company that the server finds for the address, or would add. */
export type Known = NonNullable<SimilarTo["links_to"]>;

const isEmail = (text: string) => /^[^\s@]+@[^\s@]+$/.test(text);
const isWebsite = (text: string) =>
  /^(https?:\/\/)?[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)*\.\p{L}{2,}(\/\S*)?$/iu.test(text);

/** Whether the first line is the address or the website, and no name. */
export function isAddress(kind: RecordKind, { who, website }: Draft) {
  return kind === "contact" ? isEmail(who.trim()) : !website.trim() && isWebsite(who.trim());
}

/** The fields of the new record, as far as somebody said them. */
export function asked(kind: RecordKind, draft: Draft): Record<string, unknown> {
  const who = draft.who.trim();
  const byAddress = isAddress(kind, draft);
  const all: Record<string, unknown> = {};
  const put = (field: string, value: string) => {
    if (value.trim()) all[field] = value.trim();
  };
  if (kind === "company") {
    put(byAddress ? "website" : "name", who);
    for (const field of ["website", "status", "owner", "industry", "location"] as const)
      put(field, draft[field]);
    return all;
  }
  if (!byAddress)
    for (const { field, want } of contacts.columns!["name"]!.edit({} as RecordData, who))
      all[field] = want;
  const emails = [byAddress ? who : "", draft.email.trim()].filter(Boolean);
  if (emails.length) all["emails"] = emails;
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
 * window has to say which one it is, and adds one that is not there yet in the same save.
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
