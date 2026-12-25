import { expect, test } from "vitest";

import type { Arranging } from "../src/sync/layout";
import type { Point, Snapshot } from "../src/sync/live";
import { workQueue } from "../src/sync/work-queue";
import type { Block, Change, Problem } from "../src/sync/types";
import { noWork, type Edit } from "../src/sync/work";

type Outcome = Change | Problem;
type State = { blocks: Block[]; layout: Snapshot["layout"] };

const block = (block_id: string, name = "One"): Block => ({
  ...{ block_id, name, version: 0 },
  ...{ destination: "https://one.example/", glyph: null, personal: false, paint: "blue" },
});

/**
 * One page with the product's own queues, and an instance that can go back to a copy. The
 * instance decides as `turn.rs` does on the server. Answers arrive when a test lets them.
 */
function page() {
  let drawn = 0;
  const start: State = {
    blocks: [block("a"), block("b")],
    layout: { version: 0, entries: [], off: [], changed: {} },
  };
  let states = [start];
  let marks = ["start"];
  let done = new Map<string, Change>();
  const now = () => states.at(-1)!;
  const holds = (seen: Point[], version = 0) =>
    seen.every((p) => marks[p.position] === p.mark) &&
    Math.max(0, ...seen.map((p) => p.position)) >= version;
  function record(state: Partial<State>, operation_id: string, effect: object) {
    const mark = `mark ${String(drawn++)}`;
    states = [...states, { ...now(), ...state }];
    marks = [...marks, mark];
    const change = { position: states.length - 1, mark, operation_id, ...effect } as Change;
    done.set(operation_id, change);
    return change;
  }
  function save(edit: Pick<Edit, "id" | "block_id" | "set">) {
    const saved = {
      ...now().blocks.find((b) => b.block_id === edit.block_id)!,
      ...edit.set,
      version: states.length,
    };
    const blocks = now().blocks.map((b) => (b.block_id === edit.block_id ? saved : b));
    return record({ blocks }, edit.id, { block: saved });
  }
  const begin = (id: string, seen: Point[], version: number): Outcome | undefined =>
    done.get(id) ?? (holds(seen, version) ? undefined : "restored");
  function change(edit: Edit): Outcome {
    const { id, block_id, seen, version, set } = edit;
    const before = begin(id, seen, version);
    if (before) return before;
    const [is, was] = [now(), states[version]!].map((s) =>
      s.blocks.find((b) => b.block_id === block_id),
    );
    if (!is) return "block_unavailable";
    return (Object.keys(set) as (keyof typeof set)[]).some((f) => is[f] !== was?.[f])
      ? "block_changed"
      : save(edit);
  }
  function arrange({ id, seen, version, layout }: Arranging): Outcome {
    const before = begin(id, seen, version);
    if (before) return before;
    if (now().layout.version !== version) return "layout_changed";
    const next = { ...layout!, version: states.length };
    return record({ layout: next }, id, { layout: next });
  }

  let work = noWork;
  const list = (seen: Point[]): Snapshot => ({
    ...{ position: states.length - 1, mark: marks.at(-1)!, restored: !holds(seen), ...now() },
    workspace: { name: "North", version: 0 },
  });
  let snapshot = list([]);
  /** Nobody answers a list while this is set. */
  let unreachable = false;
  type Request = { id: string; block: string; go: (answer?: Outcome) => void };
  let requests: Request[] = [];
  const request = (id: string, of: string, act: () => Outcome) =>
    new Promise<Outcome>((resolve) => {
      const one: Request = {
        ...{ id, block: of },
        go(answer = act()) {
          requests = requests.filter((r) => r !== one);
          resolve(answer);
        },
      };
      requests.push(one);
    });
  function read() {
    const { seen, answered } = queue.asking();
    if (unreachable) return false;
    const answer = list(seen);
    snapshot = answer;
    answered(answer);
    queue.look();
    return true;
  }
  const queue = workQueue({
    work: () => work,
    update: (change) => void (work = change(work)),
    snapshot: () => snapshot,
    send: (edit) => request(edit.id, edit.block_id, () => change(edit)),
    arrange: (act) => request(act.id, "layout", () => arrange(act)),
    reread: async () => {
      await Promise.resolve();
      read();
    },
  });
  const settled = async () => {
    for (let i = 0; i < 30; i++) await Promise.resolve();
  };
  return {
    queue,
    requests: () => requests,
    async answer(outcome?: Outcome, id?: string) {
      const one = requests.find((r) => !id || r.id === id);
      expect(one, "Nothing was asked").toBeTruthy();
      one!.go(outcome);
      await settled();
    },
    /** It did what it was asked, and nobody hears of it. */
    async lost() {
      const [one] = requests;
      const edit = work.edits.find((e) => e.id === one!.id);
      const act = work.rail.acts.find((a) => a.id === one!.id);
      if (edit) change(edit);
      if (act) arrange(act);
      one!.go("unknown");
      await settled();
    },
    async read() {
      const read_ = read();
      await settled();
      return read_;
    },
    rename: (id: string, name: string) => {
      const before = snapshot.blocks.find((b) => b.block_id === id)!;
      return queue.edit(before, { name }, { name: [before.name] });
    },
    teammate: (block_id: string, set: Edit["set"]) =>
      save({ id: `t${String(drawn)}`, block_id, set }),
    /** Go back to the copy that ends at `position`. */
    restore(position: number) {
      states = states.slice(0, position + 1);
      marks = marks.slice(0, position + 1);
      done = new Map([...done].filter(([, c]) => c.position <= position));
    },
    reachable: (is: boolean) => void (unreachable = !is),
    position: () => states.length - 1,
    names: () => now().blocks.map((b) => b.name),
    layout: () => now().layout,
    edits: () => work.edits.map((e) => [e.state, e.problem, e.set]),
    acts: () => work.rail.acts.map((a) => [a.state, a.problem]),
    work: () => work,
    settled,
  };
}

const theirs = [["refused", "restored", { name: "Two" }]];

test("a change that a restore took back is not saved again by itself", async () => {
  const one = page();
  one.rename("a", "Two");
  await one.answer();
  expect([one.names(), one.edits()]).toEqual([["Two", "One"], []]);
  // The copy ends exactly where the edit was made from.
  one.restore(0);
  await one.read();
  await one.answer();
  expect([one.names(), one.edits()]).toEqual([["One", "One"], theirs]);
});

test("nor is one whose answer was lost, once the page knows of the restore", async () => {
  const one = page();
  one.rename("a", "Two");
  await one.lost();
  one.teammate("b", { paint: "red" });
  await one.read();
  // It is saved by now, and the next one is made from there.
  one.rename("a", "Three");
  await one.lost();
  one.teammate("b", { paint: "green" });
  one.queue.asking().answered({ position: 4, mark: "mark 3" });
  one.restore(2);
  await one.read();
  await one.answer();
  expect(one.names()).toEqual(["Two", "One"]);
  expect(one.edits()).toEqual([["refused", "restored", { name: "Three" }]]);
});

test("it is saved after all if the page never knew anything later than the copy", async () => {
  const one = page();
  const id = one.rename("a", "Two");
  await one.lost();
  one.restore(0);
  await one.read();
  one.queue.retry(id);
  await one.answer();
  expect([one.names(), one.edits()]).toEqual([["Two", "One"], []]);
});

test("one that the copy holds is found there", async () => {
  const one = page();
  one.rename("a", "Two");
  await one.answer();
  one.teammate("b", { paint: "red" });
  one.queue.asking().answered({ position: 2, mark: "mark 1" });
  one.rename("b", "Six");
  await one.answer("unknown");
  one.restore(1);
  await one.read();
  while (one.requests().length) await one.answer();
  expect(one.names()).toEqual(["Two", "One"]);
  expect(one.edits()).toEqual([["refused", "restored", { name: "Six" }]]);
});

test("a rail that a restore took back is not arranged again by itself", async () => {
  const one = page();
  one.queue.layouts.act({ place: "b", folder: undefined, after: [] });
  await one.answer();
  expect(one.layout().version).toBe(1);
  one.restore(0);
  await one.read();
  await one.answer();
  expect([one.layout().version, one.acts()]).toEqual([0, [["refused", "restored"]]]);
});

test("a refusal whose list finds a restore does not send the edit again", async () => {
  const one = page();
  one.teammate("b", { paint: "red" });
  await one.read();
  one.rename("a", "Two");
  // Somebody else had changed it. By the time the list is read the instance went back, and
  // the block is as this person saw it, with another version.
  one.restore(0);
  one.teammate("a", { paint: "green" });
  await one.answer("block_changed");
  expect(one.requests()).toEqual([]);
  expect([one.names(), one.edits()]).toEqual([["One", "One"], theirs]);
});

test("changes to one record are asked about one after another", async () => {
  const one = page();
  const first = one.rename("a", "Two");
  await one.answer("unknown");
  one.rename("a", "Three");
  await one.settled();
  // Going on with the block repeats the first one.
  await one.answer("unknown", first);
  one.teammate("b", { paint: "red" });
  await one.read();
  one.restore(0);
  await one.read();
  const ofA = () => one.requests().filter((r) => r.block === "a").length;
  for (let i = 0; one.requests().length; i++) {
    expect(ofA()).toBe(1);
    expect(i).toBeLessThan(10);
    await one.answer();
  }
  expect(one.names()).toEqual(["One", "One"]);
  expect(one.edits()).toEqual([["refused", "restored", { name: "Three" }]]);
});

test("nor is one asked about while the next is still on its way", async () => {
  const one = page();
  const first = one.rename("a", "Two");
  await one.answer();
  const second = one.queue.edit(
    { ...block("a", "Two"), version: 1 },
    { paint: "red" },
    { paint: ["blue"] },
  );
  expect(one.requests().map((r) => r.id)).toEqual([second]);
  one.restore(0);
  await one.read();
  expect(one.requests().map((r) => r.id)).toEqual([second]);
  await one.answer();
  expect(one.requests().map((r) => r.id)).toEqual([first]);
  await one.answer();
  expect(one.requests().map((r) => r.id)).toEqual([second]);
  await one.answer();
  expect(one.edits()).toEqual([["refused", "restored", { name: "Two", paint: "red" }]]);
});

test("an edit stays while nobody can say what is saved now", async () => {
  const one = page();
  one.teammate("b", { paint: "red" });
  await one.read();
  // The page has the name that they want on screen, from what is gone.
  one.teammate("a", { name: "Two" });
  one.queue.edit(block("a"), { name: "Two" }, { name: ["One"] });
  await one.settled();
  await one.read();
  one.restore(0);
  one.reachable(false);
  await one.answer();
  expect(one.edits()).toEqual([["unknown", undefined, { name: "Two" }]]);
  one.reachable(true);
  await one.read();
  await one.answer();
  expect([one.names(), one.edits()]).toEqual([["One", "One"], theirs]);
});

test("a second restore is read before anything is dropped", async () => {
  const one = page();
  one.rename("a", "Two");
  await one.answer();
  one.restore(0);
  one.teammate("a", { name: "Two" });
  await one.read();
  // It is so in this history. The instance goes back once more before it answers.
  one.restore(0);
  await one.answer();
  expect([one.names(), one.edits()]).toEqual([["One", "One"], theirs]);
});

test("the same holds for a rail", async () => {
  const one = page();
  one.queue.layouts.act({ place: "b", folder: undefined, after: [] });
  await one.answer();
  one.restore(0);
  one.reachable(false);
  one.queue.layouts.act({ place: "b", folder: undefined, after: "last" });
  await one.answer();
  expect(one.acts()).toEqual([["unknown", undefined]]);
  one.reachable(true);
  await one.read();
  while (one.requests().length) await one.answer();
  expect(one.layout().version).toBe(0);
  // The first is not so any more, and the second is.
  expect(one.acts()).toEqual([["refused", "restored"]]);
});

test("a late reply to a rename is no addition", async () => {
  const one = page();
  const id = one.rename("a", "Two");
  await one.answer("unknown");
  // Somebody else saved the same, so the page has no question about it any more.
  const change = one.teammate("a", { name: "Two" });
  await one.read();
  expect(one.edits()).toEqual([]);
  one.queue.heard({ ...change, operation_id: id });
  one.restore(0);
  await one.read();
  expect(one.work().undone).toEqual([]);
});
