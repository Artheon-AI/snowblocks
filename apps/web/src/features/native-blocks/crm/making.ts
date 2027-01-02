import type { Adding, Field, Named, SimilarTo } from "@/sync/records/types";
import type { Read } from "./naming";

/** What somebody said about a new record, of whatever kind. */
export type Draft = {
  /** The first line: a name, or the address of a contact or the website of a company. */
  who: string;
  email: string;
  phone: string;
  /** The ID of the company, or a new one. Undefined until they choose one, and empty for none. */
  company: string | undefined;
  title: string;
  website: string;
  status: string;
  /** Undefined is whoever adds it, and empty nobody. */
  owner: string | undefined;
  industry: string;
  location: string;
  /** Whom a deal is with beside its company, by ID or as new ones. */
  contacts: string[];
  /** What a deal is about. It stands behind the name of whom it is with. */
  about: string;
  /** An amount, as the text of a cell. */
  value: string;
  /** Empty is the first one. */
  stage: string;
  expected_close: string;
  /** The day on which a deal ended. Empty is today. */
  closed: string;
  lost_because: string;
  lost_note: string;
  try_again_on: string;
  /** The first task about it, as one line: "Send proposal, Friday". */
  step: string;
  /** What a task is about. */
  records: Named[];
  /** What else it starts with, such as what the filters of the table ask for. */
  also: Record<string, unknown>;
  /** What they typed or chose in the fields of the team, as the text of a cell. */
  own: Record<string, string>;
};
export const empty: Draft = {
  ...{ who: "", email: "", phone: "", company: undefined, title: "", website: "" },
  ...{ status: "", owner: undefined, industry: "", location: "", also: {}, own: {} },
  ...{ contacts: [], about: "", value: "", stage: "", expected_close: "", closed: "" },
  ...{ lost_because: "", lost_note: "", try_again_on: "", step: "", records: [] },
};
/** What a page fills in by itself, so nobody misses it. */
const given = ["also", "owner", "stage", "records"];
/** Whether somebody typed or chose something that a reload would take. */
export const isTyped = (draft: Draft) =>
  Object.values(draft.own).some(Boolean) ||
  Object.entries(draft).some(
    ([name, one]) => !given.includes(name) && !!(one as string | unknown[] | undefined)?.length,
  );
/** The company that the server finds for the address, or would add. */
export type Known = NonNullable<SimilarTo["links_to"]>;

/** What is known of the records that are there, for a draft that names some of them. */
export type Around = {
  called: (id: string) => string | undefined;
  /** What a record of this kind can say, once that is read. */
  fields: (kind: string) => Field[] | undefined;
};

/** How a draft becomes a record of a kind. */
export type Making = {
  /** What it starts with, from the values that the filters of a table name alone. */
  start: (values: Record<string, string>, around: Around) => Partial<Draft>;
  /** What it starts with for whoever typed only this. */
  named: (text: string) => Partial<Draft>;
  /** What it is called, and what else the line with its name says. Nothing while nobody can say. */
  read: (draft: Draft, around: Around) => Read | undefined;
  /** The fields of the new record beside those that every kind has. */
  fields: (draft: Draft, read: Read | undefined, around: Around) => Record<string, unknown>;
  /** What is saved with it, when that is more than the record itself. */
  saving?: (draft: Draft, own: Adding, known: Known, id: string) => Adding[] | undefined;
};
