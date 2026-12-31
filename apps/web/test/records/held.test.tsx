import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { useHold } from "../../src/features/records/table/use-rows-held";
import { openTasks, tasksOn } from "./tasks";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
afterEach(() => void vi.useRealTimers());

test("rows that wait stay out while somebody goes from cell to cell and opens one", async () => {
  const day = "2026-12-16";
  const p = tasksOn(day, [
    { id: "a", title: "A", due: day },
    { id: "b", title: "B", due: day },
  ]);
  const list = p.records.list(openTasks);
  list.show();
  await vi.advanceTimersByTimeAsync(3000);
  const held = renderHook(({ isHeld, ...hold }) => useHold(list, isHeld, hold), {
    initialProps: { isHeld: true, isFirm: false, id: "a" },
  });
  p.other("a", { due: "2026-12-20" });
  p.news();
  await vi.advanceTimersByTimeAsync(3000);
  expect([list.get().ids, list.get().isWaiting]).toEqual([["a", "b"], true]);
  for (const isFirm of [false, true, false]) {
    held.rerender({ isHeld: true, isFirm, id: "b" });
    await Promise.resolve();
  }
  expect([list.get().ids, list.get().isWaiting]).toEqual([["a", "b"], true]);
  held.rerender({ isHeld: false, isFirm: false, id: "b" });
  await Promise.resolve();
  expect(list.get().ids).toEqual(["b", "a"]);
});
