import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createRuns } from "../../src/sync/records/runs";
import type { RunNews, RunOnRecord } from "../../src/sync/records/types";

const LATER = 60_000;
const nora = { name: "Nora Berg", username: "nora" };
const felix = { name: "Félix Moreau", username: "felix" };
const value = (field: string, stands = true) => ({
  ...{ field, stands, at: "2026-01-06T10:00:00Z" },
  parts: [{ field, before: "a", after: "b" }],
});
const run = (id: string, began: number, more: Partial<RunOnRecord> = {}): RunOnRecord => ({
  ...{ run: id, began, recent: true, quiet: LATER, person: nora, agent: "Claude Code" },
  values: [value("status")],
  ...more,
});
const news = (live: [string, number][], own?: string): RunNews => ({
  mark: JSON.stringify([live.map(([id]) => id), own]),
  live: live.map(([run, quiet]) => ({ run, quiet })),
  own: own
    ? {
        ...{ run: own, agent: "Claude Code", at: "2026-01-06T10:00:00Z" },
        quiet: live.find(([id]) => id === own)?.[1] ?? 0,
        did: [{ kind: "deal", values: 1, records: 1, added: 0, deleted: 0, restored: 0 }],
      }
    : null,
});

let told: string[];
let runs: ReturnType<typeof createRuns>;
beforeEach(() => {
  vi.useFakeTimers();
  told = [];
  runs = createRuns(
    (id) => told.push(id),
    () => told.push("own"),
  );
});
afterEach(() => vi.useRealTimers());

it("shows the newest of two runs on a record, and marks the values of both", () => {
  const older = run("felix's", 3, { person: felix, values: [value("status"), value("owner")] });
  runs.take("one", [run("nora's", 5), older]);
  expect(runs.line("one")?.run).toBe("nora's");
  expect(runs.marked("one", ["status"])?.person).toEqual(nora);
  expect(runs.marked("one", ["owner"])?.person).toEqual(felix);
});

it("marks only what still says what the agent made of it", () => {
  runs.take("one", [run("a", 5, { values: [value("status", false), value("owner")] })]);
  expect(runs.line("one")?.values).toHaveLength(2);
  expect([...runs.marks("one").keys()]).toEqual(["owner"]);
});

it("drops a line that is over for everybody, also where an older answer still has it", () => {
  runs.take("one", [run("a", 5)]);
  runs.hear(news([]), 7);
  expect(runs.line("one")).toBeUndefined();
  expect(told).toContain("one");
  // It is only as new as an answer from before the news.
  runs.take("two", [run("a", 5)]);
  expect(runs.line("two")).toBeUndefined();
});

it("shows a run that began after the last news", () => {
  runs.hear(news([]), 7);
  runs.take("one", [run("a", 8)]);
  expect(runs.line("one")?.run).toBe("a");
});

it("says that an agent is at work before there are news about its run", () => {
  runs.take("one", [run("a", 5, { quiet: 20_000 })]);
  expect(runs.line("one")?.isWorking).toBe(true);
  told = [];
  vi.advanceTimersByTime(10_002);
  expect(told).toContain("one");
  expect(runs.line("one")?.isWorking).toBe(false);
});

it("says that an agent is at work until it was quiet for a while", () => {
  runs.take("one", [run("a", 5)]);
  runs.hear(news([["a", 20_000]], "a"), 5);
  expect([runs.line("one")?.isWorking, runs.own()?.isWorking]).toEqual([true, true]);
  told = [];
  vi.advanceTimersByTime(10_001);
  expect([runs.line("one")?.isWorking, runs.own()?.isWorking]).toEqual([false, false]);
  expect(told).toEqual(expect.arrayContaining(["one", "own"]));
});

it("has no line any more at once for whoever keeps the changes, until the server refuses that", () => {
  runs.take("one", [run("a", 5)]);
  runs.hear(news([["a", LATER]], "a"), 5);
  runs.keep("a");
  expect([runs.line("one"), runs.own(), runs.marks("one").size]).toEqual([undefined, undefined, 0]);
  // News that were on their way do not bring it back.
  runs.hear(news([["a", LATER]], "a"), 5);
  expect(runs.own()).toBeUndefined();
  runs.keep("a", false);
  expect(runs.own()?.run).toBe("a");
});

it("keeps the marks for its person after the line on the record went", () => {
  runs.take("one", [run("a", 5, { recent: false })]);
  runs.hear(news([], "a"), 9);
  expect(runs.line("one")).toBeUndefined();
  expect(runs.marks("one").size).toBe(1);
});

it("keeps the count of a run that nothing was about since", () => {
  runs.hear(news([["a", LATER]], "a"), 5);
  const next = news([["a", 0]], "a");
  runs.hear({ ...next, own: { ...next.own!, did: null } }, 6);
  expect(runs.own()).toMatchObject({ isWorking: true, did: [{ kind: "deal", values: 1 }] });
});

it("knows of nothing once the database went back to a copy", () => {
  runs.take("one", [run("a", 5)]);
  runs.hear(news([["a", 0]], "a"), 5);
  runs.restored();
  expect([runs.line("one"), runs.own(), runs.mark()]).toEqual([undefined, undefined, ""]);
});
