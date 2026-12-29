// PROTOTYPE ONLY. What the CRM knows and everything that can be done to it. One store in memory:
// every change goes through `commit`, which names who did it and can take it back.
//
// This file, schema.ts, derive.ts, dates.ts, bridge.ts and seed/ never import from ../../data.ts,
// because data.ts reads the CRM's records from bridge.ts.
import { useSyncExternalStore } from "react";

import { looksOnly } from "../../nav";
import { store as shell, useProto, type ProtoState } from "../../state";
import { addMonths, NOW, TODAY } from "./dates";
import { inOrder, listOf, MANY, manyOf } from "./many";
import { currencyOf, isMoney, rateOf, showCurrency, TITLE_AT } from "./schema";
import { seedFor } from "./seed";

// ---------------------------------------------------------------- what there is

/** The kinds of record. A contact keeps the ref "person:…" that other blocks link to. */
export type Kind = "company" | "person" | "deal";
/** "company:halden". Unique in a workspace. */
export type Ref = string;
/** A one-off amount, a monthly amount and for how many months. */
export type Money = {
  once: number;
  monthly: number;
  months: number;
  /** Where it is not the workspace's, such as "GBP". */
  currency?: string;
  /** What one of it was worth on the day the deal was won or lost. Until then the rate moves. */
  rate?: number;
};
export type Value = string | number | boolean | string[] | Money | null | undefined;

export type Tone = "blue" | "amber" | "green" | "red" | "violet" | "teal" | "slate";
/** The colours of options and stages, in the order new ones get them. */
export const TONES: Tone[] = ["slate", "blue", "violet", "amber", "teal", "green", "red"];
export type Option = { id: string; name: string; tone?: Tone };
/** `target` is how many days a deal should stay in the stage at most. */
export type Stage = Option & {
  chance?: number;
  target?: number;
  end?: "won" | "lost";
};

/** Who changed something. An agent acts for its person, an import is named after its file. */
export type Who = {
  type: "person" | "agent" | "import" | "block" | "automation" | "mailbox";
  name: string;
  /** The block it came from, by id, when another block did it. */
  block?: string;
  /** What an agent did for one request belongs together, so it can go back together. */
  run?: string;
  /** What it was asked to do. */
  asked?: string;
};

export type Rec = {
  ref: Ref;
  kind: Kind;
  name: string;
  /** By field id, see schema.ts. */
  values: Record<string, Value>;
  /** Records of other blocks that belong to it. */
  links?: string[];
  created: string;
  by: Who;
  /** Since when a deal is in its stage. */
  stageSince?: string;
  /** Where a deal stands in its column, once somebody put it there. */
  rank?: number;
  /** What a contact does in a deal, by ref. The names are in `config.roles`. */
  roles?: Record<Ref, string>;
  /** The job titles of a contact at companies that are not the main one. */
  titles?: Record<Ref, string>;
  /** The last contact from mail that was taken out when a member left. */
  met?: string;
  /** Why a deal that is open again was lost before. */
  lostBefore?: { reason?: string; note?: string; on: string; from?: string };
  /** In the trash since then. */
  deleted?: string;
  /** It was merged into this record, which answers for it. */
  merged?: Ref;
};

export type Task = {
  id: string;
  title: string;
  due?: string | undefined;
  owner: string;
  about: Ref[];
  done?: string | undefined;
  /** It asks to try a lost deal again. */
  again?: boolean;
  /** It asks to renew a won deal before it ends. */
  renew?: boolean;
  created: string;
  by: Who;
};
export type Note = {
  id: string;
  title: string;
  body: string;
  about: Ref[];
  /** The list it was written from. */
  list?: string;
  /** The meeting it was written for. */
  meeting?: string;
  created: string;
  updated: string;
  by: Who;
};
export type Email = {
  id: string;
  thread: string;
  subject: string;
  body: string;
  /** Usernames of members or refs of contacts. */
  from: string;
  to: string[];
  cc?: string[];
  files?: { name: string; size: string }[] | undefined;
  at: string;
  /** The address of a contact it went to, where it is not the main one. */
  addresses?: Record<Ref, string> | undefined;
  /** The member whose mailbox it is in, and what colleagues see of it. */
  mailbox: string;
  shared: "all" | "subject";
  /** Colleagues who asked to read it. */
  asked?: string[];
};
export type Meeting = {
  id: string;
  title: string;
  start: string;
  minutes: number;
  with: string[];
  place: string;
  about?: Ref[];
  summary?: string;
  /** The record of the Booking block it belongs to. */
  booking?: string;
  /** Somebody wrote it down by hand, so it is in no calendar. */
  logged?: "call" | "meeting";
};
export type FileItem = {
  id: string;
  name: string;
  size: string;
  about: Ref[];
  at: string;
  by: Who;
  /** What was dropped here, for a look at it. */
  url?: string;
};
/** One line of history. `field` with `from` and `to` is a change that can be taken back. */
export type Entry = {
  id: string;
  ref: Ref;
  at: string;
  who: Who;
  what: "created" | "changed" | "merged" | "deleted" | "restored" | "listed" | "unlisted" | "block";
  field?: string;
  from?: Value;
  to?: Value;
  /** For a list, and for what another block did: "replied to Seed-stage fintech intro". */
  text?: string;
  list?: string;
  undone?: boolean;
  undoneBy?: Who;
  /** This line only took that one back. */
  undoes?: string;
  /** The change that merged the two, by which it goes back. */
  commit?: string;
};
/** A list, note, task or file in the trash, as it was. */
export type Gone = {
  id: string;
  at: "lists" | "notes" | "tasks" | "files";
  name: string;
  thing: CrmList | Note | Task | FileItem;
  deleted: string;
};

export type FieldType =
  | "text"
  | "long"
  | "number"
  | "money"
  | "value"
  | "date"
  | "select"
  | "multi"
  | "status"
  | "user"
  | "record"
  | "records"
  | "email"
  | "phone"
  | "link"
  | "check"
  | "rating"
  | "strength"
  | "step"
  | "days";

export type Field = {
  id: string;
  name: string;
  type: FieldType;
  /** For select, multi and status. A deal's stage takes the pipeline's own. */
  options?: Option[];
  /** Which records it points to. */
  to?: Kind;
  /** Worked out, so nobody types it. */
  computed?: boolean;
  /** A date that is never ahead, such as the day something was created. */
  behind?: boolean;
  /** The team added it. */
  own?: boolean;
  /** Asked for when somebody adds a record, because the team wants it filled in. */
  ask?: boolean;
  width?: number;
};

export type Op =
  | "is"
  | "not"
  | "has"
  | "empty"
  | "filled"
  | "over"
  | "under"
  | "before"
  | "after"
  | "past"
  | "coming"
  | "during";
/** One condition, or with `parts` a group of them, of which all or any have to be true. */
export type Filter = {
  id: string;
  field: string;
  op: Op;
  value: Value;
  parts?: Filter[];
  match?: Match;
  /** Those that say nothing fit too, such as contacts nobody ever wrote to. */
  orEmpty?: boolean;
};
export type Match = "all" | "any";
export type Sort = { field: string; dir: "up" | "down" };
export type Calc = "count" | "sum" | "average" | "share" | "empty" | "filled";
export type Column = { field: string; width?: number };

/** "companies", "contacts", "deals", or a list as "list-<id>". It is the page's section too. */
export type PageId = string;
export type View = {
  id: string;
  page: PageId;
  name: string;
  scope: "everyone" | "mine";
  layout: "table" | "board";
  filters: Filter[];
  /** Whether a record has to fit every filter, which it does unless it says so, or any of them. */
  match?: Match;
  /** The rows stand in groups by this field, and a board has a lane for each of its options. */
  group?: string | undefined;
  sort: Sort[];
  columns: Column[];
  calcs: Record<string, Calc>;
  /** What a card of the deals' board shows, where it is not the usual. */
  card?: string[] | undefined;
  /** One that comes with the CRM. */
  ready?: boolean;
  order: number;
};

export type ListEntry = {
  id: string;
  ref: Ref;
  stage: string;
  since: string;
  values: Record<string, Value>;
  added: string;
  by: Who;
};
export type CrmList = {
  id: string;
  name: string;
  of: Kind;
  stages: Stage[];
  fields: Field[];
  entries: ListEntry[];
  created: string;
  order: number;
};

export type Config = {
  stages: Stage[];
  statuses: Option[];
  sources: Option[];
  dealTypes: Option[];
  lostReasons: Option[];
  /** What a contact can be in a deal. */
  roles: Option[];
  /** Fields the team added, by kind. */
  fields: Record<Kind, Field[]>;
  /** The view a page opens with, when somebody chose one. */
  first?: Record<PageId, string>;
  /** The views of a page in the order somebody gave them. */
  viewOrder?: Record<PageId, string[]>;
  /** Views the CRM came with and somebody deleted. */
  gone?: string[];
  /** Pairs that look alike and are not the same, as "company:a company:b". */
  apart?: string[];
  /** In which everything is added up, such as "EUR", which it is without one. */
  currency?: string;
  /** The others the team uses. A rate that somebody typed stands instead of that of the day. */
  currencies?: { id: string; rate?: number }[];
  /** What the CRM does by itself, see connect/crm-settings.tsx. */
  rules?: {
    wonMakesCustomer: boolean;
    leads: string;
    bookedStartsDeal: boolean;
    hostOwns: boolean;
  };
};
export type ImportRun = {
  id: string;
  file: string;
  at: string;
  made: number;
  updated: number;
  commit: string;
  /** What it brought, for the history of imports. */
  kind?: Kind;
  list?: string | undefined;
  skipped?: number;
  failed?: { row: number; text: string }[];
  /** Everything it made or changed was taken back then. */
  undone?: string;
};

export type Data = {
  records: Record<Ref, Rec>;
  tasks: Record<string, Task>;
  notes: Record<string, Note>;
  emails: Record<string, Email>;
  meetings: Record<string, Meeting>;
  files: Record<string, FileItem>;
  history: Record<string, Entry>;
  lists: Record<string, CrmList>;
  views: Record<string, View>;
  imports: Record<string, ImportRun>;
  trash: Record<string, Gone>;
  config: { all: Config };
};

// ---------------------------------------------------------------- the store

type Patch = { at: keyof Data; key: string; before: unknown; after: unknown };
export type Commit = { id: string; label: string; who: Who; patches: Patch[]; undone?: boolean };
type Book = { data: Data; commits: Commit[] };

/** Every workspace has a CRM of its own, and so has each state of the "Records" tweak. */
const books = new Map<string, Book>();
const listeners = new Set<() => void>();
let version = 0;
let counter = 0;
export const newId = (prefix: string): string => `${prefix}-${String((counter += 1))}`;

const ME: Who = { type: "person", name: "Mara Voss" };
export const me = (): Who => ME;
/** The username of whoever is at the keyboard, which `owner` fields hold. */
export const MY_ID = "mara";
export const AGENT: Who = { type: "agent", name: "Claude Code" };

function bookKey(s: Pick<ProtoState, "ws" | "tweaks">): string {
  const state = s.tweaks.scenario === "first" ? "empty" : (s.tweaks.crmData ?? "months");
  return `${s.ws}/${state}`;
}

function bookOf(key: string): Book {
  let book = books.get(key);
  if (!book) {
    const [ws = "", state = ""] = key.split("/");
    book = { data: seedFor(ws, state), commits: [] };
    books.set(key, book);
  }
  return book;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The CRM of a workspace, for reading outside a component. */
export const crmOf = (ws: string): Data => bookOf(bookKey({ ws, tweaks: shell.get().tweaks })).data;
export const crm = (): Data => bookOf(bookKey(shell.get())).data;

const without = new WeakMap<Data, Map<string, Data>>();
/** Without your mailbox there is no mail and no calendar of yours, only what was written down. */
function seenWith(data: Data, mailbox: string): Data {
  if (mailbox === "connected") return data;
  // What was read before the permission was lost is still there, and only the last day is missing.
  const before = (when: string) => mailbox === "lost" && when < NOW.replace("-16T", "-15T");
  const kept = without.get(data) ?? new Map<string, Data>();
  without.set(data, kept);
  const found = kept.get(mailbox);
  if (found) return found;
  const colleagues = (who: string[]) =>
    mailbox === "off" && who.some((one) => !one.includes(":") && one !== MY_ID);
  const only = <T>(all: Record<string, T>, test: (one: T) => boolean) =>
    Object.fromEntries(Object.entries(all).filter(([, one]) => test(one)));
  const seen: Data = {
    ...data,
    emails: only(
      data.emails,
      (mail) => before(mail.at) || (mail.mailbox !== MY_ID && mailbox !== "unset"),
    ),
    history: only(data.history, (entry) => entry.who.type !== "mailbox"),
    meetings: only(
      data.meetings,
      (one) =>
        mailbox === "lost" ||
        one.logged !== undefined ||
        one.booking !== undefined ||
        colleagues(one.with),
    ),
  };
  kept.set(mailbox, seen);
  return seen;
}

/** Everything in the CRM that is open. The object is new after each change and stable between. */
export function useCrm(): Data {
  const key = useProto(bookKey);
  const mailbox = useProto((s) => s.tweaks.crmMail ?? "connected");
  const data = useSyncExternalStore(subscribe, () => seenWith(bookOf(key).data, mailbox));
  showCurrency(data.config.all);
  return data;
}
/** Goes up with every change, for what is worked out elsewhere, such as the counts in the list. */
export const useCrmVersion = (): number => useSyncExternalStore(subscribe, () => version);

type Draft = Partial<{ [K in keyof Data]: Data[K] }>;

/** What a change may touch. `set` replaces one thing, `drop` removes it, `log` adds history. */
class Change {
  readonly next: Draft = {};
  readonly data: Data;
  readonly who: Who;
  /** What undoes it. */
  readonly id = newId("c");
  constructor(data: Data, who: Who) {
    this.data = data;
    this.who = who;
  }
  all<K extends keyof Data>(key: K): Data[K] {
    return this.next[key] ?? this.data[key];
  }
  set<K extends keyof Data>(key: K, id: string, value: Data[K][keyof Data[K]]): void {
    this.next[key] = { ...this.all(key), [id]: value };
  }
  drop(key: Exclude<keyof Data, "config">, id: string): void {
    const { [id]: _gone, ...rest } = this.all(key) as Record<string, unknown>;
    (this.next as Record<string, unknown>)[key] = rest;
  }
  log(entry: Omit<Entry, "id" | "at" | "who">): void {
    const id = newId("h");
    this.set("history", id, { ...entry, id, at: stamp(), who: this.who });
  }
}

/** The same minute for everything, with a running number so that the newest still comes first. */
let ticks = 0;
export const stamp = (): string => `${NOW}:${String((ticks += 1)).padStart(5, "0")}`;

/** Do something to the CRM. Returns the id with which `undo` takes it back. */
export function commit(label: string, work: (change: Change) => void, who: Who = me()): string {
  const book = bookOf(bookKey(shell.get()));
  const change = new Change(book.data, who);
  work(change);
  const patches: Patch[] = [];
  for (const [name, after] of Object.entries(change.next)) {
    const at = name as keyof Data;
    const before = book.data[at] as Record<string, unknown>;
    const now = after as Record<string, unknown>;
    for (const key of new Set([...Object.keys(before), ...Object.keys(now)]))
      if (before[key] !== now[key]) patches.push({ at, key, before: before[key], after: now[key] });
  }
  const { id } = change;
  if (patches.length === 0) return id;
  // A Viewer keeps views of their own, and nothing else. No id says that nothing happened.
  // Who may read their emails is theirs to say as well.
  const own = ({ at, before, after }: Patch) =>
    at === "history" ||
    (at === "emails" && before !== undefined) ||
    (at === "views" && [before, after].every((view) => !view || (view as View).scope === "mine"));
  if (who.type === "person" && looksOnly() && !patches.every(own)) return "";
  book.data = { ...book.data, ...change.next } as Data;
  book.commits.push({ id, label, who, patches });
  tell();
  return id;
}

function tell() {
  version += 1;
  for (const listener of listeners) listener();
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Put back what a change replaced, and keep whatever somebody changed after it. */
function rewind(now: unknown, before: unknown, after: unknown): unknown {
  if (now === after || !isObject(now) || !isObject(before) || !isObject(after)) return before;
  const result = { ...now };
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (before[key] === after[key]) continue;
    const back =
      now[key] === after[key]
        ? before[key]
        : isObject(now[key])
          ? rewind(now[key], before[key], after[key])
          : now[key];
    if (back === undefined) delete result[key];
    else result[key] = back;
  }
  return result;
}

/** The last change that you made and did not take back. */
export const lastCommit = (): string | undefined =>
  bookOf(bookKey(shell.get())).commits.findLast(
    (entry) => !entry.undone && ["person", "import"].includes(entry.who.type),
  )?.id;

/** Take one change back. Returns what it was, or nothing when it is back already. */
export function undo(id: string): string | undefined {
  const book = bookOf(bookKey(shell.get()));
  const found = book.commits.find((entry) => entry.id === id && !entry.undone);
  if (!found) return undefined;
  found.undone = true;
  book.data = rewound(book.data, found.patches);
  tell();
  return found.label;
}

function rewound(from: Data, patches: Patch[]): Data {
  const data = { ...from } as Record<keyof Data, Record<string, unknown>>;
  for (const { at, key, before, after } of patches) {
    const table = { ...data[at] };
    const back = rewind(table[key], before, after);
    if (back === undefined) delete table[key];
    else table[key] = back;
    data[at] = table;
  }
  return data as unknown as Data;
}

/**
 * Take back everything an agent did for one request. What somebody changed after it stays, the lines
 * in the history stay and say so, and it is a change like any other, so it can be undone too.
 */
export function undoRun(run: string): string {
  const book = bookOf(bookKey(shell.get()));
  const mine = book.commits.filter((entry) => entry.who.run === run && !entry.undone);
  const back = mine.reduceRight((data, entry) => rewound(data, entry.patches), book.data);
  return commit("Took back what an agent did", (change) => {
    for (const name of Object.keys(back) as (keyof Data)[]) {
      if (name === "history" || name === "config") continue;
      const [now, then] = [change.all(name), back[name]];
      for (const key of new Set([...Object.keys(now), ...Object.keys(then)]))
        if (then[key] === undefined) change.drop(name, key);
        else if (now[key] !== then[key]) change.set(name, key, then[key]);
    }
    for (const line of Object.values(change.all("history")))
      if (line.who.run === run && !line.undone)
        change.set("history", line.id, { ...line, undone: true, undoneBy: change.who });
  });
}

// ---------------------------------------------------------------- records

export const kindOf = (ref: Ref): Kind => ref.slice(0, ref.indexOf(":")) as Kind;
/** What a kind is called. */
export const KIND_NAME: Record<Kind, { one: string; many: string; page: PageId }> = {
  company: { one: "company", many: "companies", page: "companies" },
  person: { one: "contact", many: "contacts", page: "contacts" },
  deal: { one: "deal", many: "deals", page: "deals" },
};
export const kindOnPage = (page: PageId, data: Data): Kind =>
  page === "contacts"
    ? "person"
    : page === "deals"
      ? "deal"
      : (data.lists[page.replace(/^list-/, "")]?.of ?? "company");

/** A record by its ref. One that was merged away answers as the record it became. */
export function recordIn(data: Data, ref: Ref | undefined): Rec | undefined {
  const found = ref ? data.records[ref] : undefined;
  return found?.merged ? recordIn(data, found.merged) : found;
}

/** The records of a kind that are not in the trash. */
export const recordsOf = (data: Data, kind: Kind): Rec[] =>
  Object.values(data.records).filter(
    (record) => record.kind === kind && !record.deleted && !record.merged,
  );

export const same = (a: Value, b: Value): boolean =>
  a === b || (blank(a) && blank(b)) || JSON.stringify(a) === JSON.stringify(b);
export const blank = (value: Value): boolean =>
  value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length);

function write(change: Change, ref: Ref, field: string, value: Value): void {
  const record = change.all("records")[ref];
  if (!record) return;
  if (field === "stage") return step(change, ref, String(value));
  if (record.kind === "person") {
    if (field.startsWith(TITLE_AT)) return entitle(change, record, field, value);
    if (field in MANY) return order(change, record, field, listOf(value));
    // Another main one, while those beside it stay.
    const many = manyOf(field);
    if (many && record.values[many]) {
      const [, ...rest] = inOrder(record.values, many);
      return order(change, record, many, [...listOf(value), ...rest]);
    }
  }
  const from = field === "name" ? record.name : record.values[field];
  if (same(from, value)) return;
  change.set(
    "records",
    ref,
    field === "name"
      ? { ...record, name: String(value) }
      : { ...record, values: { ...record.values, [field]: value } },
  );
  change.log({ ref, what: "changed", field, from, to: value });
  if (record.kind === "deal" && field === "value") settle(change, ref);
}

/** All addresses, numbers or companies of a contact. The first is the main one. */
function order(change: Change, record: Rec, many: string, all: string[]): void {
  const one = MANY[many];
  const from = inOrder(record.values, many);
  const to = [...new Set(all)];
  if (!one || same(from, to)) return;
  const { [many]: _list, ...values } = record.values;
  values[one] = to[0] ?? null;
  if (to.length > 1) values[many] = to;
  const next: Rec = { ...record, values };
  const [was, is] = [from[0], to[0]];
  // Every company has its own job title, so another main one brings its title along.
  if (many === "companies" && was && is && was !== is && from.includes(is)) {
    const { [is]: title, ...titles } = record.titles ?? {};
    const old = record.values.title;
    values.title = title ?? null;
    next.titles = { ...titles, ...(typeof old === "string" ? { [was]: old } : {}) };
  }
  change.set("records", record.ref, next);
  change.log({ ref: record.ref, what: "changed", field: many, from, to });
}
function entitle(change: Change, record: Rec, field: string, value: Value): void {
  const company = field.slice(TITLE_AT.length);
  const { [company]: from, ...titles } = record.titles ?? {};
  const to = typeof value === "string" ? value.trim() : "";
  if ((from ?? "") === to) return;
  change.set("records", record.ref, {
    ...record,
    titles: to ? { ...titles, [company]: to } : titles,
  });
  change.log({ ref: record.ref, what: "changed", field, from, to: to || null });
}

/** Change one field of one record. */
export const setField = (ref: Ref, field: string, value: Value, who?: Who): string =>
  commit(`Changed ${nameOf(ref)}`, (change) => write(change, ref, field, value), who);

/** Many values at once, of records and of a list, such as a block of cells that was pasted. */
export type CellChange = { ref: Ref; field: string; value: Value; list?: string | undefined };
export const setCells = (label: string, cells: CellChange[], who?: Who): string =>
  commit(
    label,
    (change) => {
      for (const { ref, field, value, list } of cells)
        if (list) enlist(change, list, [{ ref, values: { [field]: value } }]);
        else write(change, ref, field, value);
    },
    who,
  );

const nameOf = (ref: Ref) => recordIn(crm(), ref)?.name ?? "a record";
const slug = (name: string) =>
  name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32);

export type NewRecord = {
  kind: Kind;
  name: string;
  values?: Record<string, Value>;
  links?: string[];
};

export function make(change: Change, { kind, name, values = {}, links }: NewRecord): Ref {
  const ref = `${kind}:${slug(name) || "new"}-${newId("n").slice(2)}`;
  const stage = values.stage ?? change.all("config").all.stages[0]?.id;
  change.set("records", ref, {
    ref,
    kind,
    name,
    values: {
      owner: MY_ID,
      ...(kind === "company" ? { status: "prospect" } : {}),
      ...values,
      ...(kind === "deal" ? { stage } : {}),
    },
    created: stamp(),
    by: change.who,
    ...(links ? { links } : {}),
    ...(kind === "deal" ? { stageSince: TODAY } : {}),
  });
  change.log({ ref, what: "created" });
  return ref;
}

/** Make a record. Whoever makes it owns it. Returns its ref. */
export function createRecord(record: NewRecord, who?: Who): Ref {
  let ref = "";
  commit(`Added ${record.name}`, (change) => (ref = make(change, record)), who);
  return ref;
}

/**
 * Make many at once, for an import or pasted names. One change, so one undo. With `run` it is kept
 * as an import, and `changes` are values of records that were there already.
 */
export function createMany(
  label: string,
  records: NewRecord[],
  options: {
    who?: Who;
    run?: { file: string } & Partial<Pick<ImportRun, "kind" | "list" | "skipped" | "failed">>;
    changes?: { ref: Ref; values: Record<string, Value> }[];
    /** Done first in the same change, such as fields the records need. */
    before?: (change: Change) => void;
    /** What goes into lists with it, with the values of the list. */
    lists?: Record<string, { ref: Ref; values?: Record<string, Value> }[]>;
  } = {},
): { refs: Ref[]; commit: string } {
  const refs: Ref[] = [];
  const { who, run, changes = [] } = options;
  const id = commit(
    label,
    (change) => {
      options.before?.(change);
      // "#3" as a value is the fourth of the records made here, such as a contact's new company.
      const real = (value: Value): Value =>
        typeof value === "string" && /^#\d+$/.test(value) ? refs[Number(value.slice(1))] : value;
      const linked = (values: Record<string, Value>) =>
        Object.fromEntries(Object.entries(values).map(([field, value]) => [field, real(value)]));
      for (const record of records)
        refs.push(make(change, { ...record, values: linked(record.values ?? {}) }));
      for (const { ref, values } of changes)
        for (const [field, value] of Object.entries(linked(values)))
          write(change, ref, field, value);
      for (const [list, entries] of Object.entries(options.lists ?? {}))
        enlist(
          change,
          list,
          entries.map((entry) => ({ ...entry, ref: String(real(entry.ref)) })),
        );
      if (!run) return;
      const key = newId("import");
      change.set("imports", key, {
        id: key,
        ...run,
        at: stamp(),
        made: records.length,
        updated: changes.length,
        commit: change.id,
      });
    },
    who,
  );
  return { refs, commit: id };
}

/** To the trash, where a record stays for 30 days. */
export const deleteRecords = (refs: Ref[], who?: Who): string =>
  commit(
    refs.length === 1
      ? `Deleted ${nameOf(refs[0] ?? "")}`
      : `Deleted ${String(refs.length)} records`,
    (change) => {
      for (const ref of refs) {
        const record = change.all("records")[ref];
        if (!record) continue;
        change.set("records", ref, { ...record, deleted: stamp() });
        change.log({ ref, what: "deleted" });
      }
    },
    who,
  );

export const restoreRecords = (refs: Ref[], who?: Who): string =>
  commit(
    `Restored ${String(refs.length)} records`,
    (change) => {
      for (const ref of refs) {
        const record = change.all("records")[ref];
        if (!record) continue;
        const { deleted: _deleted, ...rest } = record;
        change.set("records", ref, rest);
        change.log({ ref, what: "restored" });
      }
    },
    who,
  );

/** To the trash, where it stays as it was for 30 days, like a record. */
function discard(change: Change, at: Gone["at"], id: string): void {
  const thing = change.all(at)[id];
  if (!thing) return;
  const name =
    "name" in thing ? thing.name : thing.title || ("body" in thing ? "Untitled note" : "Task");
  change.drop(at, id);
  change.set("trash", id, { id, at, name, thing, deleted: stamp() });
}
/** How many things are in the trash: records, and lists, notes, tasks and files. */
export const inTrash = (data: Data): number =>
  Object.values(data.records).filter((rec) => rec.deleted && !rec.merged).length +
  Object.keys(data.trash).length;
export const bringBack = (id: string): string =>
  commit("Brought something back", (change) => {
    const gone = change.all("trash")[id];
    if (!gone) return;
    change.drop("trash", id);
    change.set(gone.at, id, gone.thing);
  });
export const eraseGone = (id: string): string =>
  commit("Erased something", (change) => change.drop("trash", id));

/**
 * For good and everywhere, for requests about somebody's privacy. In the product only the address of
 * somebody who opted out is kept, so that nobody writes to them again.
 */
export function eraseRecord(ref: Ref): void {
  commit(`Erased ${nameOf(ref)}`, (change) => {
    const rest = (refs: Ref[]) => refs.filter((one) => one !== ref);
    change.drop("records", ref);
    for (const table of ["tasks", "notes", "files"] as const)
      for (const item of Object.values(change.all(table)))
        if (item.about.includes(ref)) {
          if (item.about.length === 1) change.drop(table, item.id);
          else change.set(table, item.id, { ...item, about: rest(item.about) });
        }
    for (const gone of Object.values(change.all("trash")))
      if ("about" in gone.thing && gone.thing.about.every((one) => one === ref))
        change.drop("trash", gone.id);
    for (const mail of Object.values(change.all("emails"))) {
      if (mail.from === ref || (mail.to.length === 1 && mail.to[0] === ref))
        change.drop("emails", mail.id);
      else if (mail.to.includes(ref) || mail.cc?.includes(ref))
        change.set("emails", mail.id, {
          ...mail,
          to: rest(mail.to),
          ...(mail.cc ? { cc: rest(mail.cc) } : {}),
        });
    }
    for (const meeting of Object.values(change.all("meetings")))
      if (meeting.with.includes(ref) || meeting.about?.includes(ref))
        change.set("meetings", meeting.id, {
          ...meeting,
          with: rest(meeting.with),
          ...(meeting.about ? { about: rest(meeting.about) } : {}),
        });
    for (const list of Object.values(change.all("lists")))
      if (list.entries.some((entry) => entry.ref === ref))
        change.set("lists", list.id, {
          ...list,
          entries: list.entries.filter((entry) => entry.ref !== ref),
        });
    for (const deal of Object.values(change.all("records"))) {
      const { contacts } = deal.values;
      if (Array.isArray(contacts) && contacts.includes(ref))
        change.set("records", deal.ref, {
          ...deal,
          values: { ...deal.values, contacts: rest(contacts) },
        });
    }
    for (const entry of Object.values(change.all("history")))
      if (entry.ref === ref) change.drop("history", entry.id);
  });
  // No earlier undo may bring it back.
  const { commits } = bookOf(bookKey(shell.get()));
  const last = commits.at(-1);
  if (last) last.undone = true;
  const theirs = ({ at, key, before, after }: Patch) =>
    key === ref || (at === "history" && ((after ?? before) as Entry | undefined)?.ref === ref);
  for (const entry of commits) {
    entry.patches = entry.patches.filter((patch) => !theirs(patch));
    if (entry.patches.length === 0) entry.undone = true;
  }
}

/** Make one record of two. `values` are those that win. Everything of `gone` moves to `kept`. */
export const mergeRecords = (
  kept: Ref,
  gone: Ref,
  values: Record<string, Value>,
  name?: string,
  who?: Who,
): string =>
  commit(
    `Merged ${nameOf(gone)} into ${nameOf(kept)}`,
    (change) => {
      const [to, from] = [change.all("records")[kept], change.all("records")[gone]];
      if (!to || !from) return;
      const links = [...new Set([...(to.links ?? []), ...(from.links ?? [])])];
      const all: Record<string, Value> = { ...from.values, ...to.values, ...values };
      // Nothing is lost of what a contact can have several of. The chosen one is the main one.
      if (to.kind === "person")
        for (const [many, one] of Object.entries(MANY)) {
          const list = [
            ...new Set([
              ...listOf(all[one]),
              ...inOrder(to.values, many),
              ...inOrder(from.values, many),
            ]),
          ];
          if (list.length > 1) all[many] = list;
        }
      const titles = { ...from.titles, ...to.titles };
      for (const { company, title } of [from.values, to.values])
        if (typeof company === "string" && company !== all.company && typeof title === "string")
          titles[company] = title;
      change.set("records", kept, {
        ...to,
        name: name ?? to.name,
        values: all,
        links,
        ...(Object.keys(titles).length > 0 ? { titles } : {}),
      });
      change.set("records", gone, { ...from, merged: kept });
      const swap = (refs: Ref[]) => [...new Set(refs.map((ref) => (ref === gone ? kept : ref)))];
      for (const record of Object.values(change.all("records"))) {
        if (record.ref === gone) continue;
        const { company, companies, contacts } = record.values;
        const moved = {
          ...(company === gone ? { company: kept } : {}),
          ...(Array.isArray(companies) && companies.includes(gone)
            ? { companies: swap(companies) }
            : {}),
          ...(Array.isArray(contacts) && contacts.includes(gone)
            ? { contacts: swap(contacts) }
            : {}),
        };
        const { [gone]: title, ...titles } = record.titles ?? {};
        if (Object.keys(moved).length > 0)
          change.set("records", record.ref, {
            ...record,
            values: { ...record.values, ...moved },
            ...(title ? { titles: { [kept]: title, ...titles } } : {}),
          });
      }
      for (const table of ["tasks", "notes", "files"] as const)
        for (const item of Object.values(change.all(table)))
          if (item.about.includes(gone))
            change.set(table, item.id, { ...item, about: swap(item.about) });
      for (const mail of Object.values(change.all("emails")))
        if (mail.from === gone || mail.to.includes(gone))
          change.set("emails", mail.id, {
            ...mail,
            from: mail.from === gone ? kept : mail.from,
            to: swap(mail.to),
          });
      for (const meeting of Object.values(change.all("meetings")))
        if (meeting.with.includes(gone) || meeting.about?.includes(gone))
          change.set("meetings", meeting.id, {
            ...meeting,
            with: swap(meeting.with),
            ...(meeting.about ? { about: swap(meeting.about) } : {}),
          });
      for (const list of Object.values(change.all("lists")))
        if (list.entries.some((entry) => entry.ref === gone)) {
          // In the same list both of them become one line, the one that is kept.
          const both = list.entries.some((entry) => entry.ref === kept);
          change.set("lists", list.id, {
            ...list,
            entries: both
              ? list.entries.filter((entry) => entry.ref !== gone)
              : list.entries.map((entry) => (entry.ref === gone ? { ...entry, ref: kept } : entry)),
          });
        }
      change.log({ ref: kept, what: "merged", text: from.name, commit: change.id });
    },
    who,
  );

/** A merge goes back until somebody changes the record that was kept. */
export function canUnmerge(data: Data, entry: Entry): boolean {
  if (entry.what !== "merged" || !entry.commit || entry.undone) return false;
  return !Object.values(data.history).some(
    (one) =>
      one.ref === entry.ref &&
      one.at > entry.at &&
      !one.undone &&
      !one.undoes &&
      ["changed", "merged", "deleted"].includes(one.what),
  );
}
/** Two records again, from the history. The line stays and says that it was undone. */
export function unmerge(id: string): string {
  const book = bookOf(bookKey(shell.get()));
  const entry = book.data.history[id];
  const merge = book.commits.find((one) => one.id === entry?.commit && !one.undone);
  if (!entry || !merge || !canUnmerge(book.data, entry)) return "";
  const back = rewound(book.data, merge.patches);
  return commit(`Took the merge with ${entry.text ?? "a record"} back`, (change) => {
    for (const { at, key } of merge.patches) {
      if (at === "history" || at === "config") continue;
      const then = back[at][key];
      if (then === undefined) change.drop(at, key);
      else change.set(at, key, then);
    }
    change.set("history", id, { ...entry, undone: true, undoneBy: change.who });
  });
}

// ---------------------------------------------------------------- deals

export const stageOf = (data: Data, id: Value): Stage | undefined =>
  data.config.all.stages.find((stage) => stage.id === id);
export const isOpen = (data: Data, deal: Rec): boolean => !stageOf(data, deal.values.stage)?.end;

/** Moving a deal. Won makes its company a customer. Open again, it keeps the old reason in its history. */
function step(change: Change, ref: Ref, stage: string, extra: Record<string, Value> = {}): void {
  const deal = change.all("records")[ref];
  if (!deal || deal.values.stage === stage) return;
  const target = change.all("config").all.stages.find((entry) => entry.id === stage);
  const values: Record<string, Value> = { ...deal.values, stage, ...extra };
  delete values.pausedUntil;
  const { rank: _rank, ...rest } = deal;
  const before = change.all("config").all.stages.find((entry) => entry.id === deal.values.stage);
  if (before?.end === "lost" && target?.end !== "lost") {
    const { lostReason, lostNote, closed } = deal.values;
    rest.lostBefore = {
      on: typeof closed === "string" ? closed : (deal.stageSince ?? TODAY),
      ...(typeof lostReason === "string" ? { reason: lostReason } : {}),
      ...(typeof lostNote === "string" ? { note: lostNote } : {}),
    };
    // It is being tried again, so the task that asked for it is done.
    for (const task of Object.values(change.all("tasks")))
      if (task.again && !task.done && task.about.includes(ref))
        change.set("tasks", task.id, { ...task, done: stamp() });
  }
  // Open again, so its currency moves with the rate of the day once more.
  if (!target?.end && isMoney(values.value)) {
    const { rate: _rate, ...money } = values.value;
    values.value = money;
  }
  if (target?.end) values.closed = TODAY;
  else {
    delete values.closed;
    // Open again, so the day it was expected before says nothing any more.
    if (before?.end && typeof values.close === "string" && values.close < TODAY)
      delete values.close;
  }
  if (target?.end !== "lost") {
    delete values.lostReason;
    delete values.lostNote;
    delete values.tryAgain;
  }
  change.set("records", ref, { ...rest, values, stageSince: TODAY });
  settle(change, ref);
  change.log({ ref, what: "changed", field: "stage", from: deal.values.stage, to: stage });
  if (extra.lostReason)
    change.log({ ref, what: "changed", field: "lostReason", from: null, to: extra.lostReason });
  const becomes = change.all("config").all.rules?.wonMakesCustomer !== false;
  if (target?.end === "won" && becomes && typeof deal.values.company === "string")
    write(change, deal.values.company, "status", "customer");
}

/** The day a won deal ends, when it runs for a number of months. */
export function endOf(data: Data, deal: Rec): string | undefined {
  const { value, closed, stage } = deal.values;
  return stageOf(data, stage)?.end === "won" &&
    isMoney(value) &&
    value.monthly > 0 &&
    typeof closed === "string"
    ? addMonths(closed, value.months)
    : undefined;
}
/**
 * What follows once a deal is won or lost: the rate of its currency stops moving, and a won deal that
 * ends puts a task with its owner a month before. It follows the deal while the task is still open.
 */
function settle(change: Change, ref: Ref): void {
  const deal = change.all("records")[ref];
  if (!deal) return;
  const { value, stage } = deal.values;
  const config = change.all("config").all;
  const over = config.stages.find((one) => one.id === stage)?.end;
  if (over && isMoney(value) && value.currency && value.rate === undefined)
    change.set("records", ref, {
      ...deal,
      values: { ...deal.values, value: { ...value, rate: rateOf(config, value.currency) } },
    });
  const ends = endOf({ ...change.data, config: change.all("config") }, deal);
  const due = ends && addMonths(ends, -1);
  const task = Object.values(change.all("tasks")).find(
    (one) => one.renew && !one.done && one.about.includes(ref),
  );
  if (!due) {
    if (task) change.drop("tasks", task.id);
  } else if (task) change.set("tasks", task.id, { ...task, due });
  else if (!Object.values(change.all("tasks")).some((one) => one.renew && one.about.includes(ref)))
    addTo(change, {
      title: `Renew: ${deal.name}`,
      due,
      about: [ref],
      owner: String(deal.values.owner ?? MY_ID),
      renew: true,
    });
}

export const moveStage = (refs: Ref[], stage: string, who?: Who): string =>
  commit(
    refs.length === 1 ? `Moved ${nameOf(refs[0] ?? "")}` : `Moved ${String(refs.length)} deals`,
    (change) => refs.forEach((ref) => step(change, ref, stage)),
    who,
  );

/** Move deals to a stage and put its column in this order. */
export const placeDeals = (refs: Ref[], stage: string, order: Ref[], who?: Who): string =>
  commit(
    refs.length === 1 ? `Moved ${nameOf(refs[0] ?? "")}` : `Moved ${String(refs.length)} deals`,
    (change) => {
      for (const ref of refs) step(change, ref, stage);
      order.forEach((ref, rank) => {
        const deal = change.all("records")[ref];
        if (deal && deal.rank !== rank) change.set("records", ref, { ...deal, rank });
      });
    },
    who,
  );

/** Lost, with why and when to try again. On that day its owner has a task. */
export const loseDeals = (
  refs: Ref[],
  { reason, note, tryAgain }: { reason: string; note?: string; tryAgain?: string },
  who?: Who,
): string =>
  commit(
    refs.length === 1 ? `Lost ${nameOf(refs[0] ?? "")}` : `Lost ${String(refs.length)} deals`,
    (change) => {
      for (const ref of refs) {
        const why = {
          lostReason: reason,
          ...(note ? { lostNote: note } : {}),
          ...(tryAgain ? { tryAgain } : {}),
        };
        const before = change.all("records")[ref];
        // One that is lost already only changes its reason.
        if (before?.values.stage === "lost")
          for (const [field, value] of Object.entries({ lostNote: null, tryAgain: null, ...why }))
            write(change, ref, field, value);
        else step(change, ref, "lost", why);
        const deal = change.all("records")[ref];
        if (tryAgain && deal && before?.values.tryAgain !== tryAgain)
          addTo(change, {
            title: `Try ${deal.name} again`,
            due: tryAgain,
            about: [ref],
            owner: String(deal.values.owner ?? MY_ID),
            again: true,
          });
      }
    },
    who,
  );

/** What a contact does in a deal: decides, signs, uses it. */
export const setRole = (deal: Ref, contact: Ref, role: string | null): string =>
  commit(`Changed ${nameOf(deal)}`, (change) => {
    const record = change.all("records")[deal];
    if (!record) return;
    const { [contact]: _gone, ...roles } = record.roles ?? {};
    change.set("records", deal, {
      ...record,
      roles: role ? { ...roles, [contact]: role } : roles,
    });
  });

/** A new deal, with whoever and whatever is new about it. All of it is one change. */
export function createDeal(deal: {
  name: string;
  values: Record<string, Value>;
  /** A ref, or the name of one that does not exist yet. */
  company?: string | undefined;
  contacts?: string[];
  step?: { title: string; due?: string };
}): { ref: Ref; commit: string } {
  let ref = "";
  const known = (kind: Kind, who: string) => who.startsWith(`${kind}:`);
  const id = commit(`Added ${deal.name}`, (change) => {
    const { company: whose, contacts: whom = [], values } = deal;
    const company =
      whose && !known("company", whose) ? make(change, { kind: "company", name: whose }) : whose;
    const contacts = whom.map((who) =>
      known("person", who)
        ? who
        : make(change, { kind: "person", name: who, values: company ? { company } : {} }),
    );
    ref = make(change, {
      kind: "deal",
      name: deal.name,
      values: { ...values, contacts, ...(company ? { company } : {}) },
    });
    if (deal.step)
      addTo(change, { ...deal.step, about: [ref], owner: String(values.owner ?? MY_ID) });
  });
  return { ref, commit: id };
}

/** Take a stage out of the pipeline. Its deals go to another one. */
export const removeStage = (id: string, to?: string): string =>
  commit("Removed a stage", (change) => {
    if (to)
      for (const deal of Object.values(change.all("records")))
        if (deal.kind === "deal" && deal.values.stage === id) step(change, deal.ref, to);
    const config = change.all("config").all;
    change.set("config", "all", {
      ...config,
      stages: config.stages.filter((stage) => stage.id !== id),
    });
  });

/** Take away a reason for losing. Deals that had it get another one, or none. */
export const removeReason = (id: string, to?: string): string =>
  commit("Removed a reason", (change) => {
    for (const deal of Object.values(change.all("records")))
      if (deal.kind === "deal" && deal.values.lostReason === id)
        write(change, deal.ref, "lostReason", to ?? null);
    const config = change.all("config").all;
    change.set("config", "all", {
      ...config,
      lostReasons: config.lostReasons.filter((reason) => reason.id !== id),
    });
  });

/** Rest a deal until a day, or carry on with it. */
export const pauseDeal = (ref: Ref, until: string | null, who?: Who): string =>
  setField(ref, "pausedUntil", until, who);

// ---------------------------------------------------------------- tasks, notes, files, mail

export type NewTask = {
  title: string;
  due?: string | undefined;
  about: Ref[];
  owner?: string;
  again?: boolean;
  renew?: boolean;
};

export function addTo(change: Change, { owner = MY_ID, ...task }: NewTask): string {
  const id = newId("task");
  change.set("tasks", id, { ...task, id, owner, created: stamp(), by: change.who });
  return id;
}
export function addTask(task: NewTask, who?: Who): string {
  let id = "";
  commit(`Added “${task.title}”`, (change) => (id = addTo(change, task)), who);
  return id;
}
export const setTask = (id: string, patch: Partial<Task>, who?: Who): string =>
  commit(
    "Changed a task",
    (change) => {
      const task = change.all("tasks")[id];
      if (task) change.set("tasks", id, { ...task, ...patch });
    },
    who,
  );
/** Tick a task, or open it again. */
export const finishTask = (id: string, done = true, who?: Who): string =>
  commit(
    done ? "Finished a task" : "Opened a task again",
    (change) => {
      const task = change.all("tasks")[id];
      if (task) change.set("tasks", id, { ...task, done: done ? stamp() : undefined });
    },
    who,
  );
/** Many tasks at once, such as those somebody ticked. It is one change, so one undo. */
export const setTasks = (ids: string[], patch: Partial<Task>): string =>
  commit(`Changed ${String(ids.length)} tasks`, (change) => {
    for (const id of ids) {
      const task = change.all("tasks")[id];
      if (task) change.set("tasks", id, { ...task, ...patch });
    }
  });
export const deleteTasks = (ids: string[]): string =>
  commit(`Deleted ${String(ids.length)} tasks`, (change) => {
    for (const id of ids) discard(change, "tasks", id);
  });
export const deleteTask = (id: string): string =>
  commit("Deleted a task", (change) => discard(change, "tasks", id));

export function addNote(
  note: { title: string; body: string; about: Ref[]; list?: string; meeting?: string },
  who?: Who,
): string {
  const id = newId("note");
  commit(
    "Added a note",
    (change) => {
      const created = stamp();
      change.set("notes", id, { ...note, id, created, updated: created, by: change.who });
    },
    who,
  );
  return id;
}
export const setNote = (
  id: string,
  patch: Partial<Pick<Note, "title" | "body" | "about">>,
): string =>
  commit("Changed a note", (change) => {
    const note = change.all("notes")[id];
    if (note) change.set("notes", id, { ...note, ...patch, updated: stamp() });
  });
export const deleteNote = (id: string): string =>
  commit("Deleted a note", (change) => discard(change, "notes", id));

/** A note that was started and left without a word was never there, and there is nothing to undo. */
export function dropEmptyNote(id: string): void {
  const book = bookOf(bookKey(shell.get()));
  const note = book.data.notes[id];
  if (!note || note.body.trim()) return;
  if (note.title && note.title !== book.data.meetings[note.meeting ?? ""]?.title) return;
  const mine = book.commits.filter((entry) =>
    entry.patches.some(({ at, key }) => at === "notes" && key === id),
  );
  if (!mine.some(({ patches }) => patches.some(({ key, before }) => key === id && !before))) return;
  for (const entry of mine) entry.undone = true;
  const { [id]: _empty, ...notes } = book.data.notes;
  book.data = { ...book.data, notes };
  tell();
}

export const addFile = (file: Pick<FileItem, "name" | "size" | "about" | "url">): string =>
  commit(`Added ${file.name}`, (change) => {
    const id = newId("file");
    change.set("files", id, { ...file, id, at: stamp(), by: change.who });
  });
export const deleteFile = (id: string): string =>
  commit("Removed a file", (change) => discard(change, "files", id));

/** Send an email from your own mailbox to one person or a few. */
export const sendEmail = (mail: {
  to: Ref[];
  subject: string;
  body: string;
  thread?: string;
  cc?: Ref[];
  files?: Email["files"];
  addresses?: Email["addresses"];
}): string =>
  commit(`Sent “${mail.subject}”`, (change) => {
    const id = newId("mail");
    change.set("emails", id, {
      ...mail,
      id,
      thread: mail.thread ?? id,
      from: MY_ID,
      at: stamp(),
      mailbox: MY_ID,
      // A conversation that is open to the team stays open, and so does one with an open contact.
      shared: sharesNew(change.all("emails"), mail) ? "all" : "subject",
    });
  });
const sharesNew = (emails: Data["emails"], mail: { to: Ref[]; thread?: string }): boolean => {
  const all = Object.values(emails).filter((one) => one.mailbox === MY_ID);
  const near = mail.thread
    ? all.filter((one) => one.thread === mail.thread)
    : all.filter((one) => [one.from, ...one.to].some((who) => mail.to.includes(who)));
  return near.length > 0 && near.every((one) => one.shared === "all");
};
/** Ask a colleague to open an email, or answer such a question. */
export const askForEmails = (ids: string[], who: string, asks: boolean): string =>
  commit(asks ? "Asked to read emails" : "Answered a question", (change) => {
    for (const id of ids) {
      const mail = change.all("emails")[id];
      if (!mail) continue;
      const others = (mail.asked ?? []).filter((one) => one !== who);
      change.set("emails", id, { ...mail, asked: asks ? [...others, who] : others });
    }
  });
/** Answer everyone who asked to read a conversation: open it to the team, or not now. */
export const answerAsking = (ids: string[], open: boolean): string =>
  commit("Answered a question", (change) => {
    for (const id of ids) {
      const mail = change.all("emails")[id];
      if (mail)
        change.set("emails", id, { ...mail, asked: [], shared: open ? "all" : mail.shared });
    }
  });
/** Write down a call or a meeting that is in no calendar. */
export const logMeeting = (meeting: Omit<Meeting, "id">): string =>
  commit(meeting.logged === "call" ? "Logged a call" : "Logged a meeting", (change) => {
    const id = newId("meet");
    change.set("meetings", id, { ...meeting, id });
  });
export const setMeeting = (id: string, patch: Partial<Omit<Meeting, "id">>): string =>
  commit("Changed a meeting", (change) => {
    const meeting = change.all("meetings")[id];
    if (meeting) change.set("meetings", id, { ...meeting, ...patch });
  });
export const deleteMeeting = (id: string): string =>
  commit("Deleted a meeting", (change) => change.drop("meetings", id));
/** What colleagues see of a member's email. */
export const shareEmails = (ids: string[], shared: Email["shared"]): string =>
  commit("Changed who sees emails", (change) => {
    for (const id of ids) {
      const mail = change.all("emails")[id];
      if (mail) change.set("emails", id, { ...mail, shared });
    }
  });

// ---------------------------------------------------------------- history

/** Take back one line of history by setting the field to what it was. */
export function undoEntry(id: string): string | undefined {
  const entry = crm().history[id];
  if (!entry?.field || entry.undone) return undefined;
  const { ref, field, from } = entry;
  return commit(`Changed ${nameOf(ref)} back`, (change) => {
    const before = change.all("history");
    write(change, ref, field, from);
    for (const line of Object.values(change.all("history")))
      if (!before[line.id]) change.set("history", line.id, { ...line, undoes: id });
    change.set("history", id, { ...entry, undone: true, undoneBy: change.who });
  });
}

/** Take back several lines at once, such as what an agent did to one record. */
export const undoEntries = (ids: string[]): string =>
  commit("Took changes back", (change) => {
    for (const id of ids) {
      const entry = change.all("history")[id];
      if (!entry?.field || entry.undone) continue;
      const before = change.all("history");
      write(change, entry.ref, entry.field, entry.from);
      for (const line of Object.values(change.all("history")))
        if (!before[line.id]) change.set("history", line.id, { ...line, undoes: id });
      change.set("history", id, { ...entry, undone: true, undoneBy: change.who });
    }
  });

/** A project for a deal that was won. Projects shows it from the link, see blocks/projects.tsx. */
export const projectOf = (deal: Rec): string => `project:for-${deal.ref}`;
export const startProject = (ref: Ref): string =>
  commit("Started a project", (change) => {
    const deal = change.all("records")[ref];
    if (!deal) return;
    change.set("records", ref, { ...deal, links: [...(deal.links ?? []), projectOf(deal)] });
    change.log({ ref, what: "block", text: "started a project for it" });
  });

// ---------------------------------------------------------------- lists

const LIST_STAGES: Stage[] = [
  { id: "todo", name: "To do", tone: "slate" },
  { id: "doing", name: "In progress", tone: "amber" },
  { id: "done", name: "Done", tone: "green" },
];

export function createList(
  name: string,
  of: Kind,
  stages: Stage[] = LIST_STAGES,
  fields: Field[] = [],
): string {
  const id = `${slug(name) || "list"}-${newId("l").slice(2)}`;
  commit(`Added the list ${name}`, (change) => {
    const order = Object.keys(change.all("lists")).length;
    change.set("lists", id, {
      id,
      name,
      of,
      stages,
      fields,
      entries: [],
      created: TODAY,
      order,
    });
  });
  return id;
}
/** Rename a list, or change its stages and fields. */
export const setList = (id: string, patch: Partial<Omit<CrmList, "id" | "entries">>): string =>
  commit("Changed a list", (change) => {
    const list = change.all("lists")[id];
    if (list) change.set("lists", id, { ...list, ...patch });
  });
export const deleteList = (id: string): string =>
  commit(`Deleted the list ${crm().lists[id]?.name ?? ""}`, (change) =>
    discard(change, "lists", id),
  );

/** Into a list, or new values for what is in it already. `values` may hold the stage. */
function enlist(
  change: Change,
  id: string,
  rows: { ref: Ref; values?: Record<string, Value> }[],
): void {
  const list = change.all("lists")[id];
  if (!list) return;
  const entries = new Map(list.entries.map((entry) => [entry.ref, entry]));
  const fresh: Ref[] = [];
  for (const { ref, values = {} } of rows) {
    const { stage, ...own } = values;
    const there = entries.get(ref);
    if (!there) fresh.push(ref);
    const at = String(stage ?? there?.stage ?? list.stages[0]?.id ?? "");
    entries.set(ref, {
      ...(there ?? { id: newId("e"), ref, added: stamp(), by: change.who }),
      stage: at,
      since: there?.stage === at ? there.since : TODAY,
      values: { ...there?.values, ...own },
    });
  }
  change.set("lists", id, { ...list, entries: [...entries.values()] });
  for (const ref of fresh) change.log({ ref, what: "listed", list: id, text: list.name });
}
export const addToList = (id: string, refs: Ref[], stage?: string, who?: Who): string =>
  commit(
    `Added to ${crm().lists[id]?.name ?? "a list"}`,
    (change) => {
      const has = new Set(change.all("lists")[id]?.entries.map((entry) => entry.ref));
      enlist(
        change,
        id,
        refs.filter((ref) => !has.has(ref)).map((ref) => ({ ref, values: stage ? { stage } : {} })),
      );
    },
    who,
  );
export const removeFromList = (id: string, refs: Ref[]): string =>
  commit(`Removed from ${crm().lists[id]?.name ?? "a list"}`, (change) => {
    const list = change.all("lists")[id];
    if (!list) return;
    change.set("lists", id, {
      ...list,
      entries: list.entries.filter((entry) => !refs.includes(entry.ref)),
    });
    for (const ref of refs) change.log({ ref, what: "unlisted", list: id, text: list.name });
  });
/** `field` is "stage" or one of the list's own fields. */
export const setListValue = (id: string, refs: Ref[], field: string, value: Value): string =>
  commit(`Changed ${crm().lists[id]?.name ?? "a list"}`, (change) => {
    const list = change.all("lists")[id];
    if (!list) return;
    change.set("lists", id, {
      ...list,
      entries: list.entries.map((entry) =>
        !refs.includes(entry.ref)
          ? entry
          : field === "stage"
            ? { ...entry, stage: String(value), since: TODAY }
            : { ...entry, values: { ...entry.values, [field]: value } },
      ),
    });
  });

// ---------------------------------------------------------------- views and set-up

/** Save a view as it stands, for everyone or for you. */
export const saveView = (view: View): string =>
  commit(`Saved the view ${view.name}`, (change) => change.set("views", view.id, view));
export function addView(view: Omit<View, "id" | "order" | "ready">): string {
  const id = newId("view");
  commit(`Added the view ${view.name}`, (change) => {
    // After all there are, the ready ones too.
    const last = Math.max(100, ...Object.values(change.all("views")).map((one) => one.order));
    change.set("views", id, { ...view, id, order: last + 1 });
  });
  return id;
}

/** Stages, statuses, reasons and the team's own fields. */
export const setConfig = (label: string, patch: Partial<Config>): string =>
  commit(label, (change) => change.set("config", "all", { ...change.all("config").all, ...patch }));
export function addField(kind: Kind, field: Omit<Field, "id" | "own">): string {
  const id = `own-${slug(field.name)}-${newId("f").slice(2)}`;
  const { fields } = crm().config.all;
  setConfig(`Added the field ${field.name}`, {
    fields: { ...fields, [kind]: [...fields[kind], { ...field, id, own: true }] },
  });
  return id;
}
/**
 * Another currency for the workspace. Every deal keeps the amount and the currency it has, and what
 * was fixed on the day a deal ended is worked out in the new one.
 */
export const setCurrency = (id: string): string =>
  commit("Changed the currency", (change) => {
    const { all } = change.all("config");
    const old = currencyOf(all);
    if (id === old) return;
    const by = rateOf(all, id);
    for (const deal of Object.values(change.all("records"))) {
      const { value } = deal.values;
      if (deal.kind !== "deal" || !isMoney(value)) continue;
      const { currency = old, rate, ...money } = value;
      const over = all.stages.find((one) => one.id === deal.values.stage)?.end;
      const fixed = over ? (rate ?? rateOf(all, currency)) / by : undefined;
      change.set("records", deal.ref, {
        ...deal,
        values: {
          ...deal.values,
          value: {
            ...money,
            ...(currency === id ? {} : { currency, ...(fixed ? { rate: fixed } : {}) }),
          },
        },
      });
    }
    const others = [old, ...(all.currencies ?? []).map((one) => one.id)];
    change.set("config", "all", {
      ...all,
      currency: id,
      // A typed rate was in the old currency, so all of them are those of the day again.
      currencies: others.filter((one) => one !== id).map((one) => ({ id: one })),
    });
  });
/** The other currencies of the team, each with its rate. */
export const setCurrencies = (currencies: NonNullable<Config["currencies"]>): string =>
  setConfig("Changed the currencies", { currencies });

/** The team's own fields of a kind, or those of a list. */
const ownFields = (at: Kind | { list: string }): Field[] =>
  typeof at === "string" ? crm().config.all.fields[at] : (crm().lists[at.list]?.fields ?? []);
const putFields = (label: string, at: Kind | { list: string }, fields: Field[]): string =>
  commit(label, (change) => {
    if (typeof at === "string") {
      const { all } = change.all("config");
      change.set("config", "all", { ...all, fields: { ...all.fields, [at]: fields } });
      return;
    }
    const list = change.all("lists")[at.list];
    if (list) change.set("lists", at.list, { ...list, fields });
  });
/** A field only one list has. Returns its id. */
export function addListField(list: string, field: Omit<Field, "id" | "own">): string {
  const id = `own-${slug(field.name)}-${newId("f").slice(2)}`;
  putFields(`Added the field ${field.name}`, { list }, [
    ...ownFields({ list }),
    { ...field, id, own: true },
  ]);
  return id;
}
export const setOwnField = (at: Kind | { list: string }, field: Field): string =>
  putFields(
    `Changed the field ${field.name}`,
    at,
    ownFields(at).map((one) => (one.id === field.id ? field : one)),
  );
/** Gone with it is what it says on every record. Undo brings both back. */
export const deleteOwnField = (at: Kind | { list: string }, field: Field): string =>
  putFields(
    `Deleted the field ${field.name}`,
    at,
    ownFields(at).filter((one) => one.id !== field.id),
  );

/** Take a whole import back. The one from before the prototype began goes to the trash instead. */
export function undoImport(id: string): void {
  const run = crm().imports[id];
  if (!run || run.undone) return;
  if (!run.commit || undo(run.commit) === undefined)
    deleteRecords(
      Object.values(crm().records)
        .filter((rec) => rec.by.type === "import" && rec.by.name === run.file && !rec.deleted)
        .map((rec) => rec.ref),
    );
  commit(`Took back ${run.file}`, (change) =>
    change.set("imports", id, { ...run, undone: stamp() }),
  );
}
