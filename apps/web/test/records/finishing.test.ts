import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { doneTasks, openTasks, tasksOn } from "./tasks";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
afterEach(() => void vi.useRealTimers());
const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

const today = "2026-12-16";
const task = (id: string, due?: string) => ({ id, title: `Task ${id}`, ...(due && { due }) });

/** Two are late, one is due today, two later, and one has no day. */
async function open({ more = 0 } = {}) {
  const p = tasksOn(today, [
    ...[task("late", "2026-12-01"), task("later", "2026-12-15"), task("now", today)],
    ...[task("soon", "2026-12-17"), task("far", "2027-02-01"), task("some")],
    ...Array.from({ length: more }, (_, at) => task(`more-${String(at).padStart(4, "0")}`)),
  ]);
  await p.records.learn("task");
  const list = p.records.list(openTasks);
  const done = p.records.list({ ...doneTasks, count_only: true });
  const rows = p.records.list(doneTasks);
  list.show();
  done.show();
  await wait();
  const parts = () => {
    const { ids, days } = list.get();
    let from = 0;
    return Object.values(days!).map((count) => ids.slice(from, (from += count)).join(" "));
  };
  const did = () => p.records.acts().at(-1)!;
  return { ...p, list, done, rows, parts, did };
}
const all = ["late later", "now", "soon far", "some"];
const of = (id: string) => ({ kind: "task", id });

test("tasks stand in parts by their day, and two requests say all of them", async () => {
  const p = await open();
  expect(p.parts()).toEqual(all);
  expect([p.list.get().count, p.done.get().count]).toEqual([6, 0]);
  expect(p.asked).toEqual(["list", "count"]);
});

test("a finished task leaves its part at once, and Undo puts it back where it stood", async () => {
  const p = await open();
  p.hold();
  p.records.complete(of("later"), true);
  // Nobody answered yet.
  expect(p.parts()).toEqual(["late", "now", "soon far", "some"]);
  expect(p.list.get().count).toBe(5);
  expect(p.records.seen("later")).toHaveProperty("finished_at");
  p.release();
  await wait();
  expect(p.did()).toMatchObject({ does: "finish", state: "done", what: { did: "finished" } });
  expect(p.done.get().count).toBe(1);
  expect(p.records.undoLast()).toBe(true);
  await wait();
  expect(p.parts()).toEqual(all);
  expect(p.done.get().count).toBe(0);
  await wait(5000);
  expect(p.parts()).toEqual(all);
});

test("an older answer brings no finished task back", async () => {
  const p = await open();
  p.hold();
  p.list.refresh();
  await wait();
  // The list is asked for and says what was there before the finish.
  p.records.complete(of("now"), true);
  await wait();
  p.release();
  expect(p.parts()[1]).toBe("");
  await wait();
  expect(p.parts()[1]).toBe("");
  await wait(5000);
  expect([p.parts()[1], p.list.get().count]).toEqual(["", 5]);
  // A colleague opens it again, and it is there again.
  p.other("now", { finished_at: undefined, finished_by: undefined } as never);
  p.news();
  await wait(5000);
  expect(p.parts()).toEqual(all);
});

test("a task that was not accepted stands where it was, and one without an answer is asked again", async () => {
  const p = await open();
  p.refuse("missing");
  p.records.complete(of("now"), true);
  expect(p.parts()[1]).toBe("");
  await wait();
  expect(p.did()).toMatchObject({ state: "refused", problem: "missing" });
  expect(p.parts()).toEqual(all);
  expect(p.records.seen("now")).not.toHaveProperty("finished_at", expect.any(String));
  p.refuse();
  p.deaf(true);
  p.records.complete(of("now"), true);
  await wait();
  expect(p.did().state).toBe("unknown");
  expect(p.parts()[1]).toBe("");
  p.deaf(false);
  p.records.askAgain();
  await wait();
  expect(p.did().state).toBe("done");
  // The first time counted, though nobody heard of it.
  expect(p.all.get("now")!.version).toBe(2);
});

test("a task that is opened again comes into its part, also while the others hold still", async () => {
  const p = await open();
  p.rows.show();
  p.records.complete(of("soon"), true);
  await wait();
  expect(p.rows.get().ids).toEqual(["soon"]);
  const letGo = p.list.hold();
  p.other("late", { due: "2027-01-01" });
  p.records.complete(of("soon"), false);
  expect(p.rows.get().ids).toEqual([]);
  await wait();
  // What a colleague moved waits, and what they did themselves does not.
  expect(p.parts()).toEqual(all);
  letGo();
  expect(p.parts()).toEqual(["later", "now", "soon late far", "some"]);
});

test("the next step stands there at once, however short after the last one somebody typed it", async () => {
  const p = await open();
  p.records.complete(of("now"), true);
  await wait(300);
  await p.records.add("next", [{ ...of("next"), add: { title: "Next step", due: today } }]);
  await wait();
  expect(p.parts()).toEqual(["late later", "next", "soon far", "some"]);
});

test("finishing and opening again at once end as the last press said", async () => {
  const p = await open();
  p.records.complete(of("now"), true);
  p.records.complete(of("now"), false);
  await wait();
  await wait(5000);
  expect(p.parts()).toEqual(all);
  expect(p.asked.filter((one) => one === "done" || one === "open")).toEqual(["done", "open"]);
  expect(p.all.get("now")!.finished_at).toBeUndefined();
});

test("a deleted task goes at once, and comes back to its part", async () => {
  const p = await open();
  p.hold();
  p.records.delete(of("far"));
  expect(p.parts()[2]).toBe("soon");
  p.release();
  await wait();
  p.records.undoLast();
  await wait();
  expect(p.parts()).toEqual(all);
});

test("the parts of a long list are right beyond its first rows", async () => {
  const p = await open({ more: 2000 });
  expect([p.list.get().ids.length, p.list.get().days]).toEqual([
    2006,
    { before: 2, today: 1, after: 2, without: 2001 },
  ]);
  p.records.complete(of("more-1500"), true);
  await wait();
  expect(p.list.get().days!.without).toBe(2000);
  expect(p.list.get().ids).not.toContain("more-1500");
});

const several = (...ids: string[]) => ids.map(of);

test("several are finished as one change, and one Undo takes back only what that did", async () => {
  const p = await open();
  p.records.complete(of("soon"), true);
  await wait();
  p.asked.length = 0;
  const id = p.records.completeAll(several("late", "now", "soon"));
  expect(p.parts()).toEqual(["later", "", "far", "some"]);
  await wait();
  expect(p.asked.filter((one) => one === "done")).toHaveLength(1);
  // The one that was done before keeps its day and whoever finished it, and nobody counts it.
  expect(p.all.get("soon")!.version).toBe(2);
  expect(p.did()).toMatchObject({ id, state: "done", what: { ids: ["late", "now"] } });
  expect(p.done.get().count).toBe(3);
  p.records.undoLast();
  await wait();
  expect(p.parts()).toEqual(["late later", "now", "far", "some"]);
  expect(p.all.get("soon")!.finished_at).toBeDefined();
});

test("finishing what a colleague finished a moment ago changes nothing and leaves nothing to undo", async () => {
  const p = await open();
  p.other("now", { finished_at: "2026-12-16T09:00:00Z", finished_by: "felix" });
  const id = p.records.complete(of("now"), true);
  await wait();
  expect(p.did()).toMatchObject({ id, state: "done" });
  expect(p.did().change).toBeUndefined();
  expect(p.records.seen("now")).toMatchObject({ finished_by: "felix" });
  expect([p.records.undoLast(), p.all.get("now")!.version]).toEqual([false, 2]);
});

test("a finish says which open deals it leaves without a next step", async () => {
  const p = tasksOn(today, [
    { ...task("last"), about: [{ kind: "deal", id: "granite" }] },
    { ...task("one"), about: [{ kind: "deal", id: "harbour" }] },
    { ...task("other"), about: [{ kind: "deal", id: "harbour" }] },
  ]);
  await p.records.learn("task");
  p.records.complete(of("one"), true);
  await wait();
  expect(p.records.acts().at(-1)!.leaves).toEqual([]);
  p.records.complete(of("last"), true);
  await wait();
  expect(p.records.acts().at(-1)!.leaves).toEqual(["granite"]);
});

test("several that were refused all stand where they were", async () => {
  const p = await open();
  p.refuse("missing");
  p.records.completeAll(several("late", "now", "some"));
  expect(p.parts()).toEqual(["later", "", "soon far", ""]);
  await wait();
  expect(p.did()).toMatchObject({ state: "refused", problem: "missing" });
  expect(p.parts()).toEqual(all);
});

test("several finished twice, because the answer was lost, are one change", async () => {
  const p = await open();
  p.deaf(true);
  p.records.completeAll(several("late", "now"));
  await wait();
  expect(p.did()).toMatchObject({ state: "unknown", isUnsure: true });
  p.deaf(false);
  p.records.askAgain();
  await wait();
  expect(p.did().state).toBe("done");
  expect([p.all.get("late")!.version, p.all.get("now")!.version]).toEqual([2, 2]);
  expect([p.records.undoLast(), p.records.undoLast()]).toEqual([true, false]);
});
