import { createSnowblocksClient } from "@snowblocks/api-client";
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useAfterUpdate, useUpdating, watchUpdates } from "@/lib/updating";

const updating = { status: "updating", database: "ready" };
let readiness: object;

beforeEach(() => {
  vi.useFakeTimers();
  readiness = updating;
});
afterEach(() => vi.useRealTimers());

const minutes = (n: number) => vi.advanceTimersByTimeAsync(n * 60_000);
function watch() {
  const fetch = () =>
    Promise.resolve(Response.json(readiness, { status: readiness === updating ? 503 : 200 }));
  const client = watchUpdates(createSnowblocksClient("http://127.0.0.1:4123", { fetch }));
  const over = vi.fn();
  const { result } = renderHook(() => {
    useAfterUpdate(client, over);
    return useUpdating(client);
  });
  return { ask: () => client.GET("/api/readiness"), isUpdating: () => result.current, over };
}

it("waits ten minutes for an update, however often the instance says that it goes on", async () => {
  const { ask, isUpdating, over } = watch();
  await ask();
  await minutes(9);
  expect(isUpdating()).toBe(true);
  await minutes(2);
  expect(isUpdating()).toBe(false);
  // Whatever else asks hears the same, and does not start it all over again.
  await ask();
  await minutes(1);
  expect(isUpdating()).toBe(false);
  expect(over).not.toHaveBeenCalled();

  // It came through after all, so the page is an old one now.
  readiness = { status: "claimed" };
  await ask();
  await minutes(1);
  expect(over).toHaveBeenCalledOnce();

  readiness = updating;
  await ask();
  await minutes(1);
  expect(isUpdating()).toBe(true);
});
