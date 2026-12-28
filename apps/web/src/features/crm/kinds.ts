import type { Place, RecordKind } from "@/lib/place";
import type { Kind } from "@/sync/records/types";
import { companies } from "./companies";
import { contacts } from "./contacts";

/** The kinds of records that the CRM has. */
export const kinds: Kind[] = [contacts, companies];

/**
 * What people call them, and the page with all of them. In the trash `below` says more than the
 * name, and `stays` what does not go with one that is erased.
 */
export const recordKinds = {
  contact: {
    ...{ one: "Contact", many: "Contacts", page: "crm-contacts" },
    ...{ below: "emails", stays: undefined },
  },
  company: {
    ...{ one: "Company", many: "Companies", page: "crm-companies" },
    ...{ below: "domains", stays: "Its contacts stay." },
  },
} as const satisfies Record<
  RecordKind,
  { one: string; many: string; page: Place; below: string; stays: string | undefined }
>;
