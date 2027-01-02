import { expect, test, vi } from "vitest";

import { kinds } from "../../src/features/native-blocks/crm/kinds";
import { createRecords } from "../../src/sync/records/records";
import type { Field, Query, Requests } from "../../src/sync/records/types";

const field = { field: "own.tier", name: "Tier", type: "text", operators: ["contains"] };
const where: Query["where"] = [{ field: "own.tier", is: "contains", value: "Gold" }];

test("nothing asks for a field that is gone, and everything asks again once it is back", async () => {
  let fields = [] as Field[];
  const asked: string[] = [];
  const says = (name: string) => () => {
    asked.push(name);
    return Promise.resolve(undefined);
  };
  const names = ["list", "ids", "board", "column", "hits", "read", "history"];
  const requests = {
    ...Object.fromEntries(names.map((name) => [name, says(name)])),
    fields: () => Promise.resolve(fields),
  } as unknown as Requests;
  const records = createRecords(kinds, requests, { restored: () => {}, unsaved: () => {} });
  await records.learn("deal");
  const query = { kind: "deal", where };
  const list = records.list(query);
  const board = records.board(query);
  const hits = records.hits({ ...query, search: "Ada" });
  const through = records.orderOf({ ...query, board: true });
  for (const one of [list, board, hits, through]) one.show();
  // Whatever else somebody does with them asks for nothing either.
  void list.reach(1000);
  void list.renew();
  void hits.all();
  list.retry();
  board.refresh();
  records.wake();
  expect(await board.readAll("new")).toBe(false);
  await new Promise((go) => setTimeout(go, 50));
  expect(asked).toEqual([]);

  const missing = [{ field: "own.tier", what: "field" }];
  for (const one of [list, through])
    expect(one.get()).toMatchObject({ ids: [], isReading: false, failed: false, missing });
  expect([list.get().count, list.get().sums]).toEqual([undefined, undefined]);
  expect(board.get()).toEqual({ failed: false, missing });
  expect(hits.get()).toEqual({ hits: [], failed: false });
  // The same object, or whoever watches it would be drawn for ever.
  expect(list.get()).toBe(list.get());

  const told = vi.fn();
  list.watch(told);
  fields = [field as Field];
  await records.learn("deal");
  await vi.waitFor(() => expect(asked.toSorted()).toEqual(["board", "hits", "list"]));
  expect(told).toHaveBeenCalled();
  expect(list.get().missing).toBeUndefined();
});
