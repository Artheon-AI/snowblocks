import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { reasonFor } from "../src/features/records/notice";
import { AskBeforeLeaving } from "../src/sync/losing";
import { noWork, workKey, type Work } from "../src/sync/work";

afterEach(cleanup);

it("asks before a reload only while something may not be saved", () => {
  const cache = new QueryClient();
  const key = workKey({ instance_id: "one", workspace_id: "w", membership_id: "m" } as never);
  const set = (unsaved: number) =>
    act(() => void cache.setQueryData<Work>(key, { ...noWork, unsaved }));
  const isAsked = () => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  render(
    <QueryClientProvider client={cache}>
      <AskBeforeLeaving />
    </QueryClientProvider>,
  );
  set(0);
  expect(isAsked()).toBe(false);
  set(1);
  expect(isAsked()).toBe(true);
  set(0);
  expect(isAsked()).toBe(false);
});

it("says that a cell was emptied, and not that the record was deleted", () => {
  const by = { person: { name: "Mia Lind", username: "mia" } };
  const cell = { text: "Oslo", saved: "", state: "conflict", by } as const;
  const column = { label: "Location", is: { type: "number", whole: true } };
  const say = (more: object) =>
    reasonFor(cell, { ...column, ...more } as never, (text) => text, new Map());
  expect(say({})).toBe("Mia Lind emptied this");
  expect(say({ isOne: true })).toBe("Mia Lind removed this");
});
