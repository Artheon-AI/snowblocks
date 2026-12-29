import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { contacts } from "../src/features/native-blocks/crm/contacts";
import { columnOf } from "../src/sync/records/columns";
import { createRecords } from "../src/sync/records/records";
import { useChangingList } from "../src/sync/records/use-records";
import type {
  SimilarRecord,
  Change,
  EditField,
  Field,
  News,
  Problem,
  Query,
  RecordData,
  RecordName,
  Requests,
  Undone,
} from "../src/sync/records/types";

type Contact = {
  first_name?: string | undefined;
  last_name?: string | undefined;
  main_email?: string | undefined;
  emails?: string[] | undefined;
};

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
afterEach(() => void vi.useRealTimers());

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
    parts: ["job_title"],
  } as unknown as Field,
  { ...about("main_company", "Main company"), type: "main", of: "companies" },
];
const columnNamed = (name: string) => columnOf(contacts, fields, name)!;

const nobody = { linked: [], people: [] };
const settled = async () => {
  for (let i = 0; i < 50; i++) await Promise.resolve();
};
const wait = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  await settled();
};

/**
 * One page with the engine of the product, and a server that decides as `save.rs` does. Answers
 * come at once, unless a test holds them.
 */
function page(count = 3) {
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

  const queries: Query[] = [];
  const asked: { list: number; ids: number; read: string[][]; save: string[]; history: number } = {
    ...{ list: 0, ids: 0, read: [], save: [], history: 0 },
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
    save: (operation, _, id, edit) => {
      asked.save.push(operation);
      if (offline) return Promise.resolve(undefined);
      let outcome: ReturnType<typeof change> | undefined = done.get(operation);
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
      return answer({ entries: history.get(id!) ?? [], ...nobody });
    },
    fields: () => Promise.resolve(fields),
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
    undo: (undo, id) => {
      trash(back.get(id)!);
      const count = { records: 1, left: 0, stayed: stays, stayed_count: stays.length };
      const linked = stays.map((one) => saved.get(one.id)!);
      return answer({ undo, changes: 1, ...count, revision, mark: mark(), people: [], linked });
    },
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

test("an edit shows at once, is saved, and shows what was saved then", async () => {
  const p = page();
  await p.open();
  expect(p.list.get()).toEqual({
    ids: ["id-0", "id-1", "id-2"],
    count: 3,
    ...{ isBeginning: false, isReading: false, failed: false, isWaiting: false },
  });
  expect(p.heard.woken).toBe(1);
  p.records.type(p.at("id-0"), "Ada Lovelace");
  expect(p.records.cell(p.at("id-0"))).toMatchObject({ text: "Ada Lovelace", state: "typing" });
  expect(p.heard.unsaved).toBe(1);
  p.records.leave(p.at("id-0"));
  expect(p.records.cell(p.at("id-0"))).toMatchObject({ text: "Ada Lovelace", state: "saving" });
  await settled();
  expect(p.saved("id-0")).toMatchObject({ first_name: "Ada", last_name: "Lovelace" });
  expect(p.records.cell(p.at("id-0"))).toMatchObject({
    text: "Ada Lovelace",
    saved: "Ada Lovelace",
  });
  expect(p.records.cell(p.at("id-0")).state).toBeUndefined();
  expect([p.heard.unsaved, p.records.get("id-0")!.version]).toEqual([0, 2]);
});

test("whoever only opens a cell changes nothing, and Escape forgets the text", async () => {
  const p = page();
  await p.open();
  await p.edit("id-0", "name", "Ada King ");
  p.records.type(p.at("id-0"), "Oops");
  p.records.cancel(p.at("id-0"));
  await settled();
  expect(p.asked.save).toEqual([]);
  expect([p.records.cell(p.at("id-0")).text, p.heard.unsaved]).toEqual(["Ada King", 0]);
});

test("two people who change the two parts of a name keep both", async () => {
  const p = page();
  await p.open();
  p.records.type(p.at("id-0"), "Ada Lovelace");
  p.other("id-0", "name", "Eva King");
  await p.news();
  expect(p.records.cell(p.at("id-0")).state).toBe("typing");
  p.records.leave(p.at("id-0"));
  await settled();
  expect(p.records.cell(p.at("id-0"))).toMatchObject({
    text: "Eva Lovelace",
    saved: "Eva Lovelace",
  });
});

test("a conflict shows while somebody types, says who it was, and stays until they choose", async () => {
  const p = page();
  await p.open();
  p.records.type(p.at("id-0", "main_email"), "ada@new.example");
  p.other("id-0", "main_email", "king@example.com", "Codex");
  await p.news();
  const cell = () => p.records.cell(p.at("id-0", "main_email"));
  expect(cell()).toMatchObject({ text: "ada@new.example", saved: "king@example.com" });
  await settled();
  expect(cell()).toMatchObject({ state: "conflict", who: "Codex for Félix" });
  p.records.leave(p.at("id-0", "main_email"));
  await settled();
  expect(cell()).toMatchObject({
    text: "ada@new.example",
    state: "conflict",
    who: "Codex for Félix",
  });
  expect([p.asked.save.length, p.asked.history, p.heard.unsaved]).toEqual([0, 1, 1]);
  p.records.keepMine(p.at("id-0", "main_email"));
  await settled();
  expect(cell()).toEqual({ text: "ada@new.example", saved: "ada@new.example" });
  expect(p.saved("id-0")!.emails).toEqual(["ada@new.example"]);
});

test("a search has its first cells, all of them once somebody goes on, and hears of changes", async () => {
  const p = page();
  await p.open();
  const hits = p.records.hits({ kind: "contact", search: "n" });
  const at = () => hits.get().hits.map(({ id, at }) => `${id} ${String(at)}`);
  hits.show();
  await wait(0);
  // Ada King and Bea Long.
  expect([hits.get().count, at()]).toEqual([4, ["id-0 0", "id-0 1", "id-1 0", "id-1 1"]]);
  p.other("id-2", "name", "Cy Nunn");
  await p.news();
  await wait(2000);
  expect([hits.get().count, at().length]).toEqual([6, 4]);
  await hits.all();
  expect(at().slice(4)).toEqual(["id-2 0", "id-2 1"]);
  p.other("id-0", "name", "Ada Moss");
  await p.news();
  await wait(2000);
  expect([hits.get().count, at()]).toEqual([4, ["id-1 0", "id-1 1", "id-2 0", "id-2 1"]]);
});

test("a company that changes is read again while one of its contacts is in sight", async () => {
  const mark = "one";
  let revision = 1;
  const company = { kind: "company", id: "berg", version: 1, name: "Berg" };
  const contact = {
    ...{ kind: "contact", id: "ada", version: 1, name: "Ada" },
    companies: [{ id: "berg", job_title: "Adviser" }],
  };
  const asked: string[][] = [];
  const unused = () => Promise.resolve(undefined);
  const records = createRecords(
    [contacts],
    {
      ...{
        ids: unused,
        hits: unused,
        save: unused,
        history: unused,
        list: unused,
        fields: unused,
        similar: unused,
        add: unused,
        ...{ move: () => Promise.resolve(undefined), undo: () => Promise.resolve(undefined) },
        erase: () => Promise.resolve(undefined),
      },
      read: (ids) => {
        asked.push(ids);
        const all = [contact, company].filter(({ id }) => ids.includes(id));
        const linked = ids.includes("ada") ? [{ ...company }] : [];
        return Promise.resolve({ revision, mark, records: all, linked, people: [] });
      },
    },
    { restored: () => {}, unsaved: () => {} },
  );
  const leave = records.show(["ada"]);
  await settled();
  expect(records.get("berg")!.name).toBe("Berg");
  const told = vi.fn();
  records.watch("berg", told);
  const change = async (name: string) => {
    revision++;
    Object.assign(company, { name, version: company.version + 1 });
    const changed = [{ kind: "company", id: "berg" }];
    records.hear(records.point(), { revision, mark, known: true, changed, many: [] });
    await settled();
  };
  await change("Berg Studio");
  expect(records.get("berg")!.name).toBe("Berg Studio");
  expect([asked, told.mock.calls.length]).toEqual([[["ada"], ["berg"]], 1]);
  // Nobody looks at any contact of it any more.
  leave();
  await change("Berg Office");
  expect(asked.length).toBe(2);
});

test("a conflict that only the server knows of has both values too", async () => {
  const p = page();
  await p.open();
  p.other("id-0", "name", "Ada Byron");
  await p.edit("id-0", "name", "Ada Lovelace");
  const cell = () => p.records.cell(p.at("id-0"));
  expect(cell()).toMatchObject({ text: "Ada Lovelace", saved: "Ada Byron", state: "conflict" });
  await settled();
  expect(cell().who).toBe("Félix");
  p.records.useSaved(p.at("id-0"));
  expect(cell()).toEqual({ text: "Ada Byron", saved: "Ada Byron" });
  expect([p.saved("id-0")!.name, p.heard.unsaved]).toEqual(["Ada Byron", 0]);
});

test("Keep mine goes on typing, and a third value is another conflict", async () => {
  const p = page();
  await p.open();
  p.records.type(p.at("id-0"), "Ada Lovelace");
  p.other("id-0", "name", "Ada Byron");
  await p.news();
  p.records.keepMine(p.at("id-0"));
  expect(p.records.cell(p.at("id-0"))).toMatchObject({ text: "Ada Lovelace", state: "typing" });
  p.other("id-0", "name", "Ada Noel");
  await p.news();
  expect(p.records.cell(p.at("id-0"))).toMatchObject({ saved: "Ada Noel", state: "conflict" });
});

test("a lost answer is asked again as the same operation and saved once", async () => {
  const p = page();
  await p.open();
  p.deaf(true);
  await p.edit("id-0", "name", "Ada Lovelace");
  expect(p.records.cell(p.at("id-0"))).toMatchObject({ text: "Ada Lovelace", state: "unknown" });
  expect(p.heard.unsaved).toBe(1);
  // Somebody changes it after that. It does not look like a conflict, because it was saved before.
  p.other("id-0", "name", "Ada Noel");
  await p.news();
  p.deaf(false);
  await p.news();
  expect(new Set(p.asked.save).size).toBe(1);
  expect(p.asked.save.length).toBe(3);
  expect(p.records.cell(p.at("id-0"))).toEqual({ text: "Ada Noel", saved: "Ada Noel" });
});

test("edits to one record wait for each other, and the last text in a cell counts", async () => {
  const p = page();
  await p.open();
  for (const name of ["Ada One", "Ada Two", "Ada Three"]) {
    p.records.type(p.at("id-0"), name);
    p.records.leave(p.at("id-0"));
  }
  p.records.type(p.at("id-0", "main_email"), "ada@new.example");
  p.records.leave(p.at("id-0", "main_email"));
  await settled();
  expect(p.saved("id-0")).toMatchObject({ name: "Ada Three", main_email: "ada@new.example" });
  expect(p.asked.save.length).toBe(3);
  expect(p.heard.unsaved).toBe(0);
});

/** Runs the list again while its answer is held, and lets a later read overtake it. */
async function overtaken(p: ReturnType<typeof page>, act: () => void) {
  await p.open();
  p.records.show(["id-0"]);
  p.other("id-0", "name", "Ada One");
  await p.news();
  p.hold();
  await wait(2000);
  expect(p.asked.list).toBe(2);
  act();
  await p.news();
  await p.release();
}
test("an older answer never replaces a newer one", async () => {
  const p = page();
  await overtaken(p, () => p.other("id-0", "name", "Ada Two"));
  expect(p.records.cell(p.at("id-0")).text).toBe("Ada Two");
});

test("a record that is gone stays gone, also for an answer from before", async () => {
  const p = page();
  await overtaken(p, () => p.remove("id-0"));
  expect(p.records.get("id-0")).toBeUndefined();
});

test("news of many changes reads only what is in sight, the rest when it comes into sight", async () => {
  const p = page(300);
  await p.open();
  const ids = p.list.get().ids;
  expect([p.asked.list, p.asked.ids, ids.length]).toEqual([1, 1, 300]);
  let hide = p.records.show(ids.slice(0, 120));
  await settled();
  // The first 50 came with the list.
  expect(p.asked.read.map((r) => r.length)).toEqual([70]);
  for (const id of ids) p.other(id, "name", `New ${id}`);
  await p.news(true);
  expect(p.asked.read.slice(1).map((r) => r.length)).toEqual([100, 20]);
  await p.news(true);
  expect(p.asked.read.length).toBe(3);
  hide();
  hide = p.records.show(ids.slice(110, 130));
  await settled();
  expect(p.asked.read[3]!.length).toBe(10);
  expect(p.records.cell(p.at(ids[125]!)).text).toBe(`New ${ids[125]!}`);
  hide();
});

test("a list runs again after two seconds at the earliest, and holds still while it has to", async () => {
  const p = page();
  await p.open();
  p.records.show(["id-0"]);
  p.other("id-0", "name", "Zoe King");
  await p.news();
  expect(p.records.cell(p.at("id-0")).text).toBe("Zoe King");
  await wait(1900);
  expect([p.asked.list, p.list.get().ids[0]]).toEqual([1, "id-0"]);
  const letGo = p.list.hold();
  await wait(200);
  expect([p.asked.list, p.list.get().ids[0]]).toEqual([2, "id-0"]);
  letGo();
  expect(p.list.get().ids).toEqual(["id-1", "id-2", "id-0"]);
  await wait(60_000);
  expect(p.asked.list).toBe(2);
});

test("beyond 10,000 more IDs come when somebody gets there", async () => {
  const p = page(20_100);
  await p.open();
  expect([p.list.get().ids.length, p.list.get().count]).toEqual([10_050, 20_100]);
  await p.list.reach(100);
  expect(p.asked.ids).toBe(1);
  await p.list.reach(10_040);
  await p.list.reach(20_040);
  expect([p.list.get().ids.length, p.asked.ids]).toEqual([20_100, 3]);
});

test("a restored database starts anew, and unsaved text stays with its person", async () => {
  const p = page();
  await p.open();
  p.records.show(["id-0", "id-1", "id-2"]);
  const copy = p.copy();
  await p.edit("id-2", "name", "Cy Saved");
  p.other("id-1", "name", "Bea Gone");
  await p.news();
  p.records.type(p.at("id-0"), "Ada Typed");
  p.offline(true);
  await p.edit("id-1", "main_email", "bea@new.example");
  p.restore(copy);
  p.offline(false);
  await p.news();
  await wait(0);
  expect(p.heard.restored).toBe(1);
  const texts = ["id-0", "id-1", "id-2"].map((id) => p.records.get(id)!.name);
  expect(texts).toEqual(["Ada King", "Bea Long", "Cy Moss"]);
  // Also what they had not left yet, because the page closes the cell.
  const [typed, sent] = [p.at("id-0"), p.at("id-1", "main_email")];
  const kept = { state: "refused", problem: "restored" };
  expect(p.records.cell(typed)).toMatchObject({ text: "Ada Typed", ...kept });
  expect(p.records.cell(sent)).toMatchObject({ text: "bea@new.example", ...kept });
  // Nothing goes there by itself.
  await p.news();
  await wait(60_000);
  expect(p.saved("id-1")!.main_email).toBe("bea.long@example.com");
  expect(p.saved("id-0")!.name).toBe("Ada King");
  for (const at of [typed, sent]) {
    p.records.keepMine(at);
    await settled();
  }
  expect(p.saved("id-0")!.name).toBe("Ada Typed");
  expect(p.saved("id-1")!.main_email).toBe("bea@new.example");
});

test.each(["read", "saved"])(
  "a copy from after the last news shows, whatever the page %s since",
  async (did) => {
    const p = page();
    await p.open();
    p.records.show(["id-0"]);
    const earlier = await p.news();
    p.other("id-1", "name", "Bea Berg");
    const copy = p.copy();
    // Then only the save itself is answered, and not the read after it.
    if (did === "saved") p.hold();
    await p.edit("id-0", "name", "Ada Gone");
    expect(p.records.cell(p.at("id-0")).text).toBe("Ada Gone");
    await p.news(false, earlier);
    p.restore(copy);
    // The other history gets as far as the first one was.
    p.other("id-0", "name", "Ada Berg");
    await p.news();
    if (did === "saved") await p.release();
    await wait(0);
    expect(p.heard.restored).toBe(1);
    expect(p.records.cell(p.at("id-0")).text).toBe("Ada Berg");
  },
);

test("an answer from before a restore changes nothing after it", async () => {
  const p = page();
  await p.open();
  p.records.show(["id-0"]);
  const copy = p.copy();
  p.other("id-0", "name", "Ada Gone");
  p.hold();
  await p.news();
  p.restore(copy);
  const point = p.records.point();
  p.records.hear(point, {
    ...{ revision: 2, mark: "second 2", known: false },
    changed: [],
    many: [],
  });
  await settled();
  await p.release();
  await wait(0);
  expect(p.records.cell(p.at("id-0")).text).toBe("Ada King");
});

test.each([
  ["Mary Ann", "Lee", "Mary Ann Leeds", [["last_name", "Lee", "Leeds"]]],
  ["Mary Ann", "Lee", "Maria Ann Lee", [["first_name", "Mary Ann", "Maria Ann"]]],
  ["Ada", "King", "Ada Mary King", [["last_name", "King", "Mary King"]]],
  [
    "Ada",
    "King",
    "Eva  Long",
    [
      ["first_name", "Ada", "Eva"],
      ["last_name", "King", "Long"],
    ],
  ],
  ["Ada", "King", "Ada", [["last_name", "King", null]]],
  ["Ada", undefined, "Ada King", [["last_name", null, "King"]]],
  [
    "Ada",
    "King",
    " ",
    [
      ["first_name", "Ada", null],
      ["last_name", "King", null],
    ],
  ],
])("the name %s %s becomes %s", (first_name, last_name, want, edits) => {
  const saw = { kind: "contact", id: "a", version: 1, name: "", first_name, last_name };
  const found = columnNamed("name").edit(saw, want);
  expect(found.map((e) => [e.field, e.saw, e.want])).toEqual(edits);
});
test.each([
  [
    "a@x.example",
    ["a@x.example", "b@x.example"],
    "B@x.example",
    [
      ["emails", "a@x.example", null],
      ["emails", "b@x.example", "B@x.example"],
      ["main_email", "a@x.example", "B@x.example"],
    ],
  ],
  [
    "a@x.example",
    ["a@x.example"],
    "A@x.example",
    [
      ["emails", "a@x.example", "A@x.example"],
      ["main_email", "a@x.example", "A@x.example"],
    ],
  ],
  [
    "a@x.example",
    ["a@x.example"],
    "",
    [
      ["emails", "a@x.example", null],
      ["main_email", "a@x.example", null],
    ],
  ],
  [
    undefined,
    undefined,
    "a@x.example",
    [
      ["emails", null, "a@x.example"],
      ["main_email", null, "a@x.example"],
    ],
  ],
])("the address %s of %s becomes %s", (main_email, emails, want, edits) => {
  const saw = { kind: "contact", id: "a", version: 1, name: "", main_email, emails };
  const found = columnNamed("main_email").edit(saw, want);
  expect(found.map((e) => [e.field, e.saw, e.want])).toEqual(edits);
});

test("a space at the end of what is there stays while somebody goes on typing", async () => {
  const p = page();
  await p.open();
  const cell = () => p.records.cell(p.at("id-0", "main_email"));
  p.records.type(p.at("id-0", "main_email"), "ada.king@example.com ");
  expect(cell().text).toBe("ada.king@example.com ");
  // It is nothing that has to be saved, so what somebody else saves is there at once.
  expect(p.heard.unsaved).toBe(0);
  p.other("id-0", "main_email", "ada@new.example");
  await p.news();
  expect(cell()).toEqual({ text: "ada@new.example", saved: "ada@new.example" });
});

test("nobody can choose a record in the trash", async () => {
  const p = page(60);
  const like = (id: string) => ({ ...{ kind: "contact", id, name: "Same" }, because: ["name"] });
  p.alike.push(
    like("id-58") as SimilarRecord,
    { ...like("id-59"), trashed_at: "2026-12-28T10:00:00.000Z" } as SimilarRecord,
  );
  const found = await p.records.find("contact", "Name");
  const ids = found?.found.map(({ id }) => id);
  expect([ids?.includes("id-58"), ids?.includes("id-59"), found?.isAll]).toEqual([
    true,
    false,
    false,
  ]);
});

const kind = "contact";
test("lists with different queries live beside each other, and the same one is there once", async () => {
  const p = page();
  await p.open();
  const last = p.records.list({ kind, sort: [{ field: "name", descending: true }] });
  const ada = p.records.list({ kind, where: [{ field: "first_name", is: "is", value: "Ada" }] });
  const long = p.records.list({ kind, search: " long " });
  const none = p.records.list({ kind, search: "nobody" });
  expect(none.get()).toMatchObject({ isReading: true, failed: false });
  for (const list of [last, ada, long, none]) list.show();
  await wait(0);
  const ids = [p.list, last, ada, long, none].map((list) => list.get().ids);
  expect(ids).toEqual([["id-0", "id-1", "id-2"], ["id-2", "id-1", "id-0"], ["id-0"], ["id-1"], []]);
  expect(none.get()).toMatchObject({ count: 0, isReading: false, failed: false });
  // An empty filter, an empty search and the order that it has anyway say nothing.
  const same = { sort: [{ field: "name" }], where: [], search: " " };
  expect(p.records.list({ kind, ...same })).toBe(p.list);
  expect(p.records.list({ kind, search: "long" })).toBe(long);
  // Several have the same name, and what comes behind it counts among them.
  const both = { sort: [{ field: "name" }, { field: "last_name" }] };
  expect(p.records.list({ kind, ...both })).not.toBe(p.list);
  expect(p.queries.slice(0, 2)).toEqual([
    { kind },
    { kind, sort: [{ field: "name", descending: true }] },
  ]);
});

test("a list runs again after a change of the kinds that its answer names, and no other", async () => {
  const p = page();
  await p.open();
  const found = p.records.list({ kind, search: "ada" });
  found.show();
  await wait(5000);
  p.queries.length = 0;
  await p.elsewhere("company");
  await wait(5000);
  expect(p.queries).toEqual([{ kind, search: "ada" }]);
  await p.elsewhere("deal");
  await wait(5000);
  expect(p.queries.length).toBe(1);
  p.other("id-0", "name", "Eva King");
  await p.news();
  await wait(5000);
  expect(p.queries.length).toBe(3);
  expect(found.get().ids).toEqual([]);
});

test("a list runs again once the days of the workspace begin at another hour", async () => {
  const p = page();
  await p.open();
  await wait(5000);
  expect(p.asked.list).toBe(1);
  p.records.otherDays();
  await wait(5000);
  expect(p.asked.list).toBe(2);
});

test("a change during the first run of a list makes it run again", async () => {
  const p = page();
  await p.open();
  p.hold();
  const found = p.records.list({ kind, search: "ada" });
  found.show();
  await wait(0);
  p.queries.length = 0;
  await p.elsewhere("company");
  await p.release();
  await wait(5000);
  expect(p.queries).toEqual([{ kind, search: "ada" }]);
});

test("a list that takes long runs less often", async () => {
  const p = page();
  p.hold();
  await p.open();
  await wait(1000);
  await p.release();
  p.other("id-0", "name", "Zoe King");
  await p.news();
  await wait(9900);
  expect(p.asked.list).toBe(1);
  await wait(200);
  expect([p.asked.list, p.list.get().ids[0]]).toEqual([2, "id-1"]);
});

test("a list that nobody looks at asks for nothing, and is let go after a while", async () => {
  const p = page();
  await p.open();
  const query = { kind, search: "ada" };
  const list = p.records.list(query);
  const hide = list.show();
  await wait(0);
  hide();
  p.other("id-0", "name", "Ada Berg");
  await p.news();
  await wait(50_000);
  expect(p.queries.filter(({ search }) => search).length).toBe(1);
  // Whoever goes back in time has its rows at once, and what changed right after.
  expect(p.records.list(query)).toBe(list);
  expect(list.get().ids).toEqual(["id-0"]);
  const again = list.show();
  await wait(0);
  expect(p.queries.filter(({ search }) => search).length).toBe(2);
  await wait(5000);
  again();
  // It counts from when they left for the last time.
  await wait(50_000);
  expect(p.records.list(query)).toBe(list);
  await wait(20_000);
  expect(p.records.list(query)).not.toBe(list);
  // The one that somebody looks at stays.
  expect(p.records.list({ kind })).toBe(p.list);
});

test("whoever types on loads only the first rows of what they typed before", async () => {
  const p = page(300);
  p.hold();
  const list = p.records.list({ kind, search: "name" });
  const hide = list.show();
  await wait(0);
  hide();
  await p.release();
  expect([p.asked.ids, list.get().ids.length, list.get().count]).toEqual([0, 50, 297]);
  // Back there, it goes on.
  list.show();
  await wait(0);
  expect([p.asked.list, p.asked.ids, list.get().ids.length]).toEqual([1, 1, 297]);
});

test("another order says that it waits, and comes when they ask for it", async () => {
  const p = page();
  await p.open();
  const letGo = p.list.hold();
  p.other("id-1", "name", "Bea Lang");
  await p.news();
  await wait(2000);
  // The same order is nothing to wait for.
  expect([p.asked.list, p.list.get().isWaiting]).toEqual([2, false]);
  p.other("id-0", "name", "Zoe King");
  await p.news();
  await wait(2000);
  expect(p.list.get()).toMatchObject({ ids: ["id-0", "id-1", "id-2"], isWaiting: true });
  void p.list.renew();
  await wait(0);
  expect(p.list.get()).toMatchObject({ ids: ["id-1", "id-2", "id-0"], isWaiting: false });
  // They still hold it.
  p.other("id-0", "name", "Ada King");
  await p.news();
  await wait(2000);
  expect(p.list.get()).toMatchObject({ ids: ["id-1", "id-2", "id-0"], isWaiting: true });
  letGo();
  expect(p.list.get()).toMatchObject({ ids: ["id-0", "id-1", "id-2"], isWaiting: false });
});

test("the rows of the last search stay until the next is answered, and an older answer never comes back", async () => {
  const p = page();
  await p.open();
  const { result, rerender, unmount } = renderHook(
    ({ search }) => useChangingList(p.records, { kind, search }),
    { initialProps: { search: "" } },
  );
  const rows = () => [result.current.ids, result.current.isReading];
  expect(rows()).toEqual([["id-0", "id-1", "id-2"], false]);
  p.hold();
  rerender({ search: "ada" });
  await act(() => wait(0));
  rerender({ search: "bea" });
  await act(() => wait(0));
  expect(rows()).toEqual([["id-0", "id-1", "id-2"], true]);
  // The one about Bea arrives first, and the one about Ada after it.
  await act(() => p.release());
  expect(rows()).toEqual([["id-1"], false]);
  expect(result.current.list).toBe(p.records.list({ kind, search: "bea" }));
  p.offline(true);
  rerender({ search: "cy" });
  await act(() => wait(0));
  expect(result.current).toMatchObject({ ids: [], isReading: false, failed: true });
  unmount();
});

test("whoever asks for the order of now gets it, also what the list has not heard of yet", async () => {
  const p = page();
  await p.open();
  p.list.hold();
  p.other("id-0", "name", "Zoe King");
  // The page has no news of it, and it is within the pause.
  void p.list.renew();
  await wait(0);
  expect(p.list.get()).toMatchObject({ ids: ["id-1", "id-2", "id-0"], isWaiting: false });
  // A run that began before they asked is not the answer.
  p.hold();
  p.other("id-1", "name", "Yan Long");
  await p.news();
  await wait(2500);
  p.other("id-2", "name", "Ada Moss");
  let isDone = false;
  void p.list.renew().then(() => (isDone = true));
  await p.release();
  await wait(0);
  expect([isDone, p.list.get().ids]).toEqual([true, ["id-2", "id-1", "id-0"]]);
  // Without a connection they get what waits, and not nothing.
  p.other("id-2", "name", "Zed Moss");
  await p.news();
  await wait(2500);
  expect(p.list.get().isWaiting).toBe(true);
  p.offline(true);
  void p.list.renew();
  await wait(0);
  expect(p.list.get()).toMatchObject({ ids: ["id-1", "id-2", "id-0"], isWaiting: false });
});

test("an order that is held goes on further down, and the count waits with it", async () => {
  const p = page(20_100);
  await p.open();
  p.list.hold();
  p.remove("id-2");
  await p.news();
  await wait(3000);
  // The same names in another number are another list.
  expect(p.list.get()).toMatchObject({ count: 20_100, isWaiting: true });
  await p.list.reach(10_040);
  const { ids, count } = p.list.get();
  expect([ids.length, ids[0], ids.includes("id-2"), count]).toEqual([20_050, "id-0", true, 20_100]);
  // What waits is as long as what they see.
  await p.news();
  void p.list.renew();
  await wait(0);
  expect(p.list.get()).toMatchObject({ count: 20_099, isWaiting: false });
  expect(p.list.get().ids.length).toBeGreaterThanOrEqual(20_050);
});

test("the end of a long list comes although it is asked for while the list runs", async () => {
  const p = page(20_100);
  await p.open();
  p.other("id-0", "name", "Zoe King");
  await p.news();
  p.hold();
  await wait(2500);
  // It runs now, and nothing else asks again.
  await p.list.reach(20_099);
  expect(p.list.get().ids.length).toBe(10_050);
  await p.release();
  await wait(0);
  expect(p.list.get().ids.length).toBe(20_100);
});

test("a choice finds by the search of the server, further down than its first rows", async () => {
  const p = page(200);
  const found = await p.records.find(kind, "Name 00150");
  expect(found).toEqual({ found: [{ id: "id-150", name: "Name 00150" }], isAll: true });
});

test("more IDs that arrive late never replace those of a newer order", async () => {
  const p = page(20_100);
  await p.open();
  p.other("id-0", "name", "Zoe King");
  await p.news();
  p.hold();
  const more = p.list.reach(10_040);
  // The list is due while those are on their way.
  await wait(2500);
  expect(p.asked.list).toBe(1);
  await p.release();
  await more;
  await wait(0);
  expect([p.asked.list, p.list.get().ids[0]]).toEqual([2, "id-1"]);
});

test("rows that somebody deletes go at once and come back where they were, while others hold still", async () => {
  const p = page(5);
  await p.open();
  p.list.hold();
  const contact = (id: string) => ({ kind: "contact", id });
  const shows = () => [p.list.get().ids, p.list.get().count, p.list.get().isWaiting];
  p.records.deleteAll([contact("id-1"), contact("id-2"), contact("id-4")], "contacts");
  await settled();
  expect(shows()).toEqual([["id-0", "id-3"], 2, false]);
  await p.news();
  await wait(5000);
  // The database says the same, so there is nothing to update.
  expect(shows()).toEqual([["id-0", "id-3"], 2, false]);
  // Somebody else moves another one meanwhile. That waits.
  p.other("id-0", "name", "Zoe King");
  p.records.undoLast();
  await settled();
  expect(shows()[0]).toEqual(["id-0", "id-1", "id-2", "id-3", "id-4"]);
  await p.news();
  await wait(5000);
  expect(shows()).toEqual([["id-0", "id-1", "id-2", "id-3", "id-4"], 5, true]);
  expect(p.records.acts().map(({ what }) => what.did)).toEqual(["trashed", "trashed"]);
});

test("whoever was erased is in no list, act or cell of the page any more", async () => {
  const p = page();
  await p.open();
  const trash = p.records.list({ kind: "contact", trash: true });
  trash.show();
  const ada = { kind: "contact", id: "id-0" };
  p.records.delete(ada);
  p.records.type(p.at("id-0"), "Ada Lovelace");
  await p.news();
  await wait(5000);
  expect(trash.get().ids).toEqual(["id-0"]);
  p.records.erase(ada);
  await settled();
  expect(p.records.isMissing("id-0")).toBe(true);
  expect(trash.get()).toMatchObject({ ids: [], count: 0 });
  expect(p.records.acts().map(({ does }) => does)).toEqual(["erase"]);
  expect([p.records.undoLast(), p.heard.unsaved]).toEqual([false, 0]);
});

test("whoever a colleague erased leaves only what this person typed", async () => {
  const p = page();
  await p.open();
  p.records.show(["id-0", "id-1"]);
  await settled();
  p.records.type(p.at("id-0"), "Ada Typed");
  // A cell that is only open has nothing of theirs.
  p.records.type(p.at("id-0", "main_email"), "ada.king@example.com");
  p.offline(true);
  await p.edit("id-1", "name", "Bea Sent");
  p.offline(false);
  ["id-0", "id-1"].forEach(p.remove);
  await p.news();
  await wait(5000);
  const cells = () => [p.at("id-0"), p.at("id-1")].map((at) => p.records.cell(at));
  expect(cells()).toMatchObject([
    { text: "Ada Typed", saved: "" },
    { text: "Bea Sent", saved: "", state: "refused", problem: "missing" },
  ]);
  expect(p.records.cell(p.at("id-0", "main_email")).text).toBe("");
  const names = () => [p.at("id-0"), p.at("id-1")].map(p.records.nameOf);
  expect(names()).toEqual(["An erased contact", "An erased contact"]);
  // Until the page reads them anew it goes by what it kept.
  const copy = p.copy();
  p.other("id-2", "name", "Cy Berg");
  await p.news();
  p.restore(copy);
  p.hold();
  await p.news();
  expect(names().map((name) => name || "nothing")).toEqual(["nothing", "nothing"]);
});

test("what changed out of sight is not there until somebody looks at it", async () => {
  const p = page();
  await p.open();
  const leave = p.records.show(["id-0"]);
  p.records.show(["id-1"]);
  await settled();
  expect(p.records.cell(p.at("id-0")).text).toBe("Ada King");
  leave();
  p.remove("id-0");
  p.other("id-1", "name", "Bea Berg");
  await p.news();
  expect(p.records.get("id-0")).toBeUndefined();
  expect(p.records.get("id-1")!.name).toBe("Bea Berg");
  // Nothing happened to this one.
  expect(p.records.get("id-2")!.name).toBe("Cy Moss");
  p.records.show(["id-0"]);
  await settled();
  expect(p.records.isMissing("id-0")).toBe(true);
});

test("an answer from before somebody was erased does not bring them back", async () => {
  const p = page();
  await p.open();
  const timeline = p.records.timeline({ kind: "contact", id: "id-1" });
  p.other("id-1", "name", "Bea Secret");
  await p.news();
  p.records.show(["id-1"]);
  await settled();
  p.hold();
  timeline.show();
  void p.records.find("contact", "");
  await wait(0);
  // The page learns that they are gone, and only then come the answers from before.
  const old = p.later();
  ["id-0", "id-1"].forEach(p.remove);
  await p.news();
  await p.release();
  expect(p.records.isMissing("id-1")).toBe(true);
  await old();
  expect(p.records.get("id-0")).toBeUndefined();
  expect(JSON.stringify(timeline.get().entries ?? [])).not.toContain("Secret");
});

test("what is typed before a record is read is kept whole, wherever they go meanwhile", async () => {
  const p = page(5);
  await p.open();
  const leave = p.records.show(["id-0"]);
  for (const id of ["id-1", "id-2", "id-3", "id-4"]) p.other(id, "main_email", `${id}@new.example`);
  await p.news();
  p.hold();
  expect(p.records.get("id-1")).toBeUndefined();
  // Over what is there, and after it.
  for (const text of ["B", "Be", "Bex"]) p.records.type(p.at("id-1"), text);
  for (const text of [" ", " J", " Jr"]) p.records.type(p.at("id-2"), text, true);
  p.records.type(p.at("id-3"), "Never read");
  p.records.type(p.at("id-4"), " Jr", true);
  expect(p.records.cell(p.at("id-1"))).toMatchObject({ text: "Bex", state: "typing" });
  for (const id of ["id-1", "id-2", "id-3"]) p.records.finish(id);
  leave();
  expect(p.heard.unsaved).toBe(4);
  p.remove("id-3");
  await p.release();
  await p.news();
  await wait(1000);
  expect([p.saved("id-1")!.name, p.saved("id-2")!.name]).toEqual(["Bex", "Cy Moss"]);
  // Who went on after a value and left before they saw it is asked, and who is still there sees it.
  expect(p.records.cell(p.at("id-2"))).toMatchObject({
    ...{ text: "Jr", saved: "Cy Moss", state: "conflict" },
  });
  const still = p.records.cell(p.at("id-4"));
  expect(still).toMatchObject({ text: `${still.saved} Jr`, state: "typing" });
  expect(p.records.cell(p.at("id-3"))).toMatchObject({
    ...{ text: "Never read", state: "refused", problem: "missing" },
  });
  expect(p.records.needing()).toEqual([p.at("id-2"), p.at("id-3")]);
});

test("a refused edit names nobody who was erased, and no trash that they left", async () => {
  const p = page();
  await p.open();
  p.records.show(["id-0", "id-2"]);
  const has = { kind: "contact", id: "id-1", name: "Bea Long" };
  p.refuse({ problem: "taken", has });
  await p.edit("id-0", "main_email", "bea.long@example.com");
  expect(p.records.cell(p.at("id-0", "main_email"))).toMatchObject({ has: "Bea Long" });
  p.remove("id-1");
  p.refuse({ problem: "trashed" });
  await p.edit("id-2", "name", "Cy Typed");
  expect(p.records.cell(p.at("id-2")).problem).toBe("trashed");
  p.remove("id-2");
  await p.news();
  const cell = p.records.cell(p.at("id-0", "main_email"));
  expect(cell).toMatchObject({ state: "refused", problem: "taken" });
  expect(cell.has).toBeUndefined();
  expect(p.records.cell(p.at("id-2"))).toMatchObject({ text: "Cy Typed", problem: "missing" });
});

test("a name that somebody emptied is there again", async () => {
  const p = page();
  await p.open();
  await p.edit("id-0", "last_name", " ");
  expect(p.records.cell(p.at("id-0", "last_name"))).toEqual({ text: "King", saved: "King" });
  expect(p.asked.save).toEqual([]);
});

test("what the trash refused is saved once somebody brings the record back", async () => {
  const p = page();
  await p.open();
  p.records.show(["id-2"]);
  await settled();
  p.records.deleteAll([{ kind: "contact", id: "id-2" }], "contacts");
  await wait(0);
  await p.news();
  p.refuse({ problem: "trashed" });
  await p.edit("id-2", "main_email", "cy@typed.example");
  expect(p.records.cell(p.at("id-2", "main_email")).problem).toBe("trashed");
  p.refuse(undefined);
  p.records.restore({ kind: "contact", id: "id-2" });
  await wait(0);
  await p.news();
  expect(p.records.cell(p.at("id-2", "main_email")).state).toBeUndefined();
  expect(p.saved("id-2")?.main_email).toBe("cy@typed.example");
});

test("a job title stays with its person when the record or its company is gone", async () => {
  const p = page();
  await p.open();
  const title = (id: string) => p.at(id, "companies#");
  p.link("id-0", { id: "berg", job_title: "CEO" });
  await p.news();
  p.records.show(["id-0", "id-1"]);
  await settled();
  p.records.type(title("id-0"), "Chair");
  p.remove("id-0");
  await p.news();
  p.records.leave(title("id-0"));
  expect(p.records.cell(title("id-0"))).toMatchObject({ text: "Chair", problem: "missing" });
  // Nobody knew yet that this one is at no company.
  p.records.show([]);
  p.other("id-2", "name", "Cy Berg");
  await p.news();
  p.records.type(title("id-2"), "Adviser");
  p.records.leave(title("id-2"));
  await wait(0);
  p.records.show(["id-2"]);
  await settled();
  expect(p.records.cell(title("id-2"))).toMatchObject({ text: "Adviser", problem: "nowhere" });
  expect(p.records.needing()).toEqual([title("id-0"), title("id-2")]);
});

test("an undo says nothing of whoever was erased since", async () => {
  const p = page();
  await p.open();
  p.records.show(["id-0", "id-1", "id-2"]);
  const stayed = (id: string, has?: string) => ({
    ...{ kind: "contact", id, field: "emails", because: "taken" as const },
    ...{ want: "a@x.example", now: null },
    has: has ? { kind: "contact", id: has, name: p.saved(has)!.name } : null,
  });
  p.stays.push(stayed("id-1"), stayed("id-2", "id-1"), stayed("id-2"));
  p.records.delete({ kind: "contact", id: "id-0" });
  await settled();
  p.records.undoLast();
  await settled();
  const undone = () => p.records.acts().at(-1)!.undone!;
  expect([undone().stayed_count, undone().linked]).toEqual([3, []]);
  p.remove("id-1");
  await p.news();
  // That an address did not come back is true all the same.
  const left = { id: "id-2", want: "a@x.example", has: null };
  expect(undone()).toMatchObject({ stayed: [left, left], stayed_count: 2 });
  expect(JSON.stringify(undone())).not.toContain("Bea");
});

test("a company that was erased can be replaced, although its contact is no newer", async () => {
  let revision = 1;
  let isErased = false;
  const company = { kind: "company", id: "berg", version: 1, name: "Berg" };
  const contact = { kind: "contact", id: "ada", version: 1, name: "Ada" };
  const nothing = () => Promise.resolve(undefined);
  const records = createRecords(
    [contacts],
    {
      ...{
        ids: nothing,
        hits: nothing,
        save: nothing,
        history: nothing,
        list: nothing,
        fields: nothing,
      },
      ...{ similar: nothing, add: nothing, move: nothing, undo: nothing, erase: nothing },
      read(ids) {
        const ada = { ...contact, ...(!isErased && { companies: [{ id: "berg" }] }) };
        const all = [ada, ...(isErased ? [] : [company])].filter(({ id }) => ids.includes(id));
        return Promise.resolve({ revision, mark: "one", records: all, linked: [], people: [] });
      },
    },
    { restored: () => {}, unsaved: () => {} },
  );
  records.show(["ada"]);
  await settled();
  [revision, isErased] = [2, true];
  const changed = [{ kind: "company", id: "berg" }];
  records.hear(records.point(), { revision, mark: "one", known: true, changed, many: [] });
  await settled();
  expect(records.isMissing("berg")).toBe(true);
  expect(records.get("ada")).toEqual(contact);
});

test("what was asked before a restore is asked for again after it", async () => {
  const p = page();
  await p.open();
  const copy = p.copy();
  p.other("id-0", "name", "Ada Gone");
  p.hold();
  const found = p.records.find("contact", "Ada");
  const add = { kind: "contact", id: "new", add: { first_name: "Dee" } };
  const added = p.records.add("operation", [add]);
  const point = p.records.point();
  p.restore(copy);
  p.records.hear(point, {
    ...{ revision: 2, mark: "second 2", known: false },
    ...{ changed: [], many: [] },
  });
  await p.release();
  expect([await found, await added]).toEqual([undefined, undefined]);
  expect(p.records.acts()).toEqual([]);
  expect(p.records.get("id-0")?.name).not.toBe("Ada Gone");
});

test("what happened to a record is let go a while after nobody looks at it", async () => {
  const p = page();
  const about = { kind: "contact", id: "id-0" };
  const timeline = p.records.timeline(about);
  const hide = timeline.show();
  await wait(70_000);
  expect(p.records.timeline(about)).toBe(timeline);
  hide();
  await wait(50_000);
  expect(p.records.timeline(about)).toBe(timeline);
  await wait(20_000);
  expect(p.records.timeline(about)).not.toBe(timeline);
});
