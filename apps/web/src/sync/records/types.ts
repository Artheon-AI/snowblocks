import type { components } from "@snowblocks/api-client";

import type { Together } from "./together";

type Schemas = components["schemas"];

/**
 * A record as the server gives it. Which fields it has beside these depends on its kind. In a list
 * or beside another record one with a long text is there in part: `excerpt` has the first words,
 * and the text itself is left out.
 */
export type RecordData = Schemas["Record"] & { partial?: boolean; excerpt?: string };
export type RecordName = Schemas["RecordName"];
export type ReplacedField = Schemas["ReplacedField"];
/** The IDs that new ones got from a save, by their text here, see `newText`. */
export type Known = Map<string, string>;
export type EditField = Schemas["EditField"];
export type News = Schemas["RecordNews"];
export type Entry = Schemas["HistoryEntry"];
/** A record that stands on the timeline of what it is about, such as a note. It is in `linked`. */
export type Pointer = Extract<Entry, { entry: "pointer" }>;
export type Change = Exclude<Entry, Pointer>;
export type ChangedOption = Schemas["ChangedOption"];
export type ChangedField = Schemas["ChangedField"];
/** Whoever did something. An agent did it for a person, and the server by itself has nobody. */
export type By = Pick<Change, "person" | "agent">;
export type History = Schemas["RecordHistory"];
/** A revision, and the mark that it has in its history. Another history has another mark there. */
export type RecordPoint = { revision: number; mark: string };
/** Up to where the page heard of every change, and the later points that answers were from. */
export type Relied = RecordPoint & { seen: RecordPoint[]; jobs?: number };
/** What agents changed, as far as somebody still has a line about it. */
export type RunNews = Schemas["RunNews"];
/** How much is left of a run in one kind. */
export type RunCount = Schemas["RunCount"];
export type OwnRun = Schemas["OwnRun"] & { did: RunCount[] };
export type RunOnRecord = Schemas["RunOnRecord"];
export type RunValue = Schemas["RunValue"];
export type RunRecord = Schemas["RunRecord"];
export type RunChanges = Schemas["RunChanges"];
/** Of a run only what it changed on one record, or in one field of it. */
export type PartOfRun = { record: string; field?: string };

/**
 * What goes with a record that is erased, what stays, and the texts that keep a part of a name.
 * `goes` stands for exactly that.
 */
export type Mentions = Schemas["Mentions"];

/** What the server says about one field of a kind: its name, its type and what it can hold. */
export type Field = Schemas["FieldDescription"] & {
  /** It leads to one other record, whose fields a list takes with this name and a dot before them. */
  path?: { name: string; kind: string };
};
export type FieldType = Schemas["FieldType"];
/** What a link says about both ends, such as a job title at a company. */
export type FieldPart = Schemas["FieldPart"];
export type Option = Schemas["FieldOption"];
export type Person = Schemas["Person"];
/** Somebody whom a record names, also after they left. */
export type RecordPerson = Schemas["RecordPerson"];

/** Which record something is about. */
export type Named = { kind: string; id: string };
/** Another record that a save added or changed because of what it saved, and what changed there. */
export type Follows = Named & {
  fields: string[];
  /** For what the server made or changed it by itself, and the day that it says. */
  effect?: Schemas["RecordEffect"];
};
/** What records are worth together, in the currency of the workspace. */
export type Sums = Schemas["RecordSums"];
/** What an undo did until now, over all requests with its ID. */
export type Undone = Schemas["UndoneRecords"];
/** A change of more records than one save takes, or the undo of one. The server goes on with it alone. */
export type Job = Schemas["Job"];
/** Why it left one of its records as it was. */
export type Skipped = Schemas["Skipped"]["reason"];
/** The same as the news say it, a few words long. */
export type JobProgress = Schemas["JobProgress"];
/** Which records a large change is about, by their IDs or by what a list is asked for, and what it does. */
export type Large = Omit<
  Schemas["ChangeRecords"],
  "workspace" | "operation_id" | "agent" | "time_zone"
>;
/** A value that an undo left as it was, with what it wanted there and why. */
export type Stayed = Schemas["StayedField"];
export type TakenValue = Schemas["TakenValue"];

/** Beside which card of its column another one is put. */
export type CardPlace = Schemas["CardPlace"];
/** One card for another column, for another place in it, or for both. */
export type Putting = Named & { edit: EditField[]; place?: CardPlace };
/** Whom somebody else moved first, or what else was in the way. */
export type PutProblem = Schemas["RecordProblem"];

/** What a cell shows of a record, and what an edit there changes. */
export type Column = {
  label: string;
  /** Decides how the cell looks and how it is edited. */
  is: FieldType;
  /** It cannot be empty. */
  needed?: boolean;
  /** Snowblocks says it, and nobody changes it. */
  made?: boolean;
  /** The field with several values that the cell is about, and the one that names the main one. */
  of?: string;
  main?: string;
  /** The field by which a list sorts for it. */
  by: string;
  /** The field that a filter asks about. Of several values one has to fit. */
  asks: string;
  /** The cell with the link that it is about. Without a link it has nothing to say. */
  through?: string;
  /** The kind of record that the link leads to. */
  needs?: string;
  /**
   * It says something of the record that the cell with this `name` leads to, such as the status of a
   * company. That is its cell `column`, which is called `called` there.
   */
  via?: { name: string; label: string; kind: string; column: string; called: string };
  /** What the link says there. */
  part?: FieldPart;
  /** The cell with all of the values, where people choose them together. */
  all?: string;
  /** It is that cell. Its text has a line for each value. */
  isAll?: boolean;
  /** It is about one of several values, and has nothing to show once there is another one. */
  isOne?: boolean;
  /** The fields that the cell shows. An edit conflicts only over these. */
  fields: string[];
  /** Of a choice, a person or a link it is the ID. */
  read: (record: RecordData) => string;
  /** What to send so that a record they saw says this. Nothing if it does already. */
  edit: (saw: RecordData, want: string) => EditField[];
};
/** What a cell says beside its value. */
export type Aside = {
  /** In the place of the value. */
  says?: string;
  /** The rest of it, for whoever points at the cell. */
  hint?: string;
  /** It is worth a look: `late` once a day has passed, and `long` once something takes too long. */
  is?: "late" | "long";
};
/** What only the page knows of a record. */
export type AboutRecord = {
  /** Which day it is in the workspace. */
  today: string;
  /** How many days ago this moment was there. */
  daysSince: (moment: string) => number;
  /** The option that the record has in this field. */
  option: (field: string) => Option | undefined;
  /** What it is worth in the currency of the workspace, and which one that is. */
  worth: string | undefined;
  currency: string | undefined;
};
/** The option in this field has to mean one of these. An open stage means nothing. */
export type Only = {
  field: string;
  means: (string | null)[];
  /** What somebody hears who tries it all the same. */
  why: string;
};
/**
 * How a sentence says what a change did to a field, where "set the closed to" would be none. The
 * sentences of its own have `{it}`, `{from}` and `{to}` in them, and begin with what was done.
 */
export type Words = {
  /** What it is called there, such as "closing day". */
  what?: string;
  set?: string;
  changed?: string;
  cleared?: string;
  /**
   * Fields that only say more of it when they change with it, by what stands before their value.
   * One with nothing there is not said where it follows from the rest, and one with `null` never.
   */
  along?: Record<string, string | null>;
};
/** What the engine has to know of a kind of record. Each block describes its own. */
export type Kind = {
  name: string;
  /** What one is called in a list or a sentence that nobody gave a title. */
  unnamed?: string;
  /** Cells that show something else than one field, such as a name in two parts. */
  columns?: Record<string, Column>;
  /** What else a cell says, such as that a day has passed, by what the record says elsewhere. */
  aside?: (column: string, record: RecordData, about: AboutRecord) => Aside | undefined;
  /** Cells that nobody changes unless the record is so, such as why a deal was lost. */
  only?: Record<string, Only>;
  /** Cells that nobody can empty, although a record can be without them until then. */
  needed?: string[];
  /** Days that have to lie ahead. Today is over too soon. */
  ahead?: string[];
  /** Fields of which one has to say something, and what it says to whoever empties the last one. */
  together?: { fields: string[]; says: string; needs: string };
  /** What a field is called where it stands alone, if its description says it at length. */
  labels?: Record<string, string>;
  /**
   * Cells that show what another record says, for as long as the cell `through` links to one.
   * Whoever works at a company has its status, which is changed there.
   */
  borrows?: Record<string, { through: string; kind: string }>;
  /** The cell that stands beside the name where people choose one, so that two can be told apart. */
  beside?: string;
  /** The fields with links to other records, such as the companies of a contact. */
  links?: string[];
  /**
   * The choice by which its records stand in the columns of a board, and what else a record says
   * once it is in another one. The server decides, and the page shows it until it has answered.
   */
  board?: {
    column: string;
    brings: (
      record: RecordData,
      to: { was: Option | undefined; is: Option | undefined; today: string },
    ) => Record<string, unknown>;
  };
  /** Its records can be done. These fields say since when and by whom, and only a finish sets them. */
  finishes?: { at: string; by: string };
  /** The kinds of records whose changes are in the history of this one too. */
  joins?: string[];
  /** One stands on the timeline of what it is about, as an entry of its own. */
  isEntry?: boolean;
  /** The column under which a table says what all of them come to together. */
  sum?: string;
  /** What the server works out for an answer about the record itself, and leaves out elsewhere. */
  workedOut?: string[];
  /** The kinds from which something is worked out that this one says, such as a sum. */
  follows?: string[];
  /** A change can name exactly which records of this kind need to be read again. */
  affected?: (by: string, news: News) => string[] | undefined;
  /** By the field. */
  words?: Record<string, Words>;
  /** The fields in which people write together, and how two texts become one. */
  writes?: Record<string, Together>;
};

/** Why an edit was not saved. The first ones come from the save, see `RecordProblemReason`. */
export type Problem =
  | Schemas["RecordProblemReason"]
  | Schemas["Failure"]["error"]
  | Schemas["RecordsRefused"]["error"]
  /** The database went back to a copy before it was saved. */
  | "restored"
  /** The cell needs another record, such as a job title a company, and there is none. */
  | "nowhere"
  /** Somebody deleted the field. */
  | "field_gone";

/** Without a point if nothing changed. */
type Saved =
  | ({
      version: number;
      /** Whom it added or found by a new name. */ known?: Known;
      follows?: Follows[];
    } & Partial<RecordPoint>)
  | { problem: Problem; has?: RecordName | undefined };
/** `stood` says beside which card each stood before, and `sums` what they are worth together. */
type Put =
  | ({
      records: { id: string; version: number; stood?: CardPlace }[];
      follows?: Follows[];
      sums?: Sums;
    } & Partial<RecordPoint>)
  | { problem: Problem; problems: PutProblem[] };
type Moved =
  | ({
      taken: TakenValue[];
      /** Each as it is now, and whether this changed anything about it. */
      saved?: { id: string; version: number; isChanged?: boolean }[];
      /** Open deals that have no next step any more, because what was one is done. */
      leaves?: string[];
    } & Partial<RecordPoint>)
  | { problem: Problem };
type Erased = RecordPoint | { problem: Problem };
/** A new record, with an ID of its own from the start. `upload` is the content of a new file. */
export type Adding = {
  kind: string;
  id: string;
  add: Record<string, unknown>;
  upload?: string;
};
/** Who is like a draft, and whom a save would link it to. */
export type SimilarTo = Pick<Schemas["SimilarRecords"], "similar" | "links_to">;
/** Nothing more is known of somebody new than what people call them, whatever their fields are. */
type OnlyName = string;
export type SimilarRecord = Schemas["SimilarRecord"];
/** What became of new records. Without an answer nobody knows. */
export type Added =
  | {
      also: { kind: string; id: string }[];
      follows?: Follows[];
      revision: number;
      mark: string;
    }
  | { problem: Problem; problems: Schemas["RecordProblem"][] };
/** `linked` are the records that those link to, and `people` whoever they name. */
export type Records = RecordPoint & {
  records: RecordData[];
  linked: RecordData[];
  people: RecordPerson[];
  /** What those that are worth money are worth in the currency of the workspace, by their ID. */
  worth?: Record<string, string>;
  /** What agents changed on them, by their ID. */
  runs?: Record<string, RunOnRecord[]>;
};
/** What an option says or is to say. Null empties a number. */
export type OptionSays = {
  name?: string;
  colour?: string;
  numbers?: Record<string, number | null>;
  place?: CardPlace;
};
/** One change of a list of options. A new one has an ID of its own from the start. */
export type OptionChange = { list: string; id: string } & (
  | { add: OptionSays & { name: string } }
  /** `saw` is what they saw of what they change. */
  | { edit: OptionSays; saw: OptionSays }
  /** `to` is the one that its records get, or "none" if they say nothing there then. */
  | { remove: { to?: string } }
);
export type OwnType = Schemas["OwnType"];
/** What people choose for a field of the team. */
export type FieldSays = { name: string; ask: boolean };
/** One line of the form of a field. All options are sent in their order, also those that go. */
export type OptionRow = { id: string; name: string; colour: string } & (
  | { new?: true }
  /** The same as for a change of one option. */
  | { remove: { to?: string } }
);
/** What somebody saw of an option when they began to change a field. */
export type SeenOption = Pick<Option, "id" | "name" | "colour">;
/** One change of the fields that the team added to a kind of record. */
export type FieldChange = { kind: string } & (
  | { add: FieldSays & { type: OwnType; options: { name: string; colour: string }[] } }
  /** `saw` is what they saw of what they change. */
  | {
      id: string;
      edit: Partial<FieldSays> & { options?: OptionRow[] };
      saw: Partial<FieldSays> & { options?: SeenOption[] };
    }
  /** Without a count the server refuses, and says on how many records it has a value. */
  | { id: string; remove: { count?: number }; saw: Partial<FieldSays> }
  /** Out of the trash, with its values and options, or for good. */
  | { id: string; restore: true }
  | { id: string; erase: true }
);
/**
 * Why a field stays as it is. `records` are those on which it has a value, and `views` what the
 * shared views are called that it disappears from.
 */
export type FieldRefused = Omit<OptionRefused, "records"> & { records?: number; views?: string[] };
/** How many records of a kind there are, and on how many each field of the team says something. */
export type Counted = { records: number; filled: Record<string, number> };
/** Why a list stays as it is, with what the server says about it. */
export type OptionRefused = { problem: Problem } & Partial<
  /** So many records have it, whether that is too many or only has to be asked. */
  Pick<Extract<Schemas["Failure"], { error: "option_used" }>, "records" | "trashed" | "to"> &
    Pick<Extract<Schemas["Failure"], { error: "option_limit" }>, "most"> &
    Pick<Extract<Schemas["Failure"], { error: "option_changed" }>, "by" | "agent">
>;
/** What the engine asks the server for. Nothing comes back when it did not answer. */
/** Saved as this version. In the lines of the conflicts it says what somebody else saved first. */
type Wrote = Partial<RecordPoint> & {
  joined?: string;
  version: number;
  conflicts: Schemas["LineConflict"][];
};
export type FieldProblem = { field?: string | undefined; problem: Problem };
export type Writes = {
  /**
   * Save long texts, which are put together with what others saved, or add the record that they are
   * the first words of. `isLast` is for a page that goes away while it is on its way.
   */
  write: (
    operation: string,
    kind: string,
    id: string,
    what: { edit: EditField[]; version?: number } | { add: Record<string, unknown> },
    isLast?: boolean,
  ) => Promise<Wrote | { problems: FieldProblem[] } | undefined>;
};
/**
 * The answer to something that the page asks for again by itself. It is null if the server refused
 * to give one, and missing if nobody answered, see `reached` in `runner.ts`.
 */
type Answered<T> = Promise<T | null | undefined>;
export type Requests = {
  list: (query: Query, cursor?: string) => Answered<Schemas["RecordList"]>;
  ids: (query: Query, cursor?: string) => Answered<Schemas["RecordIds"]>;
  /** The same records in columns by their stage: the first cards of each, with its sums. */
  board: (query: Query) => Answered<Schemas["Pipeline"]>;
  /** How one column of it goes on. */
  column: (query: Query, stage: string, cursor: string) => Answered<Schemas["PipelineIds"]>;
  /** In which of the cells that a table shows the search stands. */
  hits: (query: Query, cursor?: string) => Answered<Schemas["RecordHits"]>;
  /** Up to 100 at a time. */
  /** `isShort` is for whoever needs only the first words of a long text. */
  read: (
    ids: string[],
    isShort?: boolean,
    /** Say as well what the line about a long text is, for whoever looks for these words. */
    lines?: string,
  ) => Answered<Records & { lines?: Record<string, string> }>;
  /** Whom records of a kind can be about. Those that have some come first. */
  subjects: (
    kind: string,
    search: string,
  ) => Promise<(Records & Pick<Schemas["RecordSubjects"], "having">) | undefined>;
  save: (
    operation: string,
    kind: string,
    id: string,
    edit: EditField[],
    /** The version on which they wrote it. Nobody who was erased after it comes back with a text. */
    version: number,
  ) => Promise<Saved | undefined>;
  /** Change up to 500 records as one change, all or none. */
  change: (
    operation: string,
    records: (Named & { edit: EditField[] })[],
  ) => Promise<Partial<RecordPoint> | { problem: Problem } | undefined>;
  /**
   * Move up to 500 cards of a board as one change, all or none. Each problem names its card. `worth`
   * asks what they are worth together after it.
   */
  put: (operation: string, cards: Putting[], worth?: boolean) => Promise<Put | undefined>;
  /**
   * Put up to 500 records in the trash as one change, or bring them back, all or none. `taken` are
   * the addresses that they lost there. What can be done is finished or opened again the same way.
   */
  move: (
    operation: string,
    records: Named[],
    to: "trash" | "back" | "done" | "open",
  ) => Promise<Moved | undefined>;
  /** Change the options of a list. `records` counts those that got another one. */
  option: (
    operation: string,
    change: OptionChange,
  ) => Promise<({ records: number; job?: Job } & Partial<RecordPoint>) | OptionRefused | undefined>;
  /** Change the fields of the team. `field` is what the records call it, and `name` what people do. */
  field: (
    operation: string,
    change: FieldChange,
  ) => Promise<
    ({ field: string; name: string; job?: Job } & Partial<RecordPoint>) | FieldRefused | undefined
  >;
  /** Erase a record from the trash for good, if what goes with it is still what they `saw`. */
  erase: (operation: string, id: string, saw?: string) => Promise<Erased | undefined>;
  /** Take back a change or a run. The same operation goes on with it, until nothing is left. */
  undo: (
    operation: string,
    id: string,
    part?: PartOfRun,
  ) => Promise<Undone | { problem: Problem } | undefined>;
  /** Begin a large change. If other records fit by now, nothing is changed and it says how many. */
  large: (
    operation: string,
    what: Large,
  ) => Promise<Job | { problem: Problem; records?: number } | undefined>;
  /** How far that is, and which records it skipped. */
  job: (id: string) => Answered<Job>;
  /** End it where it is. What it changed stays. */
  stopJob: (id: string) => Answered<Job>;
  /** What is left of a run, a page at a time. */
  run: (run: string, cursor?: string) => Promise<RunChanges | undefined>;
  /** Be done with a run of this person. */
  keepRun: (run: string) => Promise<"kept" | "refused" | undefined>;
  /** The newest first, a page at a time, or only so many of the next ones. */
  history: (about: About, cursor?: string, limit?: number) => Answered<History>;
  /** What the records of a kind can say. */
  fields: (kind: string) => Answered<Field[]>;
  /** The fields of the team that are in the trash. */
  trashedFields: (kind: string) => Answered<Field[]>;
  /** Takes the longer the more fields there are, so only where somebody looks at it. */
  countedFields: (kind: string) => Answered<Counted>;
  /** The texts that a person looks at before a record is erased. */
  mentions: (id: string) => Promise<Mentions | undefined>;
  /** How many of each kind go on without this one, which is in the trash. */
  stays: (id: string) => Promise<Record<string, number> | undefined>;
  /** New records, all or none. The same operation gets the same answer again. */
  add: (operation: string, records: Adding[]) => Promise<Added | undefined>;
  /** Who is there already that is like a new record with these fields. */
  similar: (kind: string, add: Adding["add"] | OnlyName) => Promise<SimilarTo | undefined>;
};

/**
 * What a history is about: a record, some of its fields, or a run, which has no kind. Without an
 * ID it is everything. `show` is one kind of entry alone, such as `change` or `note`.
 */
export type About = { kind?: string; id?: string; fields?: string[]; show?: string };
/** A person by themselves, or an agent for them. */
export type Writer = Schemas["RecordWriter"];
/** Which list it is: every record of a kind that fits, in an order. By name if it says none. */
export type Query = {
  kind: string;
  /** By the first one, and rows that are the same there by the next one. */
  sort?: Schemas["Sort"][];
  /** All of them have to hold. `operators` of a field says which ones it has. */
  where?: Schemas["FilterCondition"][];
  /** Of these one is enough, beside all of `where`. */
  any?: Schemas["FilterCondition"][];
  search?: string;
  /** Only those whose name has words that begin with these. Names that begin so stand first. */
  named?: string;
  /** Only what this one added, by themselves or an agent for them. */
  by?: Writer;
  /** Say as well how many there are of the kind, and who added them. */
  overall?: boolean;
  /** Say what the line about a long text is, where its first words are not. */
  lines?: boolean;
  /**
   * The fields that a table shows. The search then also finds what people read there, such as the
   * name of an owner.
   */
  shown?: string[];
  /** Those in the trash and no others, the last one first. */
  trash?: boolean;
  /** Say how many are before today, today, later and without a day. A day has to order them first. */
  by_day?: boolean;
  /** Only say how many there are. */
  count_only?: boolean;
  /** Say how many have each value of this field, without any of them. */
  group?: string;
  /** Only so many of the first ones, up to 50, for a place that shows no more. The count is of all. */
  limit?: number;
  /**
   * In the order of a board: one stage after the other, without what has ended. Without `sort` the
   * cards of a stage stay where people put them.
   */
  board?: boolean;
};
