import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { kinds } from "../../src/features/native-blocks/crm/kinds";
import { createRecords } from "../../src/sync/records/records";
import type {
  Field,
  FieldChange,
  Job,
  JobProgress,
  Large,
  News,
  OptionChange,
  Problem,
  Requests,
} from "../../src/sync/records/types";
import { own } from "../own-fields";
import { jobTitle } from "./job-title";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
afterEach(() => void vi.useRealTimers());
const settled = () => vi.advanceTimersByTimeAsync(0);

const about = (field: string, name: string) => ({
  ...{ field, name, needed: false, made: false, operators: [] },
});
const options = [{ id: "customer", name: "Customer", colour: "blue" }];
const fields = [
  { ...about("status", "Status"), type: "choice", options },
  { ...about("owner", "Owner"), type: "person" },
  { ...about("worth", "Worth"), type: "money", currencies: ["CZK", "EUR"] },
  own("several"),
  {
    ...{ ...about("companies", "Companies"), type: "link", kind: "company", most: 20 },
    parts: [jobTitle],
  },
  { ...about("main_company", "Main company"), type: "main", of: "companies" },
] as unknown as Field[];
const ids = Array.from({ length: 600 }, (_, at) => `id-${String(at)}`);
const status = { kind: "contact", column: "status" };

/** A server with large changes of two people, and any number of pages that follow them. */
function server() {
  const jobs = new Map<string, Job>();
  const asked: [name: string, what: unknown][] = [];
  const now = { refuses: undefined as { problem: Problem; records?: number } | undefined };
  const isDeaf = new Set<string>();
  /** What a list of contacts has. */
  const listed = [...ids];
  function add(more: Partial<Job>) {
    const id = `job-${String(jobs.size + 1)}`;
    const job: Job = {
      ...{ id, run: `run-${String(jobs.size + 1)}`, account_id: "me", kind: "contact" },
      ...{ fields: ["status"], state: "running", same: 0, total: 600, done: 0, changed: 0 },
      ...{ skipped: 0, reasons: [], ...more },
    };
    jobs.set(id, job);
    return job;
  }
  const answer = <T>(name: string, what: unknown, give: () => T) => {
    asked.push([name, what]);
    return Promise.resolve(isDeaf.has(name) ? undefined : give());
  };
  const made = new Map<string, Job>();
  const point = { revision: 1, mark: "1" };
  const requests = new Proxy(
    {
      fields: () => Promise.resolve(fields),
      read: () => Promise.resolve({ revision: 1, mark: "1", records: [], linked: [], people: [] }),
      list: () =>
        Promise.resolve({
          ...{ revision: 1, mark: "1", linked: [], people: [], depends_on: ["contact"] },
          ...{ records: listed.map((id) => ({ id })), count: listed.length },
        }),
      large(operation: string, what: Large) {
        return answer("large", what, () => {
          if (now.refuses) return now.refuses;
          const job = made.get(operation) ?? add({ fields: Object.keys(what.set ?? {}) });
          made.set(operation, job);
          return jobs.get(job.id)!;
        });
      },
      option(operation: string, what: OptionChange) {
        const more = { fields: [what.list], option_ids: ["id" in what ? what.id : ""] };
        return answer("option", what, () => ({ ...{ records: 0, job: add(more) }, ...point }));
      },
      field(operation: string, what: FieldChange) {
        const job = add({ fields: ["own.tier"], option_ids: ["gold"] });
        return answer("field", what, () => ({ field: "own.tier", name: "Tier", job, ...point }));
      },
      job: (id: string) => answer("job", id, () => jobs.get(id) ?? null),
      stopJob: (id: string) =>
        answer("stop", id, () => {
          step(id, { state: "stopped", reason: "stopped" });
          return jobs.get(id)!;
        }),
      undo(operation: string, target: string) {
        return answer("undo", [operation, target], () => {
          const job =
            [...jobs.values()].find((one) => one.run === operation) ??
            add({ run: operation, undoes: target });
          const left = job.state === "done" ? 0 : 2;
          return {
            ...{ undo: operation, changes: 3 - left, records: job.changed, left, job },
            ...{ stayed: [], stayed_count: 0, linked: [], people: [], revision: 1, mark: "1" },
          };
        });
      },
    } as unknown as Partial<Requests>,
    { get: (its, name) => its[name as keyof Requests] ?? (() => Promise.resolve(undefined)) },
  ) as Requests;
  function step(id: string, more: Partial<Job>) {
    jobs.set(id, { ...jobs.get(id)!, ...more });
  }
  /** What the news say of these. */
  const progress = (...those: string[]): JobProgress[] =>
    those.map((id) => {
      const { account_id, kind, fields, total, done, changed, skipped, same, state } =
        jobs.get(id)!;
      const ended = state !== "running" && state !== "waiting";
      return { id, account_id, kind, fields, total, done, changed, skipped, same, ended };
    });
  const kept = new Map<string, string>();
  async function page({ isFresh = false } = {}) {
    const heard = { unsaved: 0 };
    const records = createRecords(kinds, requests, {
      restored: () => {},
      unsaved: (count) => (heard.unsaved = count),
      ...{ own: kept, me: "me" },
    });
    if (!isFresh) await records.learn("contact");
    const point = { revision: 1, mark: "1" };
    records.show(["id-1"]);
    await settled();
    const hear = async (...those: string[]) => {
      const news = { ...point, known: true, changed: [], many: [], progress: progress(...those) };
      records.hear({ ...point, seen: [] }, news as unknown as News);
      await settled();
    };
    return { records, hear, heard, act: () => records.acts().at(-1) };
  }
  return { jobs, asked, now, isDeaf, listed, add, step, page };
}

test("more records than one save takes are changed by the server, with the filter of the page", async () => {
  const s = server();
  const p = await s.page();
  const filter = { where: [{ field: "city", is: "is" as const, value: "Brno" }], search: "ada" };
  p.records.editAll(ids, status, "customer", { filter });
  await settled();
  expect(s.asked).toEqual([
    ["large", { kind: "contact", ...filter, set: { status: "customer" }, count: 600 }],
  ]);
  expect(p.act()).toMatchObject({ state: "doing", change: "run-1", job: { done: 0 } });
  // Nothing of it is lost with this page.
  expect(p.heard.unsaved).toBe(0);
  s.step("job-1", { done: 250, changed: 240, skipped: 10 });
  await p.hear("job-1");
  expect(p.act()!.job).toMatchObject({ done: 250, changed: 240 });
  expect(s.asked).toHaveLength(1);
  const reasons = [{ id: "id-1", reason: "changed" as const }];
  s.step("job-1", { state: "done", done: 600, changed: 599, skipped: 1, reasons });
  await p.hear("job-1");
  expect(p.act()).toMatchObject({ state: "done", job: { reasons } });
  p.records.undoLast();
  await settled();
  expect(s.asked.at(-1)).toEqual(["undo", [p.act()!.id, "run-1"]]);
});

test("without all of a list their IDs are sent, and deleting needs no value", async () => {
  const s = server();
  const p = await s.page();
  p.records.deleteAll(
    ids.map((id) => ({ kind: "contact", id })),
    "contacts",
  );
  await settled();
  expect(s.asked).toEqual([["large", { kind: "contact", ids, trash: true, count: 600 }]]);
  expect(p.act()).toMatchObject({ does: "delete", what: { did: "large", fields: [] } });
});

test("if other records fit by now nothing is changed, and they can say so again", async () => {
  const s = server();
  const p = await s.page();
  s.now.refuses = { problem: "count_changed", records: 603 };
  const saved = vi.fn();
  p.records.editAll(ids, status, "customer", { filter: {}, saved });
  await settled();
  expect(p.act()).toMatchObject({ state: "refused", problem: "count_changed", fits: 603 });
  expect(saved).toHaveBeenCalledOnce();
  expect(p.records.undoLast()).toBe(false);
  s.now.refuses = undefined;
  p.records.large.again(p.act()!.id);
  await settled();
  expect(s.asked.at(-1)).toEqual([
    "large",
    { kind: "contact", where: [], set: { status: "customer" }, count: 603 },
  ]);
  expect(p.records.acts()).toHaveLength(1);
  expect(p.act()).toMatchObject({ state: "doing" });
});

test("what the server would take away unseen is not sent", async () => {
  const s = server();
  const p = await s.page();
  const refused = vi.fn(() => true);
  const set = async (column: string, want: string) => {
    p.records.editAll(ids, { kind: "contact", column }, want, { refused });
    await settled();
    return (s.asked.at(-1)?.[1] as Large | undefined)?.set;
  };
  expect(await set("main_company", "acme")).toBeUndefined();
  expect(refused).toHaveBeenCalledWith("too_many");
  expect(p.records.takesMany({ kind: "contact", column: "main_company" })).toBe(false);
  expect(p.records.takesMany(status)).toBe(true);
  expect(await set("owner", "")).toEqual({ owner: null });
  expect(await set("own.several", "north")).toEqual({ "own.several": ["north"] });
  expect(await set("own.several", "")).toEqual({ "own.several": [] });
  expect(await set("companies.job_title", "Head")).toEqual({ "companies.job_title": "Head" });
  // Each keeps its own currency, unless somebody says one.
  expect(await set("worth", "12k")).toMatchObject({ worth: { currency: null } });
  expect(await set("worth", "12 EUR")).toMatchObject({ worth: { currency: "EUR" } });
});

test("its message is there after a reload and in another window, until they close it", async () => {
  const s = server();
  const first = await s.page();
  first.records.editAll(ids, status, "customer");
  await settled();
  const other = await s.page();
  await other.hear("job-1");
  expect(other.act()).toMatchObject({ state: "doing", does: "edit", change: "run-1" });
  s.step("job-1", { state: "done", done: 600, changed: 600 });
  // It ended while no page was there.
  const next = await s.page({ isFresh: true });
  await next.hear();
  // It names what was changed, although nobody looked at a record there.
  expect(next.records.column(status)).toMatchObject({ label: "Status" });
  expect(next.act()).toMatchObject({ state: "done", job: { changed: 600 } });
  expect(next.records.acts()).toHaveLength(1);
  next.records.large.closed(next.act()!.id);
  const last = await s.page();
  await last.hear();
  expect(last.records.acts()).toEqual([]);
  await other.hear("job-1");
  expect(other.act()).toMatchObject({ state: "done" });
});

test("nobody gets the message of somebody else, but sees that they are changing records", async () => {
  const s = server();
  const p = await s.page();
  s.add({ account_id: "mara", state: "waiting" });
  s.add({ account_id: "jonas", done: 250 });
  await p.hear("job-1", "job-2");
  expect(p.records.acts()).toEqual([]);
  expect(p.records.jobs.running("contact")).toMatchObject({ account_id: "jonas" });
  expect(p.records.jobs.running("deal")).toBeUndefined();
  s.step("job-2", { state: "done" });
  await p.hear("job-2");
  expect(p.records.jobs.running("contact")).toMatchObject({ account_id: "mara" });
  s.step("job-1", { done: 500 });
  await p.hear("job-1");
  expect(p.records.jobs.latest({ id: "job-1" } as JobProgress)).toMatchObject({ done: 500 });
  expect(s.asked).toEqual([]);
});

test("one that waits learns for whom, and that its turn came", async () => {
  const s = server();
  const p = await s.page();
  const mara = { account_id: "mara", name: "Mara", username: "mara", left: false };
  s.add({ account_id: "mara", done: 250 });
  const mine = s.add({ state: "waiting", waiting_for: mara });
  await p.hear("job-1", mine.id);
  expect(p.act()!.job).toMatchObject({ state: "waiting", waiting_for: { name: "Mara" } });
  s.step("job-1", { state: "done" });
  s.step(mine.id, { state: "running", waiting_for: null });
  await p.hear("job-1");
  expect(p.act()!.job).toMatchObject({ state: "running", waiting_for: null });
});

test("stopping is asked for until it is answered, and what was done can be taken back", async () => {
  const s = server();
  const p = await s.page();
  p.records.editAll(ids, status, "customer");
  await settled();
  s.step("job-1", { done: 250, changed: 250 });
  s.isDeaf.add("stop");
  p.records.stop(p.act()!.id);
  await settled();
  expect(p.act()).toMatchObject({ state: "doing", isStopping: true });
  s.isDeaf.clear();
  await p.hear();
  expect(p.act()).toMatchObject({ state: "stopped", change: "run-1", job: { done: 250 } });
  expect(s.asked.filter(([name]) => name === "stop")).toHaveLength(2);
});

test("an undo of it goes on by itself, lets others go first, and goes on after a stop", async () => {
  const s = server();
  const p = await s.page();
  s.add({ state: "done", done: 600, changed: 600 });
  const what = { did: "large" as const, kind: "contact", fields: ["status"], records: 600 };
  p.records.undo("run-1", what);
  await settled();
  const first = p.act()!;
  expect(first).toMatchObject({ does: "undo", state: "doing", job: { undoes: "run-1" } });
  expect(p.heard.unsaved).toBe(0);
  // Another undo does not wait for thousands of records.
  p.records.undo("something-else", { did: "save", records: 2 });
  await settled();
  expect(s.asked.at(-1)).toEqual(["undo", [p.act()!.id, "something-else"]]);
  p.records.stop(first.id);
  await settled();
  const stopped = () => p.records.acts().find(({ id }) => id === first.id);
  expect(stopped()).toMatchObject({ state: "stopped" });
  // It can go on after a reload as well.
  const later = await s.page();
  await later.hear();
  const same = later.records.acts().find(({ target }) => target === "run-1");
  expect(same).toMatchObject({ does: "undo", state: "stopped" });
  const before = s.jobs.size;
  p.records.goOn(first.id);
  await settled();
  expect(s.jobs.size).toBe(before + 1);
  const again = p.act()!;
  expect(again).toMatchObject({ state: "doing", target: "run-1" });
  expect(again.id).not.toBe(first.id);
  s.step(again.job!.id, { state: "done", done: 600, changed: 600 });
  await p.hear(again.job!.id);
  expect(p.act()).toMatchObject({ state: "done", undone: { left: 0 } });
});

test("whoever deletes them sees them go and come back, unless a cell is open", async () => {
  const s = server();
  const p = await s.page();
  const list = p.records.list({ kind: "contact" });
  list.show();
  // Their cursor is in the table, as after each deletion.
  list.hold({ id: "id-1" });
  await settled();
  const those = ids.map((id) => ({ kind: "contact", id }));
  p.records.deleteAll(those, "contacts");
  await settled();
  s.listed.length = 0;
  s.step("job-1", { state: "done", done: 600, changed: 600 });
  await p.hear("job-1");
  expect(list.get()).toMatchObject({ ids: [], count: 0, isWaiting: false });
  p.records.undoLast();
  await settled();
  const letGo = list.hold({ id: "id-1", isFirm: true });
  s.listed.push(...ids);
  s.step("job-2", { state: "done", done: 600, changed: 600 });
  await p.hear("job-2");
  expect(p.act()).toMatchObject({ does: "undo", state: "done" });
  expect(list.get()).toMatchObject({ count: 0, isWaiting: true });
  letGo();
});

test("a page that hears nothing for long asks how far its own is, and no other", async () => {
  const s = server();
  const p = await s.page();
  p.records.editAll(ids, status, "customer");
  s.add({ account_id: "mara" });
  await settled();
  s.asked.length = 0;
  p.records.hear(undefined, undefined);
  await settled();
  expect(s.asked).toEqual([]);
  s.step("job-2", { done: 500 });
  await vi.advanceTimersByTimeAsync(6000);
  p.records.hear({ revision: 1, mark: "1", seen: [] }, undefined);
  await settled();
  expect(s.asked).toEqual([]);
  // Without a record there are no news either, so it asks sooner.
  p.records.hear(undefined, undefined);
  await settled();
  expect(s.asked).toEqual([["job", "job-2"]]);
  expect(p.act()!.job).toMatchObject({ done: 500 });
});

test("an option of many records goes as soon as the server is through, and one undo brings it back", async () => {
  const s = server();
  const p = await s.page();
  const said = { name: "Customer", what: "removed" as const, to: "Lead", refused: () => false };
  const change = { list: "status", id: "customer", remove: { to: "lead" } };
  await p.records.changeOption(change, said).done;
  expect(p.act()).toMatchObject({ state: "doing", change: "run-1", job: { id: "job-1" } });
  const status = () => p.records.fields("contact")!.find(({ field }) => field === "status");
  expect(status()).toMatchObject({ options: [{ id: "customer", removing: true }] });
  // Nobody had it any more by then, and it is gone all the same.
  s.step("job-1", { state: "done", done: 600 });
  await p.hear("job-1");
  expect(p.act()).toMatchObject({ state: "done" });
  expect(p.records.undoLast()).toBe(true);
  await settled();
  expect(s.asked.at(-1)).toEqual(["undo", [p.act()!.id, "run-1"]]);
});

test("the form of a field is answered while its records still change, and has one undo", async () => {
  const s = server();
  const p = await s.page();
  const change = { kind: "contact", id: "id-tier", edit: { name: "Rank" }, saw: { name: "Tier" } };
  expect(await p.records.changeField("one", change)).toEqual({ field: "own.tier" });
  expect(p.act()).toMatchObject({ state: "doing", what: { did: "field", name: "Rank" } });
  s.step("job-1", { state: "stopped", reason: "stopped" });
  await p.hear("job-1");
  // Its new name stays, so there is something to take back.
  expect(p.records.undoLast()).toBe(true);
  await settled();
  expect(s.asked.at(-1)).toEqual(["undo", [p.act()!.id, "run-1"]]);
});
