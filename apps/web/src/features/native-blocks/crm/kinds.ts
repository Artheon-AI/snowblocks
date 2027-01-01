import {
  Building2,
  Check,
  ContactRound,
  FileText,
  Handshake,
  NotebookPen,
  SquareCheck,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";

import type { KindLook } from "@/features/records/record-mark";
import { everyKind, kindsWith, type KindName } from "@/lib/kinds";
import { recordPages, type Place, type RecordKind, type RecordsPlace } from "@/lib/place";
import type { Kind } from "@/sync/records/types";
import { companies } from "./companies";
import { contacts } from "./contacts";
import { dealViews, isOpen, type View } from "./deal-views";
import { deals } from "./deals";
import { files, notes, tasks } from "./entries";
import { CompanyStays, ContactStays } from "./what-stays";

/** What the trash, the history and every message need of a kind, whatever else there is for it. */
type SaidOfKind = KindLook & {
  /** What its cells say, and which of them belong together. */
  cells: Kind;
  one: string;
  /** Its mark where somebody adds one, if that is another one. */
  adds?: LucideIcon;
  /** The letter that adds one wherever somebody is in the CRM. */
  key?: string;
  /** The page with all of them, where that is no table. */
  all?: Place;
  /**
   * What goes with one that is erased, and what does not. Without it only the one itself goes, and
   * nobody has to type its name.
   */
  goes?: string;
  stays?: string;
};
/** The same with all that differs from one kind to the next on its page and in its table. */
export type AboutKind = SaidOfKind & {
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
  /** The page with all of them, and how it is found. */
  page: RecordsPlace;
  pageIcon: LucideIcon;
  description: string;
  /** What that page says while there are none. */
  nothing: string;
  /** What it says to whoever only reads, where that is not the same. */
  awaits?: string;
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
  /**
   * What one line takes that is enough for a new one, and an example of it. Without it the table
   * has no such line, because a new one needs somebody who is there.
   */
  line?: { takes: string; example: string };
};

/**
 * The kinds that have a table and pages. A new kind begins in `lib/kinds.ts`, which says what there
 * is for it. The types then name each place that has something to say about it.
 */
export const recordKinds: Record<RecordKind, AboutKind> = {
  company: {
    ...{ cells: companies, one: "Company", many: "Companies", page: recordPages.company },
    ...{ icon: Building2, shape: "rounded-[22%] font-semibold", large: "rounded-xl" },
    pageIcon: Building2,
    description: "The companies your contacts work at.",
    nothing: "Add one by its name or its website.",
    awaits: "Companies and contacts appear here once your team adds them.",
    line: { takes: "Name or website", example: "Fjellpost" },
    shows: ["status", "owner", "domains", "industry", "employees"],
    above: ["description", "open_deals"],
    goes: "It goes from everywhere, with its history and what was written only about it.",
    stays: "Its contacts and deals stay.",
    about: "A note, a task or a file is about it since.",
    holds: "Another deal of theirs is won.",
    Stays: CompanyStays,
  },
  contact: {
    ...{ cells: contacts, one: "Contact", many: "Contacts", page: recordPages.contact },
    ...{ icon: UserRound, several: Users, shape: "rounded-full" },
    pageIcon: Users,
    description: "Everyone your team knows.",
    nothing: "Contacts are the people you talk to, with or without a company.",
    awaits: "Companies and contacts appear here once your team adds them.",
    line: { takes: "Name or email address", example: "Jana Holm" },
    finds: { by: "By name, address, phone or company", icon: ContactRound },
    shows: ["companies", "emails", "phones", "owner"],
    above: ["first_name", "last_name", "open_deals"],
    leads: ["companies.job_title"],
    goes: "They go from everywhere, with their history and what was written only about them.",
    stays: "In their deals it says Removed contact.",
    about: "A note, a task or a file is about them since.",
    isPerson: true,
    Stays: ContactStays,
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
      ...["days_in_stage", "expected_value", "next_step"],
      ...["lost_before", "lost_before_because", "lost_before_note"],
    ],
    told: ["paused_until"],
    goes: "It goes from everywhere, with its history and what was written only about it.",
    stays: "Its company and contacts stay.",
    about: "A note, a task or a file is about it since.",
  },
};
/** Those that are about the others. Each is an icon and a name where somebody sees one of them. */
const entries: Record<Exclude<KindName, RecordKind>, SaidOfKind> = {
  task: {
    cells: tasks,
    one: "Task",
    many: "Tasks",
    icon: Check,
    isBare: true,
    adds: SquareCheck,
    key: "T",
    all: "crm-tasks",
  },
  note: {
    cells: notes,
    one: "Note",
    many: "Notes",
    icon: NotebookPen,
    isBare: true,
    key: "C",
    all: "crm-notes",
  },
  file: {
    ...{ cells: files, one: "File", many: "Files", icon: FileText, isBare: true },
    gone: "is removed",
  },
};
/** Every kind of record that the CRM has. */
export const allKinds: Record<KindName, SaidOfKind> = { ...recordKinds, ...entries };
/** Those with a table. */
export const kindNames = kindsWith("table");
/** Where all records of a kind are. */
export const allOf = (kind: RecordKind) => ({
  page: recordPages[kind],
  title: `All ${recordKinds[kind].many.toLowerCase()}`,
});
/** What the records on this page can say. */
export const kinds: Kind[] = everyKind.map((kind) => allKinds[kind].cells);

/** The kinds that have a table, such as "company or contact". */
export const anyKind = new Intl.ListFormat("en-GB", { type: "disjunction" }).format(
  kindNames.map((kind) => allKinds[kind].one.toLowerCase()),
);
