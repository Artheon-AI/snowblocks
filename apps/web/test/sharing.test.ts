import { expect, test } from "vitest";

import { saved, shown } from "../src/sync/edits";
import { arranged, type Arranging, type Entry } from "../src/sync/layout";
import { advance, type Snapshot } from "../src/sync/live";
import type { Block, Change } from "../src/sync/types";
import { noWork, type Edit } from "../src/sync/work";
import { workQueue } from "../src/sync/work-queue";

const block = (block_id: string, version: number, personal = false): Block => ({
  ...{ block_id, version, personal, name: block_id.toUpperCase() },
  ...{ destination: "https://app.example/", paint: "blue", glyph: null },
});
const list = (position: number, blocks: Block[]): Snapshot => ({
  ...{ position, mark: `m${String(position)}`, blocks, restored: false },
  layout: { version: 0, entries: [], off: [], changed: {} },
  workspace: { version: 0, name: "North" },
});
const told = (position: number, block: Block): Change => ({
  ...{ position, mark: `m${String(position)}`, operation_id: `o${String(position)}`, block },
});
const after = (known: Snapshot, position: number, changes: Change[]) =>
  advance(known, { after: known.position, position, mark: "m", role: "admin", changes })!.blocks;
const ids = (blocks: Block[]) => blocks.map((b) => b.block_id);

test("a block that becomes everyone's stands last, as in the list of the instance", () => {
  const known = list(3, [block("a", 1), block("mine", 2, true), block("b", 3)]);
  expect(ids(after(known, 4, [told(4, block("mine", 4))]))).toEqual(["a", "b", "mine"]);
  // Another block that is added later stands behind it. A later edit moves nothing.
  const next = [told(4, block("mine", 4)), told(5, block("c", 5)), told(6, block("mine", 6))];
  expect(ids(after(known, 6, next))).toEqual(["a", "b", "mine", "c"]);
  // A device that missed how it came to be hears of it as it is now. It is new with the change
  // that gave it to everyone, and not before.
  const late = [
    ...[told(4, block("mine", 7)), told(5, block("c", 5)), told(6, block("mine", 6))],
    told(7, block("mine", 7)),
  ];
  expect(ids(after(list(3, [block("a", 1)]), 7, late))).toEqual(["a", "c", "mine"]);
  // One that is only theirs stays where it was added.
  const own = [
    told(4, block("mine", 6, true)),
    told(5, block("c", 5)),
    told(6, block("mine", 6, true)),
  ];
  expect(ids(after(list(3, [block("a", 1)]), 6, own))).toEqual(["a", "mine", "c"]);
});

test("the answer to whoever shares it says the same before the list does", () => {
  const known = list(3, [block("a", 1), block("mine", 2, true), block("b", 3)]);
  const confirmed = { mine: block("mine", 4) };
  expect(ids(saved(known, { ...noWork, confirmed }))).toEqual(["a", "b", "mine"]);
  // An edit is no reason to move.
  const edited = { mine: block("mine", 4, true) };
  expect(ids(saved(known, { ...noWork, confirmed: edited }))).toEqual(["a", "mine", "b"]);
});

test("the place of a block is saved as it is shown, once", () => {
  const blocks = [block("a", 1), block("mine", 2, true), block("b", 3)];
  const keep: Arranging = {
    ...{ id: "k", state: "waiting", act: { keep: "mine" }, saw: {}, version: 0, seen: [] },
  };
  const nothing = { entries: [] as Entry[], off: [], changed: {} };
  expect(arranged(nothing, keep, [], blocks)).toEqual({
    entries: [{ block: "a" }, { block: "mine" }, { block: "b" }],
    ...{ off: [], changed: { mine: "k" } },
  });
  // A folder that is there already says where it is.
  const folder = { folder_id: "f", name: "F", paint: null, blocks: ["mine"] };
  expect(arranged({ ...nothing, entries: [{ folder }] }, keep, [], blocks)).toBe("settled");
  expect(arranged(nothing, keep, [], [blocks[0]!])).toBe("target_gone");
});

/** Someone who edits a block of their own on this page, while they share it on another device. */
function editing() {
  let work = noWork;
  let snapshot = list(3, [block("mine", 2, true)]);
  const sent: { edit: Edit; answer: (outcome: Change | "unknown" | "block_changed") => void }[] =
    [];
  const queue = workQueue({
    work: () => work,
    update: (change) => void (work = change(work)),
    snapshot: () => snapshot,
    send: (edit) => new Promise((answer) => sent.push({ edit, answer })),
    arrange: () => Promise.reject(new Error("nobody arranges a rail here")),
    reread: () => Promise.resolve(queue.asking().answered(snapshot)),
  });
  return {
    sent,
    queue,
    state: () => work.edits.map((e) => [e.set.name, e.state, e.problem]),
    seen: () => shown(saved(snapshot, work), work.edits).map((b) => b.name),
    before: () => work.edits.map((e) => e.before.personal),
    type: (name: string, on = snapshot.blocks[0]!) => queue.edit(on, { name }, { name: [on.name] }),
    share() {
      snapshot = list(4, [block("mine", 4)]);
      queue.look();
    },
  };
}

test("what was typed for a block of one's own is not saved for everyone", async () => {
  // The answer to the first got lost, and the second waits behind it.
  const page = editing();
  page.type("Doctor");
  page.type("Lawyer");
  expect(page.seen()).toEqual(["Lawyer"]);
  page.sent[0]!.answer("unknown");
  await expect.poll(() => page.state()[0]).toEqual(["Doctor", "unknown", undefined]);
  page.share();
  // From here on nobody sees it as if it were so.
  expect(page.seen()).toEqual(["MINE"]);
  // The instance knows no such version of a block that everyone has.
  page.queue.retry(page.sent[0]!.edit.id);
  page.sent[1]!.answer("block_changed");
  await expect.poll(page.state).toEqual([["Lawyer", "refused", "block_changed"]]);
  expect(page.sent).toHaveLength(2);
  expect(page.before()).toEqual([true]);

  // What they type from then on is meant for everyone.
  page.type("Mail");
  await expect.poll(() => page.sent.length).toBe(3);
  expect(page.sent[2]!.edit).toMatchObject({ version: 4, set: { name: "Mail" } });
});

test("what was meant for everyone does not hide that the rest was not", async () => {
  const page = editing();
  const own = block("mine", 2, true);
  page.type("Doctor", own);
  page.share();
  page.sent[0]!.answer("block_changed");
  await expect.poll(page.state).toEqual([["Doctor", "refused", "block_changed"]]);
  page.queue.edit(block("mine", 4), { paint: "red" }, { paint: ["blue"] });
  await expect.poll(() => page.sent.length).toBe(2);
  page.sent[1]!.answer("block_changed");
  await expect.poll(page.state).toEqual([["Doctor", "refused", "block_changed"]]);
  expect(page.before()).toEqual([true]);
});
