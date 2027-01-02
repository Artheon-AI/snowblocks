import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { kinds } from "../src/features/native-blocks/crm/kinds";
import { createRecords } from "../src/sync/records/records";
import { forgetUndos, undosOf } from "../src/sync/records/undos";
import type { Field, News, Problem, RecordData, Requests } from "../src/sync/records/types";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
afterEach(() => void vi.useRealTimers());
const settled = () => vi.advanceTimersByTimeAsync(0);

type Contact = {
  kind: string;
  id: string;
  version: number;
  name: string;
  location?: string | undefined;
  trashed_at?: string | undefined;
};
const place = {
  ...{ field: "location", name: "Location", needed: false, made: false, operators: [] },
  ...{ type: "text", longest: 200, lines: false },
} as Field;
const [ada, run] = [{ kind: "contact", id: "ada" }, "the-run"];
const at = { ...ada, column: "location" };
const aRun = { did: "run", changes: 1200 } as const;

/**
 * A page with one contact, and a server that keeps what each operation did, as the real one does.
 * A run has 1,200 changes, and one request takes back 500 of them.
 */
async function page(undos = new Map<string, string>(), changes = 1200) {
  let revision = 1;
  let record: Contact = { ...ada, version: 1, name: "Ada" };
  const nobody = { linked: [], people: [] };
  /** How to take back a change, by its ID. */
  const back = new Map<string, () => void>();
  /** What does not count, by the undo of it. */
  const undone = new Map<string, string>();
  const answers = new Map<string, unknown>();
  /** Every request, as its name and operation. */
  const asked: [string, string][] = [];
  const point = () => ({ revision, mark: `mark-${String(revision)}` });
  let refuses: Problem | undefined;
  /** Requests are answered, or done without an answer. */
  let isDeaf = false;
  let held: (() => void)[] | undefined;
  /** Do something once for each operation, and say the same again. */
  async function once<T extends object>(name: string, operation: string, act: () => T) {
    asked.push([name, operation]);
    const isLost = isDeaf;
    if (held) await new Promise<void>((go) => held!.push(go));
    if (refuses) return { problem: refuses };
    if (!answers.has(operation)) answers.set(operation, act());
    return isLost ? undefined : (answers.get(operation) as T);
  }
  /** Change the record, so that it can be taken back. */
  function change(next: Partial<Contact>) {
    const { location, trashed_at } = record;
    revision++;
    record = { ...record, ...next, version: record.version + 1 };
    back.set(point().mark, () => change({ location, trashed_at }));
    return { ...point(), version: record.version };
  }
  let left = changes;
  const nothing = () => Promise.resolve(undefined);
  const requests: Requests = {
    ...{
      list: nothing,
      ids: nothing,
      hits: nothing,
      board: nothing,
      column: nothing,
      history: nothing,
      similar: nothing,
      add: nothing,
      change: nothing,
      run: nothing,
      keepRun: nothing,
      large: nothing,
      job: nothing,
      stopJob: nothing,
      trashedFields: nothing,
      countedFields: nothing,
      field: nothing,
      mentions: nothing,
      stays: nothing,
      subjects: nothing,
      put: nothing,
    },
    fields: () => Promise.resolve([place]),
    read: () => Promise.resolve({ ...point(), records: [record as RecordData], ...nobody }),
    save: (operation, _, __, [edit]) =>
      once("save", operation, () => change({ location: (edit!.want as string) ?? undefined })),
    move: (operation, _, to) =>
      once("move", operation, () => ({
        ...change({ trashed_at: to === "trash" ? "2026-12-28T10:00:00Z" : undefined }),
        taken: [],
      })),
    erase: (operation) => once("erase", operation, () => change({})),
    option: (operation) => once("option", operation, () => ({ records: 0, ...change({}) })),
    async undo(operation, id) {
      const said = (count: number, left: number) => ({
        ...{ undo: operation, changes: count, records: count, left },
        ...{ stayed: [], stayed_count: 0, ...nobody, ...point() },
      });
      if (id === run) {
        asked.push(["undo", operation]);
        left = Math.max(0, left - 500);
        revision++;
        return said(changes - left, left);
      }
      return once("undo", operation, () => {
        const isNew = ![...undone.values()].includes(id);
        // An undo that is undone takes nothing back any more.
        undone.delete(id);
        undone.set(operation, id);
        if (isNew) back.get(id)!();
        back.set(operation, back.get(point().mark)!);
        return said(isNew ? 1 : 0, 0);
      });
    },
  };
  const heard = { unsaved: 0 };
  const records = createRecords(kinds, requests, {
    restored: () => {},
    unsaved: (count) => (heard.unsaved = count),
    undos,
  });
  await records.learn("contact");
  records.show(["ada"]);
  await settled();
  return {
    ...{ asked, heard, records },
    now: () => record,
    deaf: (is: boolean) => void (isDeaf = is),
    refuse: (problem?: Problem) => void (refuses = problem),
    hold: () => void (held = []),
    async release() {
      const all = held!;
      held = undefined;
      all.forEach((go) => go());
      await settled();
    },
    /** The server says anything at all. */
    async news(more: Partial<News> = {}) {
      const news = { ...point(), known: true, changed: [ada], many: [], ...more };
      records.hear(records.point(), news);
      await settled();
    },
    async edit(text: string) {
      records.set(at, text);
      await settled();
    },
    /** The last message, as what it is about and how it went. */
    says: () => {
      const { does, state, isAgain } = records.acts().at(-1)!;
      return [does, state, ...(isAgain ? ["again"] : [])];
    },
  };
}

test("the last changes go back in turn, and one that counts again is the last one", async () => {
  const p = await page();
  await p.edit("Oslo");
  p.records.delete(ada);
  await settled();
  expect([p.says(), !!p.now().trashed_at]).toEqual([["delete", "done"], true]);
  expect(p.records.undoLast()).toBe(true);
  await settled();
  expect([p.says(), p.now().trashed_at]).toEqual([["undo", "done"], undefined]);
  p.records.undoLast();
  await settled();
  expect(p.now().location).toBeUndefined();
  // "Undo" in its message brings the location back, and ⌘Z then takes it away once more.
  p.records.undo(p.records.acts().at(-1)!.id, aRun);
  await settled();
  expect([p.says(), p.now().location]).toEqual([["undo", "done", "again"], "Oslo"]);
  p.records.undoLast();
  await settled();
  expect(p.now().location).toBeUndefined();
  expect(p.records.undoLast()).toBe(false);
});

test("a lost answer is asked for again with the same operation, and nothing happens twice", async () => {
  const p = await page();
  p.deaf(true);
  p.records.delete(ada);
  await settled();
  expect([p.says(), p.heard.unsaved]).toEqual([["delete", "unknown"], 1]);
  p.deaf(false);
  await p.news();
  expect([p.says(), p.heard.unsaved]).toEqual([["delete", "done"], 0]);
  p.deaf(true);
  p.records.undoLast();
  await settled();
  p.deaf(false);
  await p.news();
  expect(p.says()).toEqual(["undo", "done"]);
  for (const name of ["move", "undo"]) {
    const all = p.asked.filter(([is]) => is === name).map(([, operation]) => operation);
    expect([all.length, new Set(all).size]).toEqual([2, 1]);
  }
  expect(p.now().version).toBe(3);
});

test("an answer is lost while the server says something, which can be the last for long", async () => {
  const p = await page();
  p.deaf(true);
  p.hold();
  p.records.delete(ada);
  await settled();
  p.deaf(false);
  await p.news();
  await p.release();
  expect([p.says(), p.heard.unsaved]).toEqual([["delete", "done"], 0]);
});

test("what is still being saved goes back once it is, and only then", async () => {
  const p = await page();
  p.hold();
  await p.edit("Oslo");
  p.records.undoLast();
  await settled();
  expect([p.says(), p.asked.map(([name]) => name)]).toEqual([["undo", "waiting"], ["save"]]);
  await p.release();
  expect([p.says(), p.now().location]).toEqual([["undo", "done"], undefined]);
  expect(p.asked.map(([name]) => name)).toEqual(["save", "undo"]);
});

test("⌘Z right after a deletion waits for it, and leaves what was before it", async () => {
  const p = await page();
  await p.edit("Oslo");
  p.hold();
  p.records.delete(ada);
  await settled();
  p.records.undoLast();
  await settled();
  expect([p.says(), p.now().trashed_at]).toEqual([["undo", "waiting"], undefined]);
  await p.release();
  expect([p.says(), p.now().trashed_at, p.now().location]).toEqual([
    ["undo", "done"],
    undefined,
    "Oslo",
  ]);
  expect(p.asked.map(([name]) => name)).toEqual(["save", "move", "undo"]);
  // One that was refused is nothing to take back.
  p.refuse("trashed");
  p.records.delete(ada);
  await settled();
  p.refuse();
  p.records.undoLast();
  await settled();
  expect(p.now().location).toBeUndefined();
});

test("what was refused is not taken back, and neither is the one before it", async () => {
  const p = await page();
  await p.edit("Oslo");
  p.refuse("invalid");
  await p.edit("Porto");
  p.records.undoLast();
  expect(p.records.acts().at(-1)).toMatchObject({ state: "refused", unsaved: at });
  expect(p.asked.map(([name]) => name)).toEqual(["save", "save"]);
  p.records.useSaved(at);
  p.refuse();
  p.records.undoLast();
  await settled();
  expect(p.now().location).toBeUndefined();
});

test("a record goes to the trash with what was typed there", async () => {
  const p = await page();
  p.records.type(at, "Oslo");
  p.hold();
  p.records.delete(ada);
  await settled();
  expect(p.asked.map(([name]) => name)).toEqual(["save"]);
  await p.release();
  expect(p.now()).toMatchObject({ location: "Oslo", trashed_at: expect.any(String) as string });
});

test("a run stops between two requests and goes on as the same undo", async () => {
  const p = await page();
  const id = p.records.undo(run, aRun);
  p.records.stop(id);
  await settled();
  const act = () => p.records.acts().at(-1)!;
  expect([act().state, act().undone!.changes, act().undone!.left]).toEqual(["stopped", 500, 700]);
  expect(p.heard.unsaved).toBe(0);
  p.records.goOn(id);
  await settled();
  expect([act().state, act().undone!.changes]).toEqual(["done", 1200]);
  expect(new Set(p.asked.map(([, operation]) => operation))).toEqual(new Set([id]));
});

test("whoever may not take it back hears so, and it is no step", async () => {
  const p = await page();
  p.refuse("forbidden");
  p.records.undo("somebody", { did: "changed", ...ada });
  await settled();
  expect(p.records.acts().at(-1)).toMatchObject({ state: "refused", problem: "forbidden" });
  expect(p.records.undoLast()).toBe(false);
});

const renamed = { list: "stage", id: "new", edit: { name: "Call" }, saw: { name: "New" } };
test("a change of an option is asked for until it is answered, and goes back like any other", async () => {
  const p = await page();
  p.deaf(true);
  const change = p.records.changeOption(renamed, {
    name: "Call",
    what: "edited",
    refused: () => false,
  });
  await settled();
  expect(p.says()).toEqual(["edit", "unknown"]);
  p.deaf(false);
  p.records.askAgain();
  await change.done;
  expect(p.says()).toEqual(["edit", "done"]);
  expect(new Set(p.asked.map(([, operation]) => operation)).size).toBe(1);
  p.records.undoLast();
  await settled();
  expect([p.says(), p.asked.at(-1)![0]]).toEqual([["undo", "done"], "undo"]);
});

test("a refused option is no step, and is said once, at its line or in a message", async () => {
  const p = await page();
  p.refuse("option_name_taken");
  const change = async (isSaid: boolean) => {
    const act = { name: "Call", what: "edited" as const, refused: () => isSaid };
    await p.records.changeOption(renamed, act).done;
    return p.records.acts().map(({ state }) => state);
  };
  expect(await change(true)).toEqual([]);
  expect(await change(false)).toEqual(["refused"]);
  expect(p.records.undoLast()).toBe(false);
});

test("a setting that no history has goes back in turn, until there is an answer", async () => {
  const p = await page();
  await p.edit("Oslo");
  const answers = [undefined, {}];
  let times = 0;
  p.records.changedSetting("the currency", () => {
    times++;
    return Promise.resolve(answers.shift());
  });
  p.records.undoLast();
  await settled();
  expect([p.says(), p.now().location]).toEqual([["undo", "unknown"], "Oslo"]);
  p.records.askAgain();
  await settled();
  expect([p.says(), times]).toEqual([["undo", "done"], 2]);
  p.records.undoLast();
  await settled();
  expect(p.now().location).toBeUndefined();
});

test("nothing is left to take back in a restored database", async () => {
  const p = await page();
  await p.edit("Oslo");
  p.deaf(true);
  p.records.delete(ada);
  await settled();
  await p.news({ known: false, changed: [] });
  expect([p.records.acts(), p.records.undoLast(), p.heard.unsaved]).toEqual([[], false, 0]);
});

test("a run that was stopped goes on as the same undo after a reload", async () => {
  const undos = new Map<string, string>();
  const p = await page(undos);
  const id = p.records.undo(run, aRun);
  p.records.stop(id);
  await settled();
  expect([...undos]).toEqual([[run, id]]);
  const again = await page(undos, 700);
  expect(again.records.undoing(run)).toBe(id);
  expect(again.records.undo(run, aRun)).toBe(id);
  await settled();
  expect(again.records.acts().at(-1)).toMatchObject({ id, state: "done" });
  // It is over, and the next one is another undo.
  expect([...undos]).toEqual([]);
  expect(again.records.undo(run, aRun)).not.toBe(id);
});

test("a restored database has no undo to go on with", async () => {
  const undos = new Map([[run, "earlier"]]);
  const p = await page(undos);
  await p.news({ known: false, changed: [] });
  expect([...undos]).toEqual([]);
});

test("the undos on this machine go with the session or the membership", () => {
  const actor = { instance_id: "north", account_id: "nora" };
  const [one, other] = ["one", "other"].map((workspace_id) =>
    undosOf({ actor, workspace_id, membership_id: `in-${workspace_id}` }),
  );
  one!.set(run, "a");
  one!.set("another", "b");
  other!.set(run, "c");
  one!.delete("another");
  expect([one!.get(run), one!.get("another"), other!.get(run)]).toEqual(["a", undefined, "c"]);
  forgetUndos((_, membership) => membership === "in-one");
  expect([one!.get(run), other!.get(run)]).toEqual([undefined, "c"]);
  forgetUndos((at) => at.account_id === "nora");
  expect(other!.get(run)).toBeUndefined();
});

test("an erase that was refused leaves the last step where it was", async () => {
  const { records, refuse, asked } = await page();
  const one = { kind: "contact", id: "ada" };
  records.delete(one);
  await settled();
  const step = records.lastStep();
  refuse("changed");
  const heard: string[] = [];
  records.erase(one, { refused: (why) => !!heard.push(why) });
  await settled();
  // Somebody read it in the window, so no message says it again.
  expect([heard, records.acts().map(({ does }) => does)]).toEqual([["changed"], ["delete"]]);
  expect(records.lastStep()).toBe(step);
  expect(asked.map(([name]) => name)).toEqual(["move", "erase"]);
});
