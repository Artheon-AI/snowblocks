import { expect, test } from "vitest";

import * as steps from "../src/sync/records/steps";
import type { Step, Steps } from "../src/sync/records/steps";

const ada = { did: "edited", at: { kind: "contact", id: "ada", column: "location" } } as const;
const bea = { did: "added", kind: "contact", id: "bea" } as const;
const run = { did: "run", changes: 340 } as const;
const names = ({ all }: Steps) => all.map(({ id }) => id);

/** Two steps of this page, both saved: an edit and then somebody new. */
function two() {
  const edited = steps.saved(steps.add(steps.none, { id: "one", what: ada }), "one", "change-1");
  return steps.add(edited, { id: "two", change: "change-2", what: bea });
}

test("they are taken back in turn, the last one first", () => {
  let now = two();
  expect(steps.last(now)).toMatchObject({ change: "change-2" });
  now = steps.undone(now, { change: "change-2", what: bea }, "undo-1").steps;
  expect(steps.last(now)).toMatchObject({ change: "change-1" });
  now = steps.undone(now, { change: "change-1", what: ada }, "undo-2").steps;
  expect(steps.last(now)).toBeUndefined();
});

test("one that counts again after the undo of its undo is a step again", () => {
  const first = steps.undone(two(), { change: "change-1", what: ada }, "undo-1");
  expect([names(first.steps), first.isAgain]).toEqual([["two"], false]);
  // Whatever the message calls it, it is about the location of Ada.
  const second = steps.undone(first.steps, { change: "undo-1", what: run }, "undo-2");
  expect([names(second.steps), second.isAgain, second.what]).toEqual([["two", "one"], true, ada]);
  expect(steps.last(second.steps)).toMatchObject({ change: "change-1" });
  const third = steps.undone(second.steps, { change: "undo-2", what: run }, "undo-3");
  expect([names(third.steps), third.isAgain]).toEqual([["two"], false]);
});

test("taking back what is no step is a step itself", () => {
  const first = steps.undone(two(), { change: "somebody", what: run }, "undo-1");
  expect([steps.last(first.steps)?.change, first.isAgain]).toEqual(["undo-1", false]);
  const second = steps.undone(first.steps, steps.last(first.steps) as Required<Step>, "undo-2");
  expect([names(second.steps), second.isAgain, second.what]).toEqual([["one", "two"], true, run]);
});

test("an edit that is not saved yet has its place, and goes when nothing was saved", () => {
  let now = steps.add(steps.none, { id: "slow", what: ada });
  now = steps.add(now, { id: "quick", what: ada });
  now = steps.saved(now, "quick", "change-9");
  now = steps.saved(now, "slow", "change-8");
  expect(now.all.map(({ change }) => change)).toEqual(["change-8", "change-9"]);
  expect(names(steps.dropped(now, "slow"))).toEqual(["quick"]);
});

test("only the last 50 are kept", () => {
  let now = steps.none;
  for (let i = 0; i < 60; i++) now = steps.add(now, { id: String(i), what: ada });
  expect([now.all.length, now.all[0]!.id]).toEqual([50, "10"]);
});

test("one undo takes the writing back even across other steps and another window", () => {
  let now = steps.wrote(steps.none, { id: "first", what: bea });
  now = steps.saved(now, "first", "start");
  now = steps.add(now, { id: "other", change: "separate", what: ada });
  const what = { ...bea, did: "changed" } as const;
  now = steps.wrote(now, { id: "last", what });
  now = steps.saved(now, "last", "end", "start");
  expect(names(now)).toEqual(["other", "last"]);
  expect(steps.last(now)?.what).toEqual(bea);
  const back = steps.undone(now, { change: "end", what }, "undo");
  expect(names(back.steps)).toEqual(["other"]);
  const again = steps.undone(back.steps, { change: "undo", what }, "redo");
  expect(names(again.steps)).toEqual(["other", "last"]);
  now = steps.wrote(again.steps, { id: "more", what });
  now = steps.saved(now, "more", "new", "another-window");
  expect(names(now)).toEqual(["other", "last", "more"]);
});
