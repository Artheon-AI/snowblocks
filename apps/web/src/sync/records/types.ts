import type { components } from "@snowblocks/api-client";

type Schemas = components["schemas"];

/** A record as the server gives it. Which fields it has beside these depends on its kind. */
export type RecordData = Schemas["Record"];
export type RecordName = Schemas["RecordName"];
export type EditField = Schemas["EditField"];
export type News = Schemas["RecordNews"];
export type Change = Schemas["HistoryEntry"];
/** A revision, and the mark that it has in its history. Another history has another mark there. */
export type RecordPoint = { revision: number; mark: string };
/** Up to where the page heard of every change, and the later points that answers were from. */
export type Relied = RecordPoint & { seen: RecordPoint[] };

/** What a cell shows of a record, and what an edit there changes. */
export type Column = {
  label: string;
  /** The fields that the cell shows. An edit conflicts only over these. */
  fields: string[];
  read: (record: RecordData) => string;
  /** What to send so that a record they saw says this. Nothing if it does already. */
  edit: (saw: RecordData, want: string) => EditField[];
};
/** What the engine has to know of a kind of record. Each block describes its own. */
export type Kind = {
  name: string;
  columns: Record<string, Column>;
  /** The fields with links to other records, such as the companies of a contact. */
  links?: string[];
};

/** Why an edit was not saved. The first ones come from the save, see `RecordProblemReason`. */
export type Problem =
  | Schemas["RecordProblemReason"]
  | Schemas["Failure"]["error"]
  | Schemas["RecordsRefused"]["error"]
  /** The database went back to a copy before it was saved. */
  | "restored";

/** Without a point if nothing changed. */
type Saved =
  | ({ version: number } & Partial<RecordPoint>)
  | { problem: Problem; has?: RecordName | undefined };
/** `linked` are the records that those link to. */
export type Records = RecordPoint & { records: RecordData[]; linked: RecordData[] };
/** What the engine asks the server for. Nothing comes back when it did not answer. */
export type Requests = {
  list: (query: Query, cursor?: string) => Promise<Schemas["RecordList"] | undefined>;
  ids: (query: Query, cursor?: string) => Promise<Schemas["RecordIds"] | undefined>;
  /** Up to 100 at a time. */
  read: (ids: string[]) => Promise<Records | undefined>;
  save: (
    operation: string,
    kind: string,
    id: string,
    edit: EditField[],
  ) => Promise<Saved | undefined>;
  history: (id: string) => Promise<Change[] | undefined>;
};

/** Which list it is. */
export type Query = { kind: string };
