import {
  Building2,
  ContactRound,
  Handshake,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";

import type { KindLook } from "@/features/records/record-mark";
import { recordPages, type ListedKind, type RecordKind, type RecordsPlace } from "@/lib/place";
import type { Kind } from "@/sync/records/types";
import { companies } from "./companies";
import { contacts } from "./contacts";
import { deals } from "./deals";

/** What is the same for every record of a kind, and differs from one kind to the next. */
export type AboutKind = KindLook & {
  /** What its cells say, and which of them belong together. */
  cells: Kind;
  one: string;
  many: string;
  /** The mark of one at the top of its page has more room, and maybe another shape. */
  large?: string;
  /** Fields that stand in the details while they are empty too, so somebody sees what is missing. */
  shows: string[];
  /** What a link says that the record leans on, by its cell. It stands above all fields. */
  leads?: string[];
  /** What goes with one that is erased, and what does not. */
  goes: string;
  stays?: string;
};
/** What is more to say about a kind with a page for all of its records. */
type AboutListed = AboutKind & {
  /** That page, and how it is found. */
  page: RecordsPlace;
  pageIcon: LucideIcon;
  description: string;
  /** What that page says while there are none. */
  nothing: string;
  /** What the first line of a new one takes, and an example of it. */
  first: string;
  example: string;
  /** By what a search that found nothing else finds one. Without it that search leads nowhere here. */
  finds?: { by: string; icon: LucideIcon };
};

/**
 * Every kind of record that the CRM has, in the order in which people see them. A new kind begins
 * here and in `RecordKind`. The types then name each place that has something to say about it.
 */
export const recordKinds: Record<ListedKind, AboutListed> &
  Record<Exclude<RecordKind, ListedKind>, AboutKind> = {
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
    holds: "Another deal of theirs is won.",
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
  deal: {
    ...{ cells: deals, one: "Deal", many: "Deals" },
    ...{ icon: Handshake, shape: "rounded-[22%]", isSign: true, large: "rounded-xl" },
    shows: ["stage", "company", "contacts", "expected_close", "owner"],
    goes: "It goes from everywhere, with its history.",
    stays: "Its company and contacts stay.",
  },
};
export const kindNames = Object.keys(recordKinds) as RecordKind[];
export const listedKinds = Object.keys(recordPages) as ListedKind[];
/** Where all records of a kind are. Those without such a page stand only among the changes. */
export function allOf(kind: RecordKind): { page: RecordsPlace | "crm-changes"; title: string } {
  const listed = listedKinds.find((one) => one === kind);
  return listed
    ? { page: recordPages[listed], title: `All ${recordKinds[listed].many.toLowerCase()}` }
    : { page: "crm-changes", title: "Recent changes" };
}
/** What the records on this page can say. */
export const kinds: Kind[] = Object.values(recordKinds).map(({ cells }) => cells);

/** Those that somebody adds here in a sentence, such as "company or contact". */
export const anyKind = new Intl.ListFormat("en-GB", { type: "disjunction" }).format(
  listedKinds.map((kind) => recordKinds[kind].one.toLowerCase()),
);
