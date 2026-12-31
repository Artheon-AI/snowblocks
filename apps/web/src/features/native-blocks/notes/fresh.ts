import type { RecordKind } from "@/lib/place";
import { textsOf } from "@/sync/records/columns";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Named } from "@/sync/records/types";

/** The note that somebody just began. It opens with the cursor in its title. */
let fresh: string | undefined;
/** Whether they just began this one. Whoever asks a moment later hears no. */
export function isFresh(id: string) {
  if (fresh !== id) return false;
  queueMicrotask(() => (fresh = undefined));
  return true;
}

/** Where a record says its company, which a note about it is about as well. */
const companyIn: Record<RecordKind, string | undefined> = {
  company: undefined,
  contact: "main_company",
  deal: "company",
};
/** Begin a note about a record, and about the company of a deal or a contact. */
export function startNote(records: RecordsOfPage, { kind, id }: Named) {
  const [record, field] = [records.seen(id), companyIn[kind as RecordKind]];
  const [company] = record && field ? textsOf(record, field) : [];
  const isThere = company && !records.isMissing(company) && !records.get(company)?.trashed_at;
  beginNote(records, id, [{ kind, id }, ...(isThere ? [{ kind: "company", id: company }] : [])]);
}
/** Begin one on the page `on`, about these. It opens there with the cursor in its title. */
export function beginNote(records: RecordsOfPage, on: string, about: Named[]) {
  return (fresh = records.writing.start("note", on, { about }));
}
