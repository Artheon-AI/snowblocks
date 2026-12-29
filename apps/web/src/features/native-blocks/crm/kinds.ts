import { Building2, ContactRound, UserRound, Users, type LucideIcon } from "lucide-react";

import type { KindLook } from "@/features/records/record-mark";
import { recordPages, type RecordKind, type RecordsPlace } from "@/lib/place";
import type { Kind } from "@/sync/records/types";
import { companies } from "./companies";
import { contacts } from "./contacts";

/** What is the same for every record of a kind, and differs from one kind to the next. */
export type AboutKind = KindLook & {
  /** What its cells say, and which of them belong together. */
  cells: Kind;
  one: string;
  many: string;
  /** The page with all of them, and how it is found. */
  page: RecordsPlace;
  pageIcon: LucideIcon;
  description: string;
  /** What that page says while there are none. */
  nothing: string;
  /** What the first line of a new one takes, and an example of it. */
  first: string;
  example: string;
  /** The mark of one at the top of its page has more room, and maybe another shape. */
  large?: string;
  /** By what a search that found nothing else finds one. Without it that search leads nowhere here. */
  finds?: { by: string; icon: LucideIcon };
  /** Fields that stand in the details while they are empty too, so somebody sees what is missing. */
  shows: string[];
  /** What a link says that the record leans on, by its cell. It stands above all fields. */
  leads?: string[];
  /** What goes with one that is erased, and what does not. */
  goes: string;
  stays?: string;
};

/**
 * Every kind of record that the CRM has, in the order in which people see them. A new kind begins
 * here and in `recordPages`. The types then name each place that has something to say about it.
 */
export const recordKinds: Record<RecordKind, AboutKind> = {
  company: {
    ...{ cells: companies, one: "Company", many: "Companies", page: recordPages.company },
    ...{ icon: Building2, shape: "rounded-[22%] font-semibold", large: "rounded-xl" },
    pageIcon: Building2,
    description: "The companies your contacts work at.",
    nothing: "Add one by its name or its website.",
    ...{ first: "Name or website", example: "Fjellpost" },
    shows: ["status", "owner", "domains", "industry", "employees"],
    goes: "It goes from everywhere, with its history.",
    stays: "Its contacts stay.",
  },
  contact: {
    ...{ cells: contacts, one: "Contact", many: "Contacts", page: recordPages.contact },
    ...{ icon: UserRound, shape: "rounded-full" },
    pageIcon: Users,
    description: "Everyone your team knows.",
    nothing: "Contacts are the people you talk to, with or without a company.",
    ...{ first: "Name or email address", example: "Jana Holm" },
    finds: { by: "By name, address, phone or company", icon: ContactRound },
    shows: ["companies", "emails", "phones", "owner"],
    leads: ["companies.job_title"],
    goes: "They go from everywhere, with their history.",
  },
};
export const kindNames = Object.keys(recordKinds) as RecordKind[];
/** What the records on this page can say. */
export const kinds: Kind[] = Object.values(recordKinds).map(({ cells }) => cells);

/** Their names in a sentence, such as "company or contact". */
export const anyKind = new Intl.ListFormat("en-GB", { type: "disjunction" }).format(
  Object.values(recordKinds).map(({ one }) => one.toLowerCase()),
);
