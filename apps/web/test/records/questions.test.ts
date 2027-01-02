import { expect, test } from "vitest";

import { createQuestions } from "../../src/features/native-blocks/crm/tasks/questions";
import type { Act } from "../../src/sync/records/act";
import { tasksOn, type Task } from "./tasks";

const today = "2026-12-16";
const about = (...ids: string[]) => ({ about: ids.map((id) => ({ kind: "deal", id })) });
const step = (id: string, more: Partial<Task>) => ({ id, title: `Task ${id}`, ...more });
const of = (id: string) => ({ kind: "task", id });
const settled = () => new Promise((go) => setTimeout(go));

async function open(...tasks: Task[]) {
  const p = tasksOn(today, tasks);
  await p.records.learn("task");
  const questions = createQuestions(p.records);
  questions.follow();
  const asked = () => ["pilot", "renewal"].filter((deal) => questions.of(deal));
  async function finish(id: string, isDone = true) {
    const act = p.records.complete(of(id), isDone);
    await settled();
    return act;
  }
  return { ...p, questions, asked, finish };
}

test("the server says for which deals it is asked, one after another or for several", async () => {
  const p = await open(
    step("first", about("pilot")),
    step("last", about("pilot", "renewal")),
    step("alone", {}),
  );
  await p.finish("alone");
  await p.finish("first");
  expect(p.asked()).toEqual([]);
  p.hold();
  p.records.completeAll([of("last")]);
  await settled();
  expect(p.asked()).toEqual([]);
  p.release();
  await settled();
  expect(p.asked()).toEqual(["pilot", "renewal"]);
  // Each of them is answered for itself, and nobody asks again.
  p.questions.answered("pilot");
  expect(p.asked()).toEqual(["renewal"]);
  await p.finish("alone", false);
  expect(p.asked()).toEqual(["renewal"]);
});

test("it goes at once with the finish that is taken back, and comes back with it", async () => {
  const p = await open(step("last", about("pilot")));
  await p.finish("last");
  expect(p.asked()).toEqual(["pilot"]);
  p.hold();
  p.records.undoLast();
  expect(p.asked()).toEqual([]);
  p.release();
  await settled();
  expect(p.asked()).toEqual([]);
  const undo = p.records.acts().at(-1)!;
  p.records.undo(undo.change!, undo.what);
  expect(p.asked()).toEqual([]);
  await settled();
  expect(p.asked()).toEqual(["pilot"]);
  // An answer holds, whatever happens to the finish after that.
  p.questions.answered("pilot");
  const redo = p.records.acts().at(-1)!;
  p.records.undo(redo.change!, redo.what);
  await settled();
  expect(p.asked()).toEqual([]);
});

test("a finish that is taken back or opened again before its answer asks nothing", async () => {
  const p = await open(step("last", about("pilot")), step("other", about("renewal")));
  const seen: string[][] = [];
  p.questions.watch(() => seen.push(p.asked()));
  p.hold();
  p.records.complete(of("last"), true);
  p.records.undoLast();
  p.records.complete(of("other"), true);
  p.records.complete(of("other"), false);
  p.release();
  await settled();
  await settled();
  expect(seen).toEqual([]);
});

test("opening the task again answers it, and another finish asks again", async () => {
  const p = await open(step("last", about("pilot")), step("other", about("renewal")));
  await p.finish("last");
  await p.finish("other");
  await p.finish("last", false);
  expect(p.asked()).toEqual(["renewal"]);
  const act = await p.finish("last");
  p.questions.finishedOn("pilot", act);
  expect(p.asked()).toEqual(["pilot", "renewal"]);
  const [pilot, renewal] = ["pilot", "renewal"].map((deal) => p.questions.of(deal)!);
  expect([pilot!, renewal!].map(p.questions.isFromPage)).toEqual([true, false]);
});

test("a database that went back to a copy has nothing to ask", () => {
  let acts = [
    {
      ...{ id: "one", does: "finish", state: "done", change: "at 2", leaves: ["pilot"] },
      what: { did: "finished", ...of("last") },
    } as Act,
  ];
  let changed = () => {};
  const watchActs = (next: () => void) => ((changed = next), () => {});
  const questions = createQuestions({ acts: () => acts, watchActs });
  questions.follow();
  expect(questions.of("pilot")?.tasks).toEqual(["last"]);
  acts = [];
  changed();
  expect(questions.of("pilot")).toBeUndefined();
});
