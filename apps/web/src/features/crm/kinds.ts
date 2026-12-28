import type { RecordKind } from "@/lib/place";
import type { Kind } from "@/sync/records/types";
import { companies } from "./companies";
import { contacts } from "./contacts";

/** The kinds of records that the CRM has. */
export const kinds: Kind[] = [contacts, companies];

/** What people call them, and the page with all of them if there is one. */
export const recordKinds: Record<RecordKind, { one: string; many: string; page?: "crm-contacts" }> =
  {
    contact: { one: "Contact", many: "Contacts", page: "crm-contacts" },
    company: { one: "Company", many: "Companies" },
  };
