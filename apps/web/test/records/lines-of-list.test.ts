import { expect, test } from "vitest";

import { createList } from "../../src/sync/records/list";
import type { DayOfList } from "../../src/sync/records/new-day";
import type { Requests } from "../../src/sync/records/types";

const day: DayOfList = {
  today: () => undefined,
  isPointing: () => false,
  waits: () => {},
  answered: () => {},
} as unknown as DayOfList;
const store = { history: () => 1, take: () => {}, shows: () => {}, get: () => undefined } as never;
const wait = () => new Promise((go) => setTimeout(go));

/** A list of 120 notes, of which the server says each time which run it is. */
function notes() {
  let run = 0;
  const asked: { ids: string[]; lines: string | undefined }[] = [];
  let total = 200;
  const all = Array.from({ length: 120 }, (_, at) => `n${String(at)}`);
  const point = { revision: 1, mark: "one", depends_on: ["note"], linked: [], people: [] };
  const requests = {
    list: () => {
      run++;
      const records = all.slice(0, 50).map((id) => ({ kind: "note", id, version: 1 }));
      const lines = { n0: `run ${String(run)}` };
      const overall = { count: total, writers: [] };
      return Promise.resolve({ ...point, count: 120, records, next: "50", lines, overall });
    },
    ids: () => Promise.resolve({ ...point, ids: all.slice(50), next: null }),
    read: (ids: string[], _: boolean, lines?: string) => {
      asked.push({ ids, lines });
      const said = Object.fromEntries(ids.map((id) => [id, `run ${String(run)}`]));
      return Promise.resolve({ ...point, records: [], lines: said });
    },
  } as unknown as Requests;
  const query = { kind: "note", search: "sail", overall: true, lines: true };
  const list = createList(query, { requests, store, day, missing: () => [] });
  return { list, asked, less: () => total-- };
}

test("the lines about notes further down are asked for once, and again after the next answer", async () => {
  const p = notes();
  p.list.show();
  await wait();
  expect(p.list.get().lines).toEqual({ n0: "run 1" });
  await p.list.describe(["n3", "n60", "n61"]);
  await p.list.describe(["n60"]);
  expect(p.asked).toEqual([{ ids: ["n60", "n61"], lines: "sail" }]);
  expect(p.list.get().lines).toMatchObject({ n60: "run 1" });
  p.list.refresh();
  await wait();
  // What was said stays until somebody knows better.
  expect(p.list.get().lines).toMatchObject({ n0: "run 2", n60: "run 1" });
  await p.list.describe(["n60"]);
  expect(p.list.get().lines).toMatchObject({ n60: "run 2" });
});

test("how many there are of all is from the same moment as how many were found", async () => {
  const p = notes();
  p.list.show();
  await wait();
  expect([p.list.get().count, p.list.get().overall?.count]).toEqual([120, 200]);
  p.less();
  p.list.refresh();
  await wait();
  expect(p.list.get().overall?.count).toBe(199);
});
