import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { kinds } from "../src/features/native-blocks/crm/kinds";
import { isPointer } from "../src/sync/records/entries";
import { createRecords } from "../src/sync/records/records";
import type { About, Change, Entry, Pointer, Requests } from "../src/sync/records/types";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
afterEach(() => void vi.useRealTimers());
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** A page, and a server that says so many entries at a time. */
function page(about: About, count: number, { size = 2, counts = false } = {}) {
  let life = "one";
  let revision = 0;
  let entries: Entry[] = [];
  const mark = () => `${life}-${String(revision)}`;
  const happens = (record_id: string, kind = "contact") => {
    revision++;
    const made = { id: mark(), revision, in_force: true };
    entries = [{ entry: "change", kind, record_id, ...made } as Change, ...entries];
  };
  /** Somebody wrote this, or it is somewhere else now. */
  const writes = (id: string, kind = "note", at = 0) => {
    revision++;
    entries = entries.filter((one) => one.id !== id);
    entries.splice(at, 0, { entry: "pointer", kind, id, at: "2026-12-14T09:00:00Z" } as Pointer);
  };
  const [asked, held]: [(string | undefined)[], (() => void)[]] = [[], []];
  const limits: (number | undefined)[] = [];
  const erased = new Set<string>();
  let [holds, offline] = [false, false];
  const unused = () => Promise.resolve(undefined);
  const named = (id: string) =>
    erased.has(id) ? [] : [{ version: 1, id, name: `${id} read`, title: `${id} read` }];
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
      large: unused,
      job: unused,
      stopJob: unused,
      trashedFields: unused,
      countedFields: unused,
      option: unused,
      field: unused,
      mentions: unused,
      stays: unused,
      subjects: unused,
      put: unused,
    },
    read: (ids) => {
      const records = ids.flatMap(named).map((one) => ({ kind: "contact", ...one }));
      return Promise.resolve({ revision, mark: mark(), records, linked: [], people: [] });
    },
    async history(_, cursor, limit = size) {
      asked.push(cursor);
      limits.push(limit);
      const from = cursor ? entries.findIndex((one) => keyOf(one) === cursor) + 1 : 0;
      const some = entries.slice(from, from + limit);
      const older = entries.length - from - some.length;
      const answer = {
        ...{ revision, mark: mark(), entries: some, people: [] },
        linked: [
          { kind: "contact", id: "ada", version: 1, name: `Ada ${life}` },
          ...some
            .filter(isPointer)
            .flatMap(({ kind, id }) => named(id).map((n) => ({ kind, ...n }))),
        ],
        next: older ? keyOf(some.at(-1)!) : null,
        ...(counts && { older, available: [...new Set(entries.map(kindOf))] }),
      };
      if (holds) await new Promise<void>((resolve) => held.push(resolve));
      return offline ? undefined : answer;
    },
  };
  const keyOf = (one: Entry) => one.id;
  const kindOf = (one: Entry) => (isPointer(one) ? one.kind : "change");
  for (let i = 0; i < count; i++) happens(about.id ?? "ada", about.kind);
  const records = createRecords(kinds, requests, { restored: () => {}, unsaved: () => {} });
  const timeline = records.timeline(about);
  timeline.show();
  return {
    ...{ asked, limits, happens, writes, records, timeline },
    /** The revisions that show, or the record of an entry of its own. */
    shown: () =>
      timeline.get().entries?.map((one) => (isPointer(one) ? one.id : (one as Change).revision)),
    leaves: (id: string) => void (revision++, (entries = entries.filter((one) => one.id !== id))),
    erases(id: string) {
      revision++;
      erased.add(id);
      entries = entries.filter((one) => one.id !== id);
    },
    offline: (is: boolean) => void (offline = is),
    hold: () => void (holds = true),
    async release() {
      holds = false;
      held.splice(0).forEach((go) => go());
      await wait(0);
    },
    /** The page hears of a change. */
    async news(kind: string, id: string, known = true) {
      const news = {
        revision,
        mark: mark(),
        known,
        changed: known ? [{ kind, id }] : [],
        many: [],
      };
      records.hear(records.point()!, news);
      await wait(2000);
    },
    takenBack: () =>
      void (entries = entries.map((one) => (isPointer(one) ? one : { ...one, in_force: false }))),
    /** The database goes back to a copy with so many entries, and somebody goes on there. */
    restore(count: number) {
      [life, entries, revision] = ["two", entries.slice(-count), count];
      happens(about.id!, about.kind);
    },
  };
}
const ada = { kind: "contact", id: "ada" };

test("what this version does not know is left out, and an entry of its own is no mark", async () => {
  const p = page(ada, 1, { size: 25 });
  p.writes("one");
  p.writes("later", "note", 1);
  p.timeline.restart();
  await wait(0);
  expect(p.shown()).toEqual(["one", "later", 1]);
  expect(p.records.point()).toMatchObject({ revision: 3, mark: "one-3" });
  expect(p.records.called("one")).toBe("one read");
  const unknown = [{ entry: "future", id: "another" } as unknown as Entry];
  const given = { revision: 9, mark: "one-9", entries: unknown, linked: [], people: [] };
  const other = createRecords(
    kinds,
    { history: () => Promise.resolve(given) } as unknown as Requests,
    { restored: () => {}, unsaved: () => {} },
  );
  const timeline = other.timeline(ada);
  timeline.show();
  await wait(0);
  expect(timeline.get().entries).toEqual([]);
});

test("the older entries follow page by page up to the first one", async () => {
  const p = page(ada, 5);
  await wait(0);
  expect([p.shown(), p.timeline.get().hasMore]).toEqual([[5, 4], true]);
  expect(p.records.called("ada")).toBe("Ada one");
  await p.timeline.older();
  await p.timeline.older();
  expect([p.shown(), p.timeline.get().hasMore]).toEqual([[5, 4, 3, 2, 1], false]);
});

test("one that moved up between two pages stands once", async () => {
  const p = page(ada, 1);
  p.writes("call", "task");
  p.writes("mail", "task");
  p.writes("write", "task");
  p.timeline.restart();
  await wait(0);
  expect(p.shown()).toEqual(["write", "mail"]);
  // The place after the mail is where somebody put the first one meanwhile.
  p.writes("write", "task", 2);
  await p.timeline.older();
  await p.timeline.older();
  expect(p.shown()).toEqual(["write", "mail", "call", 1]);
});

test("after something new it ends at the same entry, and says truly how many follow", async () => {
  const p = page(ada, 9, { size: 3, counts: true });
  await wait(0);
  expect([p.shown(), p.timeline.get().older]).toEqual([[9, 8, 7], 6]);
  p.writes("note");
  await p.news("note", "note");
  expect([p.shown(), p.timeline.get().older]).toEqual([["note", 9, 8, 7], 6]);
  expect(p.limits.slice(-2)).toEqual([3, 1]);
  p.leaves("note");
  await p.news("note", "note");
  expect([p.shown(), p.timeline.get().older]).toEqual([[9, 8, 7], 6]);
  expect(p.timeline.get().available).toEqual(["change"]);
});

test("a day on which very much happens does not make the list ever longer", async () => {
  const p = page(ada, 30, { size: 25, counts: true });
  await wait(0);
  for (let i = 0; i < 300; i++) p.happens("ada");
  const { length } = p.asked;
  await p.news("contact", "ada");
  expect(p.shown()).toHaveLength(50);
  expect(p.asked).toHaveLength(length + 2);
});

test("somebody who is erased goes at once, and the others stay", async () => {
  const p = page(ada, 2, { size: 25, counts: true });
  p.writes("note");
  p.writes("file", "file");
  p.timeline.restart();
  await wait(0);
  p.records.show(["note"]);
  p.erases("note");
  const seen: unknown[] = [];
  p.timeline.watch(() => seen.push(p.shown()));
  await p.news("note", "note");
  // It is never empty meanwhile, which would close what somebody has open.
  expect(seen[0]).toEqual(["file", 2, 1]);
  expect(p.shown()).toEqual(["file", 2, 1]);
});

test("an answer from before an erase brings nobody back", async () => {
  const p = page(ada, 2, { size: 25, counts: true });
  p.writes("note");
  p.timeline.restart();
  await wait(0);
  p.records.show(["note"]);
  p.hold();
  p.happens("ada");
  await p.news("contact", "ada");
  p.erases("note");
  await p.news("note", "note");
  const seen: unknown[] = [];
  p.timeline.watch(() => seen.push(p.shown()));
  await p.release();
  await wait(2000);
  expect(p.shown()).toEqual([4, 2, 1]);
  expect(seen.flat()).not.toContain("note");
});

test("a change shows with every entry that was there, and what was taken back says so", async () => {
  const p = page(ada, 5);
  await wait(0);
  await p.timeline.older();
  p.takenBack();
  p.happens("ada");
  await p.news("contact", "ada");
  expect(p.shown()).toEqual([6, 5, 4, 3]);
  expect(p.timeline.get().entries!.map((one) => "in_force" in one && one.in_force)).toEqual([
    ...[true, false, false, false],
  ]);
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
