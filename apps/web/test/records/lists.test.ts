import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import type { SimilarRecord } from "../../src/sync/records/types";
import { useChangingList } from "../../src/sync/records/use-records";
import { page, settled, wait } from "./page";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
afterEach(() => void vi.useRealTimers());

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
  p.records.days.moved();
  await wait(5000);
  expect(p.asked.list).toBe(2);
});

test("another rate or currency reaches the lists and fields with amounts, and no others", async () => {
  const [plain, p] = [page(), page()];
  p.currencies.push("EUR");
  for (const one of [plain, p]) {
    await one.records.learn(kind);
    await one.open();
    await wait(5000);
    one.currencies.push("GBP");
    one.records.otherRates();
    await wait(5000);
  }
  expect([plain.asked.list, p.asked.list]).toEqual([1, 2]);
  const value = p.records.fields(kind)?.find((one) => one.field === "value");
  expect(value).toMatchObject({ currencies: ["EUR", "GBP"] });
});

test("another stage or its chance reaches the fields and lists of an open page", async () => {
  const p = page();
  await p.records.learn(kind);
  await p.open();
  await wait(5000);
  const hears = (options: boolean) => {
    const news = { revision: 2, mark: "first 2", known: true, changed: [], many: [], options };
    p.records.hear(p.records.point(), news);
    return wait(5000);
  };
  p.currencies.push("EUR");
  await hears(false);
  expect(p.asked.list).toBe(1);
  // What is on its way already can be from before.
  p.hold();
  void p.records.learn(kind);
  p.currencies.push("GBP");
  await hears(true);
  await p.release();
  await wait(5000);
  expect(p.asked.list).toBe(2);
  const value = p.records.fields(kind)?.find((one) => one.field === "value");
  expect(value).toMatchObject({ currencies: ["EUR", "GBP"] });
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

test("a list whose first answer is older than that of another one hears what it missed", async () => {
  const p = page();
  p.hold();
  p.list.show();
  await wait(0);
  const late = p.later();
  // Somebody erases one before the page asks for its other list, and that answer comes first.
  p.remove("id-0");
  const other = p.records.list({ kind: "contact", search: "o" });
  other.show();
  await wait(0);
  await p.release();
  await late();
  for (let i = 0; i < 10; i++) {
    await p.news();
    await wait(30_000);
  }
  expect(p.list.get().ids).toEqual(["id-1", "id-2"]);
  expect(p.list.get().count).toBe(2);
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
  expect(found).toEqual({ found: [{ id: "id-150", kind, name: "Name 00150" }], isAll: true });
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

test("several records say the same as one change, and none of them leaves its list when that is taken back", async () => {
  const p = page(5);
  await p.open();
  p.list.hold();
  const [ids, at] = [["id-1", "id-2", "id-4"], { kind: "contact", column: "first_name" }];
  const names = () => ids.map((id) => p.saved(id)?.first_name);
  const before = names();
  const last = () => p.records.acts().at(-1)!;
  // One of them says so already.
  p.other("id-4", "name", "Zoe King");
  await p.news();
  p.records.editAll(ids, at, "Zoe");
  await settled();
  expect(names()).toEqual(["Zoe", "Zoe", "Zoe"]);
  expect(p.asked.changed).toEqual([["id-1", "id-2"]]);
  expect([last().state, last().what]).toMatchObject([
    "done",
    { did: "set", ids: ["id-1", "id-2"] },
  ]);
  p.records.undoLast();
  await settled();
  expect(names()).toEqual([...before.slice(0, 2), "Zoe"]);
  expect(p.list.get().ids).toHaveLength(5);
  // Nothing is left to take back after a change that nobody needed.
  p.records.editAll(["id-4"], at, "Zoe");
  await settled();
  expect([last().state, last().change, p.records.undoLast()]).toEqual(["done", undefined, false]);
  expect(p.asked.changed).toHaveLength(1);
});

test("somebody else was at one of several records, so none of them is changed", async () => {
  const p = page(3);
  await p.open();
  const at = { kind: "contact", column: "first_name" };
  p.other("id-1", "name", "Cleo Berg");
  p.records.editAll(["id-0", "id-1"], at, "Zoe");
  await settled();
  const { state, problem } = p.records.acts().at(-1)!;
  expect([state, problem, p.saved("id-0")?.first_name === "Zoe"]).toEqual([
    "refused",
    "changed",
    false,
  ]);
  expect(p.records.undoLast()).toBe(false);
  // They were read again meanwhile, so the next attempt goes through.
  p.records.editAll(["id-0", "id-1"], at, "Zoe");
  await settled();
  expect([p.saved("id-0")?.first_name, p.saved("id-1")?.first_name]).toEqual(["Zoe", "Zoe"]);
});
