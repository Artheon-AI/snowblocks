// PROTOTYPE ONLY. What follows from the CRM's data and is stored nowhere: what belongs to a
// company through its contacts and deals, last and next contact, the next step, and the value of
// any field of any record. Everything is worked out once for each state of the data.
import { daysSince, NOW } from "./dates";
import { companiesOf, inOrder, MANY } from "./many";
import {
  endOf,
  recordIn,
  recordsOf,
  stageOf,
  type CrmList,
  type Data,
  type Email,
  type Entry,
  type FileItem,
  type ListEntry,
  type Meeting,
  type Note,
  type Rec,
  type Ref,
  type Task,
  type Value,
} from "./model";
import { mentionsIn } from "./rich-text";
import { isMoney, ours, TITLE_AT, total } from "./schema";

/** Everything that hangs on one record. A company also has what belongs to its people and deals. */
export type Around = {
  contacts: Rec[];
  deals: Rec[];
  tasks: Task[];
  notes: Note[];
  emails: Email[];
  meetings: Meeting[];
  files: FileItem[];
  history: Entry[];
  lists: { list: CrmList; entry: ListEntry }[];
  last?: string | undefined;
  next?: string | undefined;
};
export const STRENGTHS = ["None", "Weak", "Good", "Strong"] as const;
export type Strength = (typeof STRENGTHS)[number];

type Index = { of: Map<Ref, Around>; own: Map<Ref, Around> };
const indexes = new WeakMap<Data, Index>();

const nothing = (): Around => ({
  contacts: [],
  deals: [],
  tasks: [],
  notes: [],
  emails: [],
  meetings: [],
  files: [],
  history: [],
  lists: [],
});

function indexOf(data: Data): Index {
  const found = indexes.get(data);
  if (found) return found;
  const own = new Map<Ref, Around>();
  const at = (ref: Ref): Around => {
    const real = data.records[ref]?.merged ?? ref;
    let entry = own.get(real);
    if (!entry) own.set(real, (entry = nothing()));
    return entry;
  };
  for (const person of recordsOf(data, "person"))
    for (const company of companiesOf(person)) at(company).contacts.push(person);
  for (const deal of recordsOf(data, "deal")) {
    if (typeof deal.values.company === "string") at(deal.values.company).deals.push(deal);
    const { contacts } = deal.values;
    if (Array.isArray(contacts)) for (const ref of contacts) at(ref).deals.push(deal);
  }
  for (const task of Object.values(data.tasks))
    for (const ref of task.about) at(ref).tasks.push(task);
  // A note stands on every record it is about, and on those it mentions.
  for (const note of Object.values(data.notes))
    for (const ref of new Set([...note.about, ...mentionsIn(note.body)]))
      if (!ref.startsWith("member:")) at(ref).notes.push(note);
  for (const file of Object.values(data.files))
    for (const ref of file.about) at(ref).files.push(file);
  for (const mail of Object.values(data.emails))
    for (const who of new Set([mail.from, ...mail.to, ...(mail.cc ?? [])]))
      if (who.includes(":")) at(who).emails.push(mail);
  for (const meeting of Object.values(data.meetings))
    for (const ref of new Set([...meeting.with, ...(meeting.about ?? [])]))
      if (ref.includes(":")) at(ref).meetings.push(meeting);
  for (const entry of Object.values(data.history)) at(entry.ref).history.push(entry);
  for (const list of Object.values(data.lists))
    for (const entry of list.entries) at(entry.ref).lists.push({ list, entry });
  const index = { own, of: new Map<Ref, Around>() };
  indexes.set(data, index);
  return index;
}

const unique = <T extends { id: string }>(items: T[]): T[] => [
  ...new Map(items.map((item) => [item.id, item])).values(),
];
const newest = <T>(items: T[], when: (item: T) => string): T[] =>
  items.sort((a, b) => when(b).localeCompare(when(a)));

/** What belongs to a record, newest first. */
export function around(data: Data, ref: Ref): Around {
  const { own, of } = indexOf(data);
  const cached = of.get(ref);
  if (cached) return cached;
  const mine = own.get(ref) ?? nothing();
  const record = recordIn(data, ref);
  const parts = [mine];
  // A company shows its contacts' and deals' own things. A deal shows the mail and meetings with
  // its contacts since it began.
  if (record?.kind === "company")
    for (const child of [...mine.contacts, ...mine.deals])
      parts.push(own.get(child.ref) ?? nothing());
  const together = <K extends "tasks" | "notes" | "emails" | "meetings" | "files" | "history">(
    key: K,
  ) => unique(parts.flatMap((part) => part[key] as { id: string }[])) as unknown as Around[K];
  const result: Around = {
    contacts: mine.contacts,
    deals: mine.deals,
    lists: mine.lists,
    tasks: together("tasks"),
    notes: newest(together("notes"), (note) => note.created),
    emails: newest(together("emails"), (mail) => mail.at),
    meetings: newest(together("meetings"), (meeting) => meeting.start),
    files: newest(together("files"), (file) => file.at),
    history: newest(together("history"), (entry) => entry.at),
  };
  if (record?.kind === "deal") {
    const contacts = Array.isArray(record.values.contacts) ? record.values.contacts : [];
    const from = record.created.slice(0, 10);
    const theirs = contacts.map((contact) => own.get(contact) ?? nothing());
    result.contacts = contacts.flatMap((contact) => recordIn(data, contact) ?? []);
    result.emails = newest(
      unique([...result.emails, ...theirs.flatMap((part) => part.emails)]).filter(
        (mail) => mail.at >= from,
      ),
      (mail) => mail.at,
    );
    result.meetings = newest(
      unique([...result.meetings, ...theirs.flatMap((part) => part.meetings)]).filter(
        (meeting) => meeting.start >= from,
      ),
      (meeting) => meeting.start,
    );
  }
  result.tasks = sortTasks(result.tasks);
  const past = [
    ...result.emails.map((mail) => mail.at),
    ...result.meetings.map((meeting) => meeting.start),
  ].filter((time) => time.slice(0, 16) <= NOW);
  const ahead = result.meetings.map((meeting) => meeting.start).filter((time) => time > NOW);
  // Mail that left with a member still says when the last contact was.
  for (const one of [record, ...(record?.kind === "person" ? [] : result.contacts)])
    if (one?.met && (record?.kind !== "deal" || one.met >= record.created)) past.push(one.met);
  result.last = past.sort().at(-1);
  result.next = ahead.sort()[0];
  of.set(ref, result);
  return result;
}

/** Open first, the earliest day before later ones, no day after them, then what is done. */
export const sortTasks = (tasks: Task[]): Task[] =>
  [...tasks].sort(
    (a, b) =>
      Number(a.done !== undefined) - Number(b.done !== undefined) ||
      (a.done && b.done ? b.done.localeCompare(a.done) : 0) ||
      (a.due ?? "9").localeCompare(b.due ?? "9") ||
      a.created.localeCompare(b.created),
  );

/** The next step of a deal: its earliest open task. */
export const nextStep = (data: Data, ref: Ref): Task | undefined =>
  around(data, ref).tasks.find((task) => !task.done);

/** From the mail and meetings of the last 90 days. */
export function strengthOf(data: Data, ref: Ref): Strength {
  const { emails, meetings } = around(data, ref);
  const recent = (time: string) => daysSince(time) <= 90 && daysSince(time) >= 0;
  const score =
    emails.filter((mail) => recent(mail.at)).length +
    3 * meetings.filter((meeting) => recent(meeting.start)).length;
  // A conversation that has gone cold counts for less every month.
  const last = Math.min(
    91,
    ...emails.filter((mail) => recent(mail.at)).map((mail) => daysSince(mail.at)),
    ...meetings
      .filter((meeting) => recent(meeting.start))
      .map((meeting) => daysSince(meeting.start)),
  );
  const warmth = score / (1 + last / 12);
  return score === 0 ? "None" : warmth < 2.5 ? "Weak" : warmth < 7 ? "Good" : "Strong";
}

/** The stage a deal stood in when it was lost. */
export const lostIn = (data: Data, ref: Ref): string | undefined => {
  const move = around(data, ref).history.find(
    (entry) => entry.field === "stage" && !entry.undone && stageOf(data, entry.to)?.end === "lost",
  );
  return typeof move?.from === "string" ? move.from : undefined;
};
/** How many days a deal stood in each stage so far, from its history. */
export function stageDays(data: Data, deal: Rec): Map<string, number> {
  const moves = around(data, deal.ref)
    .history.filter((entry) => entry.ref === deal.ref && entry.field === "stage")
    .toReversed();
  const days = new Map<string, number>();
  let since = deal.created;
  const stay = (stage: Value, until: number) => {
    if (typeof stage === "string") days.set(stage, (days.get(stage) ?? 0) + Math.max(0, until));
  };
  for (const move of moves) {
    stay(move.from, daysSince(since) - daysSince(move.at));
    since = move.at;
  }
  stay(deal.values.stage, daysSince(since));
  return days;
}
/** A pause ends by itself on its day. */
export const isPaused = (deal: Rec): boolean =>
  typeof deal.values.pausedUntil === "string" && deal.values.pausedUntil > NOW.slice(0, 10);

export const daysInStage = (deal: Rec): number => daysSince(deal.stageSince ?? deal.created);
export const openDeals = (data: Data, ref: Ref): Rec[] =>
  around(data, ref).deals.filter((deal) => !stageOf(data, deal.values.stage)?.end);
/** A contact at a company has its status. Without a company they have one of their own. */
export const statusOf = (data: Data, record: Rec): Value =>
  record.kind === "person" && typeof record.values.company === "string"
    ? recordIn(data, record.values.company)?.values.status
    : record.values.status;

/** One line of a table or one card of a board. */
export type Row = { key: string; rec: Rec; entry?: ListEntry; list?: CrmList };

/** The value of a field, whether it is stored, worked out, of a linked record or of a list. */
export function valueOf(data: Data, row: Row, path: string): Value {
  const { rec, entry } = row;
  if (path.startsWith("list.")) {
    const id = path.slice(5);
    return id === "stage"
      ? entry?.stage
      : id === "added"
        ? entry?.added.slice(0, 10)
        : entry?.values[id];
  }
  if (path in MANY && rec.kind === "person") return inOrder(rec.values, path);
  if (path.startsWith(TITLE_AT)) return rec.titles?.[path.slice(TITLE_AT.length)];
  const dot = path.indexOf(".");
  if (dot !== -1) {
    const via = rec.values[path.slice(0, dot)];
    const next = typeof via === "string" ? recordIn(data, via) : undefined;
    return next ? valueOf(data, { key: next.ref, rec: next }, path.slice(dot + 1)) : undefined;
  }
  switch (path) {
    case "name":
      return rec.name;
    case "created":
      return rec.created.slice(0, 10);
    case "by":
      return rec.by.name;
    case "last":
      return around(data, rec.ref).last;
    case "next":
      return around(data, rec.ref).next;
    case "strength":
      return strengthOf(data, rec.ref);
    case "status":
      return statusOf(data, rec);
    case "days":
      return daysInStage(rec);
    case "lostIn":
      return stageOf(data, rec.values.stage)?.end === "lost" ? lostIn(data, rec.ref) : undefined;
    case "step":
      return nextStep(data, rec.ref)?.id;
    case "ends":
      return endOf(data, rec);
    case "weighted": {
      const { value, stage } = rec.values;
      const once = (total(value) * (stageOf(data, stage)?.chance ?? 0)) / 100;
      return { ...(isMoney(value) ? value : {}), once, monthly: 0, months: 12 };
    }
    case "value":
      return rec.kind === "company"
        ? openDeals(data, rec.ref).reduce((sum, deal) => sum + ours(deal.values.value), 0)
        : rec.values.value;
    default:
      return rec.values[path];
  }
}
