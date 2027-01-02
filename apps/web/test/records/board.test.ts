import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { createBoard } from "../../src/sync/records/board";
import { createStore } from "../../src/sync/records/store";
import type { Requests } from "../../src/sync/records/types";
import { settled, wait } from "./page";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
afterEach(() => void vi.useRealTimers());

const sums = { currency: "EUR", total: "0", expected: "0", without_rate: 0 };
/** A board of two open stages and one that ends, and a server that gives two cards at a time. */
function boardOf(columns: Record<string, string[]>) {
  let revision = 1;
  let offline = false;
  let day: string | undefined;
  const asked: string[] = [];
  const point = () => ({
    ...{ revision, mark: `at ${String(revision)}`, depends_on: ["deal"] },
    ...(day && { for_day: day }),
  });
  const answer = <T>(value: T) => Promise.resolve(offline ? undefined : value);
  const requests: Pick<Requests, "board" | "column"> = {
    board() {
      asked.push("board");
      const stages = Object.entries(columns).map(([stage, ids]) => ({
        ...{ stage, sums, count: ids.length, ids: ids.slice(0, 2) },
        next: ids.length > 2 ? "2" : null,
        ...(stage === "won" && { ended: { all: 9, month: { count: 1, sums } } }),
      }));
      const nobody = { records: [], linked: [], people: [], worth: {}, lost_because: [] };
      return answer({ ...point(), ...nobody, stages });
    },
    column(_, stage, cursor) {
      asked.push(`${stage} from ${cursor}`);
      const from = Number(cursor);
      const ids = columns[stage]!.slice(from, from + 1000);
      const next = from + 1000 < columns[stage]!.length ? String(from + 1000) : null;
      return answer({ ...point(), ids, next });
    },
  };
  const store = createStore({
    runs: { take: () => false },
    ...{ read: () => Promise.resolve(undefined), links: () => [], workedOut: () => [] },
    ...{ first: () => {}, met: () => {}, changed: () => {} },
  });
  const hands = { isPointing: false, waits: 0 };
  const known = {
    ...{ today: () => undefined, answered: () => {}, waits: () => hands.waits++ },
    isPointing: () => hands.isPointing,
  };
  const board = createBoard(
    { kind: "deal", board: true },
    {
      ...{ requests, store, day: known, missing: () => [] },
    },
  );
  return {
    ...{ board, asked, hands },
    ids: () => board.get().stages?.map(({ ids }) => ids),
    change: (next: Record<string, string[]>) => {
      revision++;
      Object.assign(columns, next);
    },
    offline: (is: boolean) => void (offline = is),
    dayIs: (next: string) => void (day = next),
  };
}
const many = (count: number) => Array.from({ length: count }, (_, at) => `n${String(at)}`);

test("a board has every card of its columns, and goes on where it was after a change", async () => {
  const { board, asked, ids, change } = boardOf({ new: ["a", "b", "c"], talks: ["d"], won: ["w"] });
  board.show();
  await wait(0);
  expect(ids()).toEqual([["a", "b", "c"], ["d"], ["w"]]);
  expect(asked).toEqual(["board", "new from 2"]);
  // Whoever goes through it does not come to what has ended.
  expect(board.order.get()).toMatchObject({ ids: ["a", "b", "c", "d"], count: 4 });
  change({ new: ["b", "c"], talks: ["a", "d"] });
  const seen: unknown[] = [];
  board.watch(() => seen.push(ids()));
  board.hear(["company"]);
  await wait(5000);
  expect(asked.length).toBe(2);
  board.hear(["deal"]);
  await wait(0);
  // It comes at once, and nothing goes away in between.
  expect(new Set(seen.map((one) => JSON.stringify(one)))).toEqual(
    new Set([JSON.stringify([["b", "c"], ["a", "d"], ["w"]])]),
  );
});

test("a card that somebody puts elsewhere in its column stands there, though no record changed", async () => {
  const { board, ids, change } = boardOf({ new: ["a", "b"] });
  board.show();
  await wait(0);
  change({ new: ["b", "a"] });
  await wait(5000);
  board.arranged(["talks"]);
  await wait(0);
  expect(ids()).toEqual([["a", "b"]]);
  board.arranged(["new"]);
  await wait(0);
  expect(ids()).toEqual([["b", "a"]]);
});

test("without an answer the last board stays, and says that it is old", async () => {
  const { board, ids, change, offline } = boardOf({ new: ["a", "b", "c"] });
  board.show();
  await wait(5000);
  offline(true);
  change({ new: ["c"] });
  board.hear(["deal"]);
  await wait(0);
  expect([ids(), board.get().failed]).toEqual([[["a", "b", "c"]], true]);
  offline(false);
  board.retry();
  await wait(0);
  expect([ids(), board.get().failed]).toEqual([[["c"]], false]);
});

test("what this person deletes goes at once", async () => {
  const { board, ids } = boardOf({ new: ["a", "b"], talks: ["c"] });
  board.show();
  await wait(0);
  board.takeOut(["b"]);
  expect([ids(), board.get().stages![0]!.count]).toEqual([[["a"], ["c"]], 1]);
});

test("a very long column goes on once somebody gets there, and stays that long", async () => {
  const { board, asked, ids, change } = boardOf({ new: many(2500) });
  board.show();
  await wait(0);
  expect(ids()![0]!.length).toBe(1002);
  expect(board.get().stages![0]).toMatchObject({ count: 2500, isWhole: false });
  void board.reach("new", 900);
  await settled();
  expect(ids()![0]!.length).toBe(2002);
  await wait(5000);
  asked.length = 0;
  change({ new: many(2400) });
  board.hear(["deal"]);
  await wait(0);
  expect(asked).toEqual(["board", "new from 2", "new from 1002"]);
  expect(ids()![0]!.length).toBe(2002);
  await board.readAll("new");
  expect(ids()![0]).toEqual(many(2400));
  expect(board.get().stages![0]!.isWhole).toBe(true);
});

test("whoever wants a whole column waits for the board that is on its way, and hears of a failure", async () => {
  const { board, ids, change } = boardOf({ new: many(2500) });
  board.show();
  await wait(5000);
  change({ new: many(2400) });
  board.hear(["deal"]);
  vi.advanceTimersByTime(0);
  // It is being read again at this moment.
  await expect(board.readAll("new")).resolves.toBe(true);
  expect(ids()![0]).toEqual(many(2400));
  const other = boardOf({ new: many(2500) });
  other.board.show();
  await wait(0);
  other.offline(true);
  await expect(other.board.readAll("new")).resolves.toBe(false);
  expect(other.ids()![0]!.length).toBe(1002);
});

test("nobody hears that a column is whole while the board could not be read since", async () => {
  const { board, ids, change, offline } = boardOf({ new: ["a", "b", "c"] });
  board.show();
  await wait(5000);
  change({ new: ["a", "b", "c", "d"] });
  offline(true);
  board.hear(["deal"]);
  vi.advanceTimersByTime(0);
  await expect(board.readAll("new")).resolves.toBe(false);
  offline(false);
  // It asks for the board at once, and not only when it is time again.
  await wait(0);
  await expect(board.readAll("new")).resolves.toBe(true);
  expect(ids()).toEqual([["a", "b", "c", "d"]]);
});

test("cards of a new day come once no pointer is about to press one, and those of a colleague at once", async () => {
  const { board, ids, change, dayIs, hands } = boardOf({ new: ["a", "b", "c"], won: ["w"] });
  dayIs("2027-01-31");
  board.show();
  await wait(5000);
  hands.isPointing = true;
  const away = { areOff: () => false, isAway: () => false };
  change({ new: ["b", "a", "c"] });
  board.hear(["deal"]);
  await wait(5000);
  expect(ids()).toEqual([["b", "a", "c"], ["w"]]);
  // What was won in January is not of this month any more.
  dayIs("2027-02-01");
  change({ won: [] });
  board.askAgain();
  await wait(5000);
  expect([ids(), hands.waits, board.forDay()]).toEqual([[["b", "a", "c"], ["w"]], 1, "2027-02-01"]);
  // What they delete meanwhile does not come back with the new day.
  board.takeOut(["c"]);
  expect(board.turn({ rest: () => false, ...away })).toBe(false);
  expect(ids()).toEqual([["b", "a"], ["w"]]);
  // So it still says how many were won in January.
  expect(board.get().day).toBe("2027-01-31");
  expect(board.turn({ rest: () => true, ...away })).toBe(true);
  expect(ids()).toEqual([["b", "a"], []]);
  expect(board.get().day).toBe("2027-02-01");
});
