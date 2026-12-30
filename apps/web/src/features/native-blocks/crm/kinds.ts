import {
  Building2,
  ContactRound,
  Handshake,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";

import type { KindLook } from "@/features/records/record-mark";
import { recordPages, type RecordKind, type RecordsPlace } from "@/lib/place";
import type { Kind } from "@/sync/records/types";
import { companies } from "./companies";
import { contacts } from "./contacts";
import { dealViews, isOpen, type View } from "./deal-views";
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
  /** Fields that the top of its page or its overview says, so its details leave them out. */
  above?: string[];
  /** Fields that nobody is asked for in the details. They stand there once they say something. */
  told?: string[];
  /** What a link says that the record leans on, by its cell. It stands above all fields. */
  leads?: string[];
  /** What goes with one that is erased, and what does not. */
  goes: string;
  stays?: string;
  /** The page with all of them, and how it is found. */
  page: RecordsPlace;
  pageIcon: LucideIcon;
  description: string;
  /** What that page says while there are none. */
  nothing: string;
  /** Which of them count in the list of pages. Without it all do. */
  counts?: View["where"];
  /** The tabs of that page, if it has any. */
  views?: Record<string, View>;
  /** The tab in which one of them stands that somebody opened from elsewhere, if it fits there. */
  among?: string;
  /** The choice whose options are the columns of a board, if its page can be one. */
  board?: string;
  /** By what a search that found nothing else finds one. Without it that search leads nowhere here. */
  finds?: { by: string; icon: LucideIcon };
};
/** What is more to say about a kind that somebody adds in one line or in a window. */
type AboutAdded = AboutKind & {
  /** What the first line of a new one takes, and an example of it. */
  first: string;
  example: string;
};
/** The kinds that people add on their pages. A deal is added in a terminal or by an agent. */
export type AddedKind = Exclude<RecordKind, "deal">;

/**
 * Every kind of record that the CRM has, in the order in which people see them. A new kind begins
 * here and in `RecordKind`. The types then name each place that has something to say about it.
 */
export const recordKinds: Record<AddedKind, AboutAdded> & Record<RecordKind, AboutKind> = {
  company: {
    ...{ cells: companies, one: "Company", many: "Companies", page: recordPages.company },
    ...{ icon: Building2, shape: "rounded-[22%] font-semibold", large: "rounded-xl" },
    pageIcon: Building2,
    description: "The companies your contacts work at.",
    nothing: "Add one by its name or its website.",
    ...{ first: "Name or website", example: "Fjellpost" },
    shows: ["status", "owner", "domains", "industry", "employees"],
    above: ["description", "open_deals"],
    goes: "It goes from everywhere, with its history.",
    stays: "Its contacts stay.",
    holds: "Another deal of theirs is won.",
  },
  contact: {
    ...{ cells: contacts, one: "Contact", many: "Contacts", page: recordPages.contact },
    ...{ icon: UserRound, several: Users, shape: "rounded-full" },
    pageIcon: Users,
    description: "Everyone your team knows.",
    nothing: "Contacts are the people you talk to, with or without a company.",
    ...{ first: "Name or email address", example: "Jana Holm" },
    finds: { by: "By name, address, phone or company", icon: ContactRound },
    shows: ["companies", "emails", "phones", "owner"],
    above: ["first_name", "last_name", "open_deals"],
    leads: ["companies.job_title"],
    goes: "They go from everywhere, with their history.",
  },
  deal: {
    ...{ cells: deals, one: "Deal", many: "Deals", page: recordPages.deal },
    ...{ icon: Handshake, shape: "rounded-[22%]", isSign: true, large: "rounded-xl" },
    pageIcon: Handshake,
    description: "What you can win or lose, and what it is worth.",
    nothing: "A deal is something you can win or lose for money.",
    counts: [isOpen],
    views: dealViews,
    among: "open",
    board: "stage",
    shows: ["stage", "value", "expected_close", "owner", "company", "contacts"],
    above: [
      ...["days_in_stage", "expected_value"],
      ...["lost_before", "lost_before_because", "lost_before_note"],
    ],
    told: ["paused_until"],
    goes: "It goes from everywhere, with its history.",
    stays: "Its company and contacts stay.",
  },
};
export const kindNames = Object.keys(recordKinds) as RecordKind[];
export const isAdded = (kind: RecordKind): kind is AddedKind => "first" in recordKinds[kind];
export const addedKinds = kindNames.filter(isAdded);
/** Where all records of a kind are. */
export const allOf = (kind: RecordKind) => ({
  page: recordPages[kind],
  title: `All ${recordKinds[kind].many.toLowerCase()}`,
});
/** What the records on this page can say. */
export const kinds: Kind[] = Object.values(recordKinds).map(({ cells }) => cells);

/** Those that somebody adds here in a sentence, such as "company or contact". */
export const anyKind = new Intl.ListFormat("en-GB", { type: "disjunction" }).format(
  addedKinds.map((kind) => recordKinds[kind].one.toLowerCase()),
);
