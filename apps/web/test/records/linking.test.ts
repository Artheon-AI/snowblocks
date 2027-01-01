import { afterEach, expect, test, vi } from "vitest";

import { createLinking } from "../../src/sync/records/linking";

afterEach(() => vi.unstubAllGlobals());

test("what breaks for one new record does not keep that of another from being saved", () => {
  const broke = vi.fn();
  vi.stubGlobal("reportError", broke);
  const known = new Set<string>();
  const set = vi.fn((at: { id: string }) => {
    if (at.id === "first") throw new Error("It breaks");
  });
  const counted = vi.fn();
  const linking = createLinking({
    knows: (kind) => known.has(kind),
    learn: () => {},
    set,
    counted,
  });
  const about = [{ kind: "contact", id: "ada" }];
  linking.add({ kind: "note", id: "first" }, { about });
  linking.add({ kind: "note", id: "second" }, { about });
  expect(set).not.toHaveBeenCalled();
  expect(linking.unsaved()).toBe(2);
  known.add("note");
  linking.go();
  expect(broke).toHaveBeenCalledTimes(1);
  expect(set.mock.calls.map(([at, text]: unknown[]) => [(at as { id: string }).id, text])).toEqual([
    ["first", "ada"],
    ["second", "ada"],
  ]);
  // It is tried again with the next news of a kind.
  expect(linking.unsaved()).toBe(1);
  set.mockClear();
  set.mockImplementation(() => {});
  linking.go();
  expect([set.mock.calls.length, linking.unsaved()]).toEqual([1, 0]);
  expect(counted).toHaveBeenCalledTimes(4);
});
