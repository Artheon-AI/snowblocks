import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { kinds } from "../src/features/native-blocks/crm/kinds";
import { createRecords } from "../src/sync/records/records";
import type { About, Change, History, Requests } from "../src/sync/records/types";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
afterEach(() => void vi.useRealTimers());
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** A page, and a server that says two entries at a time. */
function page(about: About, count: number, extra: History["entries"] = []) {
  let life = "one";
  let entries: Change[] = [];
  const happens = (record_id: string, kind = "contact") => {
    const revision = entries.length + 1;
    const made = { id: `${life}-${String(revision)}`, revision, in_force: true };
    entries = [{ entry: "change", kind, record_id, ...made } as Change, ...entries];
  };
  const [asked, held]: [(string | undefined)[], (() => void)[]] = [[], []];
  let [holds, offline] = [false, false];
  const unused = () => Promise.resolve(undefined);
  const requests: Requests = {
    ...{
      list: unused,
      ids: unused,
      hits: unused,
      board: unused,
      column: unused,
      save: unused,
      fields: unused,
      similar: unused,
      add: unused,
    },
    ...{
      move: unused,
      undo: unused,
      change: unused,
      erase: unused,
      run: unused,
      keepRun: unused,
      option: unused,
      mentions: unused,
      stays: unused,
      subjects: unused,
      put: unused,
    },
    read: (ids) => {
      const records = ids.map((id) => ({ kind: "contact", id, version: 1, name: `${id} read` }));
      const [{ revision, id: mark }] = entries as [Change];
      return Promise.resolve({ revision, mark, records, linked: [], people: [] });
    },
    async history(_, cursor) {
      asked.push(cursor);
      const from = Number(cursor ?? 0);
      const answer = {
        entries: [...extra, ...entries.slice(from, from + 2)],
        linked: [{ kind: "contact", id: "ada", version: 1, name: `Ada ${life}` }],
        ...{ people: [], next: from + 2 < entries.length ? String(from + 2) : null },
      };
      if (holds) await new Promise<void>((resolve) => held.push(resolve));
      return offline ? undefined : answer;
    },
  };
  for (let i = 0; i < count; i++) happens(about.id ?? "ada", about.kind);
  const records = createRecords(kinds, requests, { restored: () => {}, unsaved: () => {} });
  const timeline = records.timeline(about);
  timeline.show();
  return {
    ...{ asked, happens, records, timeline },
    /** The revisions that show. */
    shown: () => timeline.get().entries?.map(({ revision }) => revision),
    offline: (is: boolean) => void (offline = is),
    hold: () => void (holds = true),
    async release() {
      holds = false;
      held.splice(0).forEach((go) => go());
      await wait(0);
    },
    /** The page hears of a change. */
    async news(kind: string, id: string, known = true) {
      const [{ revision, id: mark }] = entries as [Change];
      const news = { revision, mark, known, changed: known ? [{ kind, id }] : [], many: [] };
      records.hear(records.point()!, news);
      await wait(2000);
    },
    takenBack: () => void (entries = entries.map((one) => ({ ...one, in_force: false }))),
    /** The database goes back to a copy with so many entries, and somebody goes on there. */
    restore(count: number) {
      [life, entries] = ["two", entries.slice(-count)];
      happens(about.id!, about.kind);
    },
  };
}

test("entries the page cannot show never become the mark of a change", async () => {
  const unknown = { entry: "future", id: "another" } as unknown as Change;
  const p = page({ kind: "contact", id: "ada" }, 1, [
    { entry: "pointer", kind: "note", id: "one", at: "2020-03-01T10:00:00Z" },
    unknown,
  ]);
  await wait(0);
  expect(p.shown()).toEqual([1]);
  expect(p.records.point()).toMatchObject({ revision: 1, mark: "one-1" });
});

test("the older entries follow page by page up to the first one", async () => {
  const p = page({ kind: "contact", id: "ada" }, 5);
  await wait(0);
  expect([p.shown(), p.timeline.get().hasMore]).toEqual([[5, 4], true]);
  expect(p.records.called("ada")).toBe("Ada one");
  await p.timeline.older();
  await p.timeline.older();
  expect([p.shown(), p.timeline.get().hasMore]).toEqual([[5, 4, 3, 2, 1], false]);
});

test("a change shows with every entry that was there, and what was taken back says so", async () => {
  const p = page({ kind: "contact", id: "ada" }, 5);
  await wait(0);
  await p.timeline.older();
  p.takenBack();
  p.happens("ada");
  await p.news("contact", "ada");
  expect(p.shown()).toEqual([6, 5, 4, 3]);
  expect(p.timeline.get().entries!.map((one) => one.in_force)).toEqual([true, false, false, false]);
  const { length } = p.asked;
  await p.news("contact", "bea");
  await p.news("company", "berg");
  expect(p.asked).toHaveLength(length);
});

test("a company hears of its contacts, and one of its fields does not", async () => {
  for (const [fields, shown] of [
    [undefined, [2, 1]],
    [["name"], [1]],
  ] as const) {
    const p = page({ kind: "company", id: "berg", ...(fields && { fields: [...fields] }) }, 1);
    await wait(0);
    p.happens("ada");
    await p.news("contact", "ada");
    expect(p.shown()).toEqual(shown);
  }
});

test("everything hears of everything", async () => {
  const p = page({}, 1);
  await wait(0);
  p.happens("berg", "company");
  await p.news("company", "berg");
  expect(p.shown()).toEqual([2, 1]);
});

test("nothing from before a copy came back is left", async () => {
  const p = page({ kind: "contact", id: "ada" }, 5);
  await wait(0);
  // An answer from before is still on its way when the page hears of it.
  p.hold();
  void p.timeline.older();
  await wait(0);
  p.restore(1);
  await p.news("contact", "ada", false);
  expect(p.shown()).toBeUndefined();
  const seen: unknown[] = [];
  p.timeline.watch(() => {
    const { entries = [], failed } = p.timeline.get();
    seen.push(failed, ...entries.map(({ id }) => id));
  });
  await p.release();
  await wait(2000);
  expect(p.timeline.get().entries!.map(({ id }) => id)).toEqual(["two-2", "one-1"]);
  // Neither as an entry nor as a failure.
  for (const late of ["one-4", true]) expect(seen).not.toContain(late);
  expect(p.records.called("ada")).toBe("Ada two");
  expect(p.timeline.get().isReading).toBe(false);
});

test("whoever asks for older ones while it is read again gets them", async () => {
  const p = page({ kind: "contact", id: "ada" }, 5);
  await wait(0);
  p.happens("ada");
  p.hold();
  await p.news("contact", "ada");
  void p.timeline.older();
  expect(p.timeline.get().isReading).toBe(true);
  await p.release();
  expect([p.shown(), p.timeline.get().isReading]).toEqual([[6, 5, 4, 3], false]);
});

test("without an answer it keeps what it has and tries again", async () => {
  const p = page({ kind: "contact", id: "ada" }, 3);
  await wait(0);
  p.offline(true);
  await p.timeline.older();
  expect([p.shown(), p.timeline.get().failed]).toEqual([[3, 2], true]);
  p.offline(false);
  p.timeline.retry();
  await wait(0);
  expect(p.timeline.get().failed).toBe(false);
  await p.timeline.older();
  expect(p.shown()).toEqual([3, 2, 1]);
});
