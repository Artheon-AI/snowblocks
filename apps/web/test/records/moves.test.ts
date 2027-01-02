import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { kinds } from "../../src/features/native-blocks/crm/kinds";
import { createRecords } from "../../src/sync/records/records";
import type { CardPlace, Query, Requests } from "../../src/sync/records/types";
import { pipeline, stageField } from "./pipeline";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
afterEach(() => void vi.useRealTimers());
const settled = () => vi.advanceTimersByTimeAsync(1);
const nothing = () => Promise.resolve(undefined);

/** A page with a board, and the server of it. */
async function open(columns: Record<string, string[]>, where?: Query["where"]) {
  const server = pipeline(columns);
  const none = {
    ...{ list: nothing, ids: nothing, hits: nothing, column: nothing, history: nothing },
    ...{
      similar: nothing,
      add: nothing,
      change: nothing,
      erase: nothing,
      run: nothing,
      keepRun: nothing,
      large: nothing,
      job: nothing,
      stopJob: nothing,
      trashedFields: nothing,
      countedFields: nothing,
      option: nothing,
      field: nothing,
      mentions: nothing,
      stays: nothing,
      subjects: nothing,
      move: nothing,
    },
    save: nothing,
  };
  let unsaved = 0;
  const records = createRecords(
    kinds,
    { ...none, fields: () => Promise.resolve([stageField]), ...server.requests } as Requests,
    { restored: () => {}, unsaved: (count) => void (unsaved = count) },
  );
  await records.learn("deal");
  const board = records.board({ kind: "deal", board: true, ...(where && { where }) });
  board.show();
  await settled();
  const shown = () =>
    Object.fromEntries(board.get().stages!.map(({ stage, ids }) => [stage, ids.join("")]));
  return {
    ...{ server, records, shown },
    unsaved: () => unsaved,
    saved: () =>
      Object.fromEntries(Object.entries(server.columns).map(([name, ids]) => [name, ids.join("")])),
    move: (ids: string, to: string, place?: CardPlace) =>
      records.move({ kind: "deal", column: "stage", ids: ids.split(""), to, place }),
    cell: (id: string) => records.cell({ kind: "deal", id, column: "stage" }),
    act: (at = -1) => records.acts().at(at)!,
    /** The server says something, so whatever got no answer is asked again. */
    async hear() {
      const { revision, mark } = server.point();
      const news = { revision, mark, known: true, changed: [], many: ["deal"] };
      records.hear(records.point(), news);
      await vi.advanceTimersByTimeAsync(2500);
    },
  };
}
const some = () => ({ new: ["a", "b", "c"], talks: ["d", "e"], offer: [], won: ["w"] });

test("a card is where it was dropped at once, and stays there", async () => {
  const p = await open(some());
  p.move("a", "talks", { below: "d" });
  expect(p.shown()).toEqual({ new: "bc", talks: "dae", offer: "", won: "w" });
  expect(p.cell("a").text).toBe("talks");
  expect(p.unsaved()).toBe(1);
  await settled();
  expect([p.shown(), p.saved().talks, p.unsaved()]).toEqual([p.saved(), "dae", 0]);
  expect(p.act()).toMatchObject({ state: "done", what: { did: "moved", ids: ["a"] } });
  // What was open is open again only if it had ended.
  p.move("w", "new");
  await settled();
  expect(p.act()).toMatchObject({ what: { open: true } });
  expect(p.saved()).toMatchObject({ new: "wbc", won: "" });
});

test("several go as one save, one below the other, and come back with one undo", async () => {
  const p = await open(some());
  p.move("cda", "offer");
  p.records.move({
    ...{ kind: "deal", column: "stage", to: "talks", ids: ["a", "c", "e"], stood: ["c", "a", "e"] },
    place: { above: "e" },
  });
  expect(p.shown()).toMatchObject({ offer: "d", talks: "ace" });
  await settled();
  expect(p.server.asked.length).toBe(2);
  expect(p.saved()).toEqual(p.shown());
  p.records.undoLast();
  await settled();
  expect(p.shown()).toEqual({ new: "b", talks: "e", offer: "cda", won: "w" });
  expect(p.act()).toMatchObject({ does: "undo", what: { did: "moved" }, state: "done" });
  p.records.undoLast();
  await settled();
  expect(p.shown()).toMatchObject({ new: "abc", talks: "de" });
});

test("an undo puts each card back beside the one it stood beside, before the server answers", async () => {
  const p = await open(some());
  p.records.move({ kind: "deal", column: "stage", to: "offer", ids: ["b", "c", "e"] });
  await settled();
  p.server.is("off");
  p.records.undoLast();
  await settled();
  expect(p.shown()).toEqual({ new: "abc", talks: "de", offer: "", won: "w" });
  // The page hears of something else meanwhile, and still shows what this person wants.
  await p.hear();
  expect(p.shown()).toMatchObject({ new: "abc", offer: "" });
  p.server.is("on");
  await p.hear();
  expect([p.shown(), p.saved().new]).toEqual([p.saved(), "abc"]);
  expect(p.act()).toMatchObject({ does: "undo", state: "done" });
});

test("a card that somebody else moved on stays there after an undo", async () => {
  const p = await open(some());
  p.move("ab", "offer");
  await settled();
  p.server.other("nora", "a", "talks");
  p.records.undoLast();
  await settled();
  expect(p.shown()).toEqual({ new: "bc", talks: "ade", offer: "", won: "w" });
  expect(p.shown()).toEqual(p.saved());
});

test("a drop within a column says nothing, and is taken back by another drop", async () => {
  const p = await open({ ...some(), new: ["a", "b", "c", "f"] });
  p.records.move({
    ...{ kind: "deal", column: "stage", to: "new", ids: ["c", "a"], stood: ["a", "c"] },
    place: { below: "f" },
  });
  await settled();
  expect(p.saved().new).toBe("bfca");
  // It says which column it saw, or nobody would hear that a colleague was first.
  expect(p.server.asked[0]).toMatchObject([
    { edit: [{ saw: "new", want: "new" }], place: { below: "f" } },
    { place: { below: "c" } },
  ]);
  expect(p.act().change).toBeUndefined();
  p.server.other("nora", "b", "new", { below: "a" });
  await p.hear();
  p.records.undoLast();
  await settled();
  // Each stands beside the card that it stood beside, wherever Nora put that meanwhile.
  expect([p.saved().new, p.shown().new]).toEqual(["fabc", "fabc"]);
  expect(p.records.undoLast()).toBe(false);
});

test("without a connection cards stay where they were dropped, and are saved in that order", async () => {
  const p = await open(some());
  p.server.is("off");
  p.move("a", "talks", { below: "d" });
  p.move("b", "talks", { below: "a" });
  p.move("a", "offer");
  await vi.advanceTimersByTimeAsync(400);
  expect(p.shown()).toMatchObject({ new: "c", talks: "dbe", offer: "a" });
  expect([p.cell("a").state, p.cell("b").state]).toEqual(["unknown", "unknown"]);
  expect([p.unsaved(), p.records.needing()]).toEqual([3, []]);
  p.server.other("nora", "e", "offer");
  p.server.is("on");
  await p.hear();
  expect(p.server.asked.map(([one]) => `${one!.id} ${String(one!.edit[0]!.want)}`)).toEqual([
    ...["a talks", "b talks", "a offer"],
  ]);
  expect(p.saved()).toEqual({ new: "c", talks: "db", offer: "ae", won: "w" });
  expect([p.shown(), p.unsaved(), p.cell("a").state]).toEqual([p.saved(), 0, undefined]);
});

test("a move whose answer got lost is saved once", async () => {
  const p = await open(some());
  p.server.is("deaf");
  p.move("a", "talks", { below: "d" });
  p.move("b", "talks", { below: "a" });
  await settled();
  // The next one is only right after this one, so it waits for the answer.
  expect(p.server.asked.length).toBe(1);
  p.server.is("on");
  p.server.other("nora", "a", "offer");
  await p.hear();
  expect([p.shown(), p.saved().offer]).toEqual([p.saved(), "a"]);
  expect(p.act()).toMatchObject({ state: "done", what: { did: "moved" } });
});

test("whoever was first counts, the others go on, and one press moves it all the same", async () => {
  const p = await open(some());
  p.server.other("nora", "a", "offer");
  p.move("ab", "talks", { below: "e" });
  expect(p.shown()).toMatchObject({ new: "c", talks: "deab" });
  await settled();
  expect(p.shown()).toMatchObject({ new: "c", talks: "deb", offer: "a" });
  expect(p.act()).toMatchObject({
    ...{ state: "done", what: { ids: ["b"] } },
    kept: [{ id: "a", reason: "changed", now: "offer", by: { person: { name: "nora" } } }],
  });
  expect(p.cell("a").text).toBe("offer");
  p.records.moveAgain(p.act().id);
  await settled();
  expect(p.shown()).toMatchObject({ talks: "deab", offer: "" });
  expect(p.shown()).toEqual(p.saved());
});

test("a move after one that was refused begins from where the card is", async () => {
  const p = await open(some());
  p.server.is("off");
  p.move("a", "talks");
  p.move("a", "offer");
  await settled();
  p.server.remove("talks", "new");
  p.server.is("on");
  await p.hear();
  expect(p.saved()).toMatchObject({ offer: "a", new: "edbc" });
  expect([p.act(-1).state, p.act(-2).state]).toEqual(["done", "stopped"]);
  p.move("b", "talks");
  await settled();
  expect(p.act()).toMatchObject({ state: "refused", kept: [{ id: "b", reason: "removed" }] });
  expect(p.saved().new).toBe("edbc");
  expect(p.shown().new).toBe("edbc");
});

test("a card that is gone leaves the others their move", async () => {
  const p = await open(some());
  p.server.erase("a");
  p.move("ab", "offer");
  await settled();
  expect(p.shown()).toMatchObject({ new: "c", offer: "b" });
  expect(p.act().kept).toMatchObject([{ id: "a", reason: "missing" }]);
});

test("says that a filter hides what was moved, once it is so", async () => {
  const p = await open(some(), [{ field: "stage", is: "is", value: "new" }]);
  expect(p.shown()).toEqual({ new: "abc", talks: "", offer: "", won: "" });
  p.move("a", "talks");
  expect(p.shown().talks).toBe("a");
  await settled();
  expect(p.shown().talks).toBe("");
  expect(p.act().hidden).toEqual({ by: "filter", count: 1 });
});

test("the stage of many records in a table is a move of their cards", async () => {
  const p = await open(some());
  p.records.editAll(["a", "d", "b"], { kind: "deal", column: "stage" }, "talks");
  expect(p.shown()).toMatchObject({ new: "c", talks: "abde" });
  await settled();
  expect(p.act()).toMatchObject({ state: "done", what: { did: "moved", ids: ["a", "b"] } });
  expect(p.server.asked[0]!.some((one) => "place" in one)).toBe(false);
  p.records.editAll(["a"], { kind: "deal", column: "stage" }, "talks");
  expect(p.act()).toMatchObject({ state: "done", does: "move" });
  expect(p.act().change).toBeUndefined();
});

test("a card goes back when its new stage is gone, also before the board is read again", async () => {
  const p = await open(some());
  p.server.remove("offer", "new");
  p.move("a", "offer");
  p.server.requests.board = nothing;
  await settled();
  expect(p.act()).toMatchObject({ state: "refused", kept: [{ id: "a", reason: "removed" }] });
  expect([p.shown().new, p.cell("a").text]).toEqual(["abc", "new"]);
});

const why = { lost_because: "price", lost_note: "A smaller plan." };
const lose = (p: Awaited<ReturnType<typeof open>>, ids: string[], also = why) =>
  p.records.move({ kind: "deal", column: "stage", ids, to: "lost", also });
const ended = () => ({ ...some(), lost: [] });

test("what somebody says with a move is saved with it, and shown at once", async () => {
  const p = await open(ended());
  lose(p, ["a"]);
  expect(p.shown()).toMatchObject({ new: "bc", lost: "a" });
  expect(p.records.seen("a")).toMatchObject({ stage: "lost", ...why });
  await settled();
  expect(p.server.asked).toMatchObject([
    [
      {
        edit: [
          { field: "stage", saw: "new", want: "lost" },
          { field: "lost_because", saw: null, want: "price" },
          { field: "lost_note", saw: null, want: "A smaller plan." },
        ],
      },
    ],
  ]);
  expect(p.act()).toMatchObject({ state: "done", what: { did: "moved", also: why } });
});

test("saying it again of one that is there already changes only that", async () => {
  const p = await open(ended());
  lose(p, ["a"]);
  await settled();
  lose(p, ["a"], { ...why, lost_because: "timing" });
  await settled();
  expect(p.server.asked[1]).toMatchObject([
    {
      edit: [
        { field: "stage", saw: "lost", want: "lost" },
        { field: "lost_because", saw: "price", want: "timing" },
      ],
    },
  ]);
  expect(p.act()).toMatchObject({ state: "done", what: { did: "noted", ids: ["a"] } });
  // Nothing new is no save and no message.
  lose(p, ["a"], { ...why, lost_because: "timing" });
  await settled();
  expect(p.server.asked.length).toBe(2);
});

test("a reason that somebody else changed meanwhile stays, and the message knows which", async () => {
  const p = await open(ended());
  lose(p, ["a"]);
  await settled();
  p.server.says("a", "lost_because", "went_quiet");
  lose(p, ["a"], { ...why, lost_because: "timing" });
  await settled();
  expect(p.server.deal("a")).toMatchObject({ lost_because: "went_quiet" });
  expect(p.act()).toMatchObject({
    state: "refused",
    kept: [{ id: "a", reason: "changed", field: "lost_because" }],
  });
});

test("only several that end are added up, by the server", async () => {
  const p = await open(ended());
  p.move("a", "won");
  p.move("de", "offer");
  await settled();
  expect(p.server.summed).toEqual([]);
  p.move("de", "won");
  await settled();
  expect(p.server.summed.length).toBe(1);
  expect(p.act()).toMatchObject({ state: "done", sums: { currency: "EUR" } });
});

test("without a connection a lost card keeps its reason, and is sent with it later", async () => {
  const p = await open(ended());
  p.server.is("off");
  lose(p, ["a", "d"]);
  await vi.advanceTimersByTimeAsync(400);
  expect(p.records.seen("d")).toMatchObject({ stage: "lost", ...why });
  expect(p.unsaved()).toBe(1);
  p.server.is("on");
  await p.hear();
  expect([p.server.deal("a"), p.server.deal("d")]).toMatchObject([
    { stage: "lost", ...why },
    { stage: "lost", ...why },
  ]);
  expect(p.unsaved()).toBe(0);
});

test("a column that somebody else adds is there without the pause between two readings", async () => {
  const p = await open(some());
  p.server.columns.next = [];
  const { revision, mark } = p.server.point();
  const news = { revision, mark, known: true, changed: [], many: [], options: true };
  p.records.hear(p.records.point(), news);
  await settled();
  expect(Object.keys(p.shown())).toContain("next");
});
