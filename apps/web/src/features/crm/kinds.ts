import type { Place, RecordKind } from "@/lib/place";
import type { Kind } from "@/sync/records/types";
import { companies } from "./companies";
import { contacts } from "./contacts";

/** The kinds of records that the CRM has. */
export const kinds: Kind[] = [contacts, companies];

/** What people call them, and the page with all of them. */
export const recordKinds = {
  contact: { one: "Contact", many: "Contacts", page: "crm-contacts" },
  company: { one: "Company", many: "Companies", page: "crm-companies" },
} as const satisfies Record<RecordKind, { one: string; many: string; page: Place }>;
