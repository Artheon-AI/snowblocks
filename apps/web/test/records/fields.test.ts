import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { createFields } from "../../src/sync/records/fields";
import { settled, wait } from "./page";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => void vi.useRealTimers());

test("fields that nobody answered are asked for again while a page needs them", async () => {
  let [asked, isThere, isWatched] = [0, false, true];
  const { fields, learn, hasFailed } = createFields({
    ask: () => Promise.resolve((asked++, isThere ? [] : undefined)),
    isWatched: () => isWatched,
    told: () => {},
  });
  void learn("deal");
  await settled();
  expect([asked, hasFailed("deal")]).toEqual([1, true]);
  await wait(500);
  expect(asked).toBe(2);
  // Each time it waits longer.
  await wait(500);
  expect(asked).toBe(2);
  isThere = true;
  await wait(500);
  expect([asked, hasFailed("deal"), fields.has("deal")]).toEqual([3, false, true]);
  await wait(60_000);
  expect(asked).toBe(3);

  // Once the page is left, nothing goes on.
  isThere = false;
  void learn("task");
  await settled();
  isWatched = false;
  await wait(60_000);
  expect(asked).toBe(4);
});
