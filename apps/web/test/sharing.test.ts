import { expect, test } from "vitest";

import { saved } from "../src/sync/edits";
import { arranged, type Arranging, type Entry } from "../src/sync/layout";
import { advance, type Snapshot } from "../src/sync/live";
import type { Block, Change } from "../src/sync/types";
import { noWork } from "../src/sync/work";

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
