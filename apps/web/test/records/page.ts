import { vi } from "vitest";

import { contacts } from "../../src/features/native-blocks/crm/contacts";
import { columnOf } from "../../src/sync/records/columns";
import { createRecords } from "../../src/sync/records/records";
import type {
  Change,
  EditField,
  Field,
  News,
  Problem,
  Query,
  RecordData,
  RecordName,
  Requests,
  SimilarRecord,
  Undone,
} from "../../src/sync/records/types";
import { jobTitle } from "./job-title";

type Contact = {
  first_name?: string | undefined;
  last_name?: string | undefined;
  main_email?: string | undefined;
  emails?: string[] | undefined;
};

const about = (field: string, name: string) => ({
  ...{ field, name, needed: false, made: false },
  operators: [],
});
const line = { type: "text", longest: 200, lines: false } as const;
/** Some of the fields of a contact, as the server describes them. */
const fields: Field[] = [
  { ...about("first_name", "First name"), ...line },
  { ...about("last_name", "Last name"), ...line, needed: true },
  { ...about("emails", "Email addresses"), type: "email", most: 20 },
  { ...about("main_email", "Main email address"), type: "main", of: "emails" },
  {
    ...{ ...about("companies", "Companies"), type: "link", kind: "company", most: 20 },
    parts: [jobTitle],
  },
  { ...about("main_company", "Main company"), type: "main", of: "companies" },
];
export const columnNamed = (name: string) => columnOf(contacts, fields, name)!;

const nobody = { linked: [], people: [] };
export const settled = async () => {
  for (let i = 0; i < 50; i++) await Promise.resolve();
};
export const wait = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  await settled();
};

/**
 * One page with the engine of the product, and a server that decides as `save.rs` does. Answers
 * come at once, unless a test holds them.
 */
export function page(count = 3) {
  let revision = 1;
  let life = "first";
  /** The last revision that the copy has too. */
  let shared = 0;
  const mark = (at = revision) => `${at > shared ? life : "first"} ${String(at)}`;
  let saved = new Map<string, RecordData & Contact>();
  let history = new Map<string, Change[]>();
  const named = (record: Contact) => `${record.first_name ?? ""} ${record.last_name ?? ""}`.trim();
  const put = (id: string, fields: Contact) => {
    const version = (saved.get(id)?.version ?? 0) + 1;
    const next = { ...saved.get(id), ...fields };
    for (const [field, value] of Object.entries(next))
      if (value == null) delete next[field as keyof typeof next];
    saved.set(id, { ...next, kind: "contact", id, version, name: named(next) });
    return version;
  };
  const people = ["Ada King", "Bea Long", "Cy Moss"];
  for (let i = 0; i < count; i++) {
    const [first_name, last_name] = (people[i] ?? `Name ${String(i).padStart(5, "0")}`).split(" ");
    const main_email = `${first_name}.${last_name}@example.com`.toLowerCase();
    put(`id-${String(i)}`, { first_name, last_name, main_email, emails: [main_email] } as Contact);
  }
  /** The list in the database: a search in the name, conditions with `is`, and an order. */
  const order = ({ sort: [sort] = [], where = [], search = "", trash }: Query) => {
    const says = (record: RecordData, field: string) =>
      (record as unknown as Record<string, string | undefined>)[field] ?? "";
    const [by, up] = [sort?.field ?? "name", sort?.descending ? -1 : 1];
    return [...saved.values()]
      .filter(({ name }) => name.toLowerCase().includes(search.toLowerCase()))
      .filter(({ trashed_at }) => !!trashed_at === !!trash)
      .filter((record) => where.every(({ field, value }) => says(record, field) === value))
      .sort((a, b) => (says(a, by) < says(b, by) ? -up : up))
      .map((record) => record.id);
  };
  /** A search looks in the companies of a contact as well. */
  const needs = ({ search }: Query) => (search ? ["contact", "company"] : ["contact"]);

  /** What amounts can be in. A record has one only if a test says so. */
  const currencies: string[] = [];
  const queries: Query[] = [];
  const asked: {
    list: number;
    ids: number;
    read: string[][];
    save: string[];
    changed: string[][];
    history: number;
  } = {
    ...{ list: 0, ids: 0, read: [], save: [], changed: [], history: 0 },
  };
  const done = new Map<string, { version: number; revision: number; mark: string }>();
  let offline = false;
  let deaf = false;
  /** What each save is answered. */
  let refusal: { problem: Problem; has?: RecordName } | undefined;
  /** While it is set, answers to reads wait here. They say what was so when they were asked. */
  let held: (() => void)[] | undefined;
  const answer = async <T>(value: T): Promise<T | undefined> => {
    if (offline) return undefined;
    if (held) await new Promise<void>((resolve) => held!.push(resolve));
    return value;
  };
  function change(id: string, edit: EditField[], who: { person: string; agent?: string }) {
    const now = saved.get(id);
    if (!now) return "missing" as const;
    const at = (field: string, value: unknown) =>
      field === "emails"
        ? (now.emails?.find((e) => e.toLowerCase() === String(value).toLowerCase()) ?? null)
        : ((now as Record<string, unknown>)[field] ?? null);
    for (const { field, saw, want } of edit) {
      const is = at(field, saw ?? want);
      if (is !== (saw ?? null) && is !== (want ?? null)) return "changed" as const;
    }
    const next: Contact = { emails: now.emails };
    for (const { field, saw, want } of edit)
      if (field !== "emails") next[field as "first_name"] = want as string;
      else {
        next.emails = next.emails?.filter((e) => e !== saw) ?? [];
        if (want) next.emails = [...next.emails, want as string];
      }
    next.main_email ??= edit.some((e) => e.field === "main_email")
      ? next.emails?.[0]
      : now.main_email;
    revision++;
    const version = put(id, next);
    const entry = {
      ...{ entry: "change", revision, version, what: "edited", source: "browser", at: "" },
      ...{ person: { name: who.person, username: who.person }, agent: who.agent, fields: edit },
    } as Change;
    history.set(id, [entry, ...(history.get(id) ?? [])]);
    return { version, revision, mark: mark() };
  }
  /** What was so before somebody moved records, by the change. */
  const back = new Map<string, { id: string; trashed_at: string | null | undefined }[]>();
  /** Taking back what one change edited. */
  const backwards = new Map<string, () => void>();
  function trash(all: { id: string; trashed_at: string | null | undefined }[]) {
    revision++;
    for (const { id, trashed_at } of all) {
      put(id, { trashed_at } as Contact);
      const entry = { entry: "change", revision, fields: [] } as unknown as Change;
      history.set(id, [entry, ...(history.get(id) ?? [])]);
    }
  }
  function gone(id: string) {
    revision++;
    saved.delete(id);
    const entry = { entry: "change", revision, fields: [] } as unknown as Change;
    const before = (history.get(id) ?? []).map((one) => ({ ...one, fields: [] }) as Change);
    history.set(id, [entry, ...before]);
  }
  /** The version of a record since somebody in it was erased. */
  const sinceErased = new Map<string, number>();
  /** Whom the server finds by a name that is not in the first rows of the list. */
  const alike: SimilarRecord[] = [];
  /** What the next undo leaves as it is. */
  const stays: Undone["stayed"] = [];
  const requests: Requests = {
    list: (query, cursor) => {
      asked.list++;
      queries.push(query);
      const [from, all] = [Number(cursor ?? 0), order(query)];
      const records = all.slice(from, from + 50).map((id) => saved.get(id)!);
      const next = from + 50 < all.length ? String(from + 50) : null;
      const list = { count: all.length, records, ...nobody, next, depends_on: needs(query) };
      return answer({ revision, mark: mark(), ...list });
    },
    ids: (query, cursor) => {
      asked.ids++;
      const [from, all] = [Number(cursor ?? 0), order(query)];
      const next = from + 10_000 < all.length ? String(from + 10_000) : null;
      const ids = all.slice(from, from + 10_000);
      return answer({ revision, mark: mark(), ids, next, depends_on: needs(query) });
    },
    // Two rows at a time, where the name says it, and the address as well.
    board: () => Promise.resolve(undefined),
    column: () => Promise.resolve(undefined),
    hits: (query, cursor) => {
      const [from, all] = [Number(cursor ?? 0), order(query)];
      const next = from + 2 < all.length ? String(from + 2) : null;
      const hits = all.slice(from, from + 2).map((id) => ({ id, fields: [0, 1] }));
      const count = all.length * 2;
      return answer({ revision, mark: mark(), count, hits, next, depends_on: needs(query) });
    },
    read: (ids) => {
      asked.read.push(ids);
      const records = ids.flatMap((id) => saved.get(id) ?? []);
      return answer({ revision, mark: mark(), records, ...nobody });
    },
    save: (operation, _, id, edit, version) => {
      asked.save.push(operation);
      if (offline) return Promise.resolve(undefined);
      let outcome: ReturnType<typeof change> | undefined = done.get(operation);
      if (version < (sinceErased.get(id) ?? 0)) return Promise.resolve({ problem: "erased" });
      if (!refusal) outcome ??= change(id, edit, { person: "Nora" });
      if (typeof outcome === "object") done.set(operation, outcome);
      if (deaf) return Promise.resolve(undefined);
      if (refusal) return Promise.resolve(refusal);
      return Promise.resolve(
        typeof outcome === "object" ? outcome : { problem: outcome as Problem },
      );
    },
    history: ({ id }) => {
      asked.history++;
      return answer({ revision, mark: mark(), entries: history.get(id!) ?? [], ...nobody });
    },
    fields: () => {
      const of = [...currencies];
      const value: Field = { ...about("value", "Value"), type: "money", currencies: of };
      return Promise.resolve(of.length ? [...fields, value] : fields);
    },
    similar: () => answer({ similar: [{ id: null, records: alike }], links_to: null }),
    add: (_, [record]) => {
      put(record!.id!, record!.add as Contact);
      revision++;
      return answer({ revision, mark: mark(), records: [], also: [] });
    },
    move: (_, all, to) => {
      const before = all.map(({ id }) => ({ id, trashed_at: saved.get(id)!.trashed_at }));
      trash(all.map(({ id }) => ({ id, trashed_at: to === "trash" ? "today" : undefined })));
      back.set(mark(), before);
      return answer({ revision, mark: mark(), taken: [] });
    },
    change: (operation, all) => {
      asked.changed.push(all.map(({ id }) => id));
      const problem = refusal?.problem;
      if (problem) return answer({ problem });
      const isFree = (edit: EditField[], id: string) =>
        edit.every(({ field, saw }) => {
          const now = (saved.get(id) as Record<string, unknown> | undefined)?.[field];
          return (now ?? null) === (saw ?? null);
        });
      if (!all.every(({ id, edit }) => isFree(edit, id))) return answer({ problem: "changed" });
      all.forEach(({ id, edit }) => change(id, edit, { person: "Nora" }));
      backwards.set(mark(), () =>
        all.forEach(({ id, edit }) =>
          change(
            id,
            edit.map(({ field, saw, want }) => ({ field, saw: want, want: saw })),
            { person: "Nora" },
          ),
        ),
      );
      done.set(operation, { version: 0, revision, mark: mark() });
      return answer({ revision, mark: mark() });
    },
    undo: (undo, id) => {
      const backward = backwards.get(id);
      if (backward) backward();
      else trash(back.get(id)!);
      const count = { records: 1, left: 0, stayed: stays, stayed_count: stays.length };
      const linked = stays.map((one) => saved.get(one.id)!);
      return answer({ undo, changes: 1, ...count, revision, mark: mark(), people: [], linked });
    },
    put: () => Promise.resolve(undefined),
    run: () => answer(undefined),
    option: () => answer(undefined),
    keepRun: () => answer(undefined),
    trashedFields: () => answer(undefined),
    countedFields: () => answer(undefined),
    field: () => answer(undefined),
    mentions: () => answer(undefined),
    large: () => Promise.resolve(undefined),
    job: () => Promise.resolve(undefined),
    stopJob: () => Promise.resolve(undefined),
    stays: () => answer(undefined),
    subjects: () => answer(undefined),
    erase: (_, id) => {
      gone(id);
      return answer({ revision, mark: mark() });
    },
  };
  const heard = { woken: 0, restored: 0, unsaved: 0 };
  const records = createRecords([contacts], requests, {
    restored: () => heard.restored++,
    unsaved: (count) => (heard.unsaved = count),
  });
  void records.learn("contact");
  records.follow(() => {
    heard.woken++;
  });
  const at = (id: string, column = "name") => ({ kind: "contact", id, column });
  return {
    ...{ alike, stays, asked, queries, heard, records, at },
    list: records.list({ kind: "contact" }),
    currencies,
    open: async () => {
      records.list({ kind: "contact" }).show();
      await wait(0);
    },
    /** Somebody else saves. */
    other(id: string, column: "name" | "main_email", want: string, agent?: string) {
      const edit = columnNamed(column).edit(saved.get(id)!, want);
      return change(id, edit, { person: "Félix", ...(agent && { agent }) });
    },
    remove: gone,
    /** Somebody in this record is erased, and its text stays as it is. */
    eraseIn(id: string) {
      revision++;
      sinceErased.set(id, put(id, {}));
    },
    saved: (id: string) => saved.get(id),
    /** The answer to the request that follows changes, or an earlier one again. */
    async news(many = false, earlier?: News) {
      const point = records.point()!;
      if (earlier) {
        records.hear(point, earlier);
        return earlier;
      }
      const changed = [...history].flatMap(([id, entries]) =>
        entries.some((e) => e.revision > point.revision) ? [{ kind: "contact", id }] : [],
      );
      const known = [point, ...point.seen].every((one) => one.mark === mark(one.revision));
      const news: News = {
        ...{ revision, mark: mark(), known },
        ...{ changed: many ? [] : changed, many: many ? ["contact"] : [] },
      };
      records.hear(point, news);
      await settled();
      return news;
    },
    /** Something else than a contact changed. */
    async elsewhere(kind: string) {
      revision++;
      const changed = [{ kind, id: "other" }];
      records.hear(records.point(), { revision, mark: mark(), known: true, changed, many: [] });
      await settled();
    },
    copy: () => ({ revision, saved: new Map(saved), history: new Map(history), life }),
    restore(copy: { revision: number; saved: typeof saved; history: typeof history }) {
      ({ revision, saved, history } = copy);
      shared = revision++;
      life = "second";
      done.clear();
    },
    offline: (is: boolean) => void (offline = is),
    /** Saves are done, and nobody hears of it. */
    deaf: (is: boolean) => void (deaf = is),
    refuse: (answer: typeof refusal) => void (refusal = answer),
    /** This one works at a company from now on. */
    link(id: string, company: { id: string; job_title: string }) {
      revision++;
      put(id, { companies: [company], main_company: company.id } as Contact);
      const entry = { entry: "change", revision, fields: [] } as unknown as Change;
      history.set(id, [entry, ...(history.get(id) ?? [])]);
    },
    hold: () => void (held = []),
    /** Take the held answers aside, to let them arrive after others. */
    later() {
      const all = held!;
      held = [];
      return async () => {
        all.forEach((go) => go());
        await settled();
      };
    },
    /** Let the held answers arrive, the last one first. */
    async release() {
      const all = held!.reverse();
      held = undefined;
      all.forEach((go) => go());
      await settled();
    },
    async edit(id: string, column: string, text: string) {
      records.type(at(id, column), text);
      records.leave(at(id, column));
      await settled();
    },
  };
}
