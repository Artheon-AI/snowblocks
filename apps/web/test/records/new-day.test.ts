import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { doneTasks, openTasks, tasksOn, type Task } from "./tasks";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const wait = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const second = 1000;
const hour = 3600 * second;

const [before, today, next] = ["2026-12-15", "2026-12-16", "2026-12-17"];
const task = (id: string, due?: string): Task => ({ id, title: `Task ${id}`, ...(due && { due }) });
const some = [
  ...[task("late", "2026-12-01"), task("later", before), task("now", today)],
  ...[task("soon", next), task("far", "2027-02-01"), task("some")],
];

/** The page with all tasks at the end of a day, with the hands of a person and a connection. */
async function open(tasks = some) {
  const does = { points: false, works: false, isAway: false };
  const p = tasksOn(today, tasks, {
    hands: {
      rest: () => !does.points,
      areOff: () => !does.points && !does.works,
      isAway: () => does.isAway,
    },
  });
  await p.records.learn("task");
  p.records.days.begin(today, 0);
  const list = p.records.list(openTasks);
  list.show();
  p.records.list({ ...doneTasks, count_only: true }).show();
  await wait(5 * second);
  p.asked.length = 0;
  const parts = () => {
    const { ids, days } = list.get();
    let from = 0;
    return Object.values(days!).map((count) => ids.slice(from, (from += count)).join(" "));
  };
  return { ...p, does, list, parts };
}
const old = ["late later", "now", "soon far", "some"];
const fresh = ["late later now", "soon", "far", "some"];
const of = (id: string) => ({ kind: "task", id });

test("at midnight the tasks change their part at once, and the server is asked once after the pause", async () => {
  const p = await open();
  expect(p.parts()).toEqual(old);
  p.dayIs(next);
  p.records.days.begin(next, 30 * second);
  expect(p.parts()).toEqual(fresh);
  await wait(29 * second);
  expect(p.asked).toEqual([]);
  await wait(2 * second);
  // How many are done is the same on every day, so only the list by day is asked for.
  expect(p.asked).toEqual(["list"]);
  p.records.days.begin(next, 0);
  await wait(10 * hour);
  expect(p.asked).toEqual(["list"]);
  expect(p.parts()).toEqual(fresh);
});

test("a server that is still in the day before is asked again with longer pauses, and not for ever", async () => {
  const p = await open();
  p.records.days.begin(next, 0);
  await wait(20 * second);
  expect(p.asked.length).toBe(1);
  // Its answer is for yesterday, and the page knows better.
  expect(p.parts()).toEqual(fresh);
  await wait(15 * 60 * second);
  expect(p.asked.length).toBe(6);
  await wait(10 * hour);
  expect(p.asked.length).toBe(10);
  // Then it goes on with whatever changes, and still knows the day.
  p.other("far", { due: next });
  p.news();
  await wait(5 * second);
  expect(p.parts()).toEqual(["late later now", "soon far", "", "some"]);
  expect(p.asked.filter((one) => one === "list").length).toBe(11);
});

test("a server that is a little behind is asked until it is there", async () => {
  const p = await open();
  p.records.days.begin(next, 0);
  await wait(20 * second);
  p.dayIs(next);
  await wait(10 * hour);
  expect(p.asked.length).toBe(2);
});

test("without a connection the parts are right, and the server is asked once it is back", async () => {
  const p = await open();
  p.does.isAway = true;
  p.records.days.begin(next, 0);
  p.dayIs(next);
  await wait(8 * hour);
  expect([p.parts(), p.asked]).toEqual([fresh, []]);
  p.does.isAway = false;
  p.records.hear(p.records.point(), {
    ...{ ...p.records.point()!, known: true, changed: [], many: [] },
  } as never);
  await wait(5 * second);
  expect(p.asked).toEqual(["list"]);
});

test("the rows wait for a pointer that is about to press, and then come by themselves", async () => {
  const p = await open();
  p.does.points = true;
  p.records.days.begin(next, 0);
  p.dayIs(next);
  await wait(60 * second);
  expect(p.parts()).toEqual(old);
  p.does.points = false;
  await wait(2 * second);
  expect(p.parts()).toEqual(fresh);
  expect(p.asked).toEqual(["list"]);
});

test("whoever works in a list keeps its rows, and finds the new day once their hands are off", async () => {
  const p = await open();
  const letGo = p.list.hold({ id: "now" });
  p.does.works = true;
  p.dayIs(next);
  p.records.days.begin(next, 0);
  await wait(hour);
  expect([p.parts(), p.list.get().isWaiting]).toEqual([old, true]);
  p.does.works = false;
  await wait(2 * second);
  expect([p.parts(), p.list.get().isWaiting]).toEqual([fresh, false]);
  letGo();
  expect(p.parts()).toEqual(fresh);
});

test("rows with something open in them wait for whoever opened it, also over a night", async () => {
  const p = await open();
  const letGo = p.list.hold({ isFirm: true });
  p.dayIs(next);
  p.records.days.begin(next, 0);
  await wait(8 * hour);
  expect([p.parts(), p.list.get().isWaiting]).toEqual([old, true]);
  letGo();
  expect(p.parts()).toEqual(fresh);
  // The row in which somebody stands is not taken from under the keys either.
  const leave = p.list.hold({ id: "now" });
  p.other("now", { finished_at: "2026-12-17T08:00:00Z" });
  p.dayIs("2026-12-18");
  p.records.days.begin("2026-12-18", 0);
  p.news();
  await wait(hour);
  expect(p.parts()[0]).toBe("late later now");
  leave();
  expect(p.parts()).toEqual(["late later soon", "", "far", "some"]);
});

test("what somebody finished before midnight comes back to the part in which it is now", async () => {
  const p = await open();
  p.records.complete(of("now"), true);
  await wait();
  p.dayIs(next);
  p.records.days.begin(next, 0);
  expect(p.records.undoLast()).toBe(true);
  await wait();
  expect(p.parts()).toEqual(fresh);
});

test("rows that were not read yet stay among the later ones until the server says it", async () => {
  const many = Array.from({ length: 80 }, (_, at) => task(`n${String(at).padStart(2, "0")}`, next));
  const p = await open([...many, task("far", "2027-02-01")]);
  const count = () => Object.values(p.list.get().days!);
  expect(count()).toEqual([0, 0, 81, 0]);
  p.records.days.begin(next, 10 * second);
  p.dayIs(next);
  expect(count()).toEqual([0, 50, 31, 0]);
  await wait(15 * second);
  expect(count()).toEqual([0, 80, 1, 0]);
});
