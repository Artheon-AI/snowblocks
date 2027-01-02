import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { hasJustBegun, useToday, useTodayHere } from "../src/lib/today";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

test("an open page sees the next day in the zone of the workspace, also when the clocks change", () => {
  for (const [zone, day, midnight, next] of [
    ["Europe/Prague", "2027-03-27", "2027-03-27T23:00:00Z", "2027-03-28"],
    // A day of 23 hours, and one of 25.
    ["Europe/Prague", "2027-03-28", "2027-03-28T22:00:00Z", "2027-03-29"],
    ["Europe/Prague", "2027-10-31", "2027-10-31T23:00:00Z", "2027-11-01"],
    // Here the clock goes from midnight to one, and in autumn from one back to midnight.
    ["America/Havana", "2027-03-13", "2027-03-14T05:00:00Z", "2027-03-14"],
    ["America/Havana", "2027-11-06", "2027-11-07T04:00:00Z", "2027-11-07"],
  ] as const) {
    vi.setSystemTime(Date.parse(midnight) - 10_000);
    const { result, unmount } = renderHook(() => useToday(zone));
    expect([zone, result.current]).toEqual([zone, day]);
    expect(hasJustBegun(zone, 60_000)).toBe(false);
    act(() => void vi.advanceTimersByTime(25_000));
    expect([zone, result.current]).toEqual([zone, next]);
    expect(hasJustBegun(zone, 60_000)).toBe(true);
    // An hour later it is no other day, also where that hour comes twice.
    act(() => void vi.advanceTimersByTime(3600_000));
    expect([zone, result.current]).toEqual([zone, next]);
    expect(hasJustBegun(zone, 60_000)).toBe(false);
    unmount();
  }
});

test("a page that slept sees the day once somebody sees the page", () => {
  vi.setSystemTime("2027-03-27T21:00:00Z");
  const { result } = renderHook(() => useToday("Europe/Prague"));
  // No timer runs while the machine sleeps.
  vi.setSystemTime("2027-03-28T05:00:00Z");
  expect(result.current).toBe("2027-03-27");
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  expect(result.current).toBe("2027-03-28");
});

test("the day of the workspace is not the one of a machine that is elsewhere", () => {
  const own = process.env["TZ"];
  process.env["TZ"] = "America/Havana";
  try {
    vi.setSystemTime("2027-03-28T22:00:05Z");
    const { result } = renderHook(() => [useToday("Europe/Prague"), useTodayHere()]);
    expect(result.current).toEqual(["2027-03-29", "2027-03-28"]);
  } finally {
    if (own === undefined) delete process.env["TZ"];
    else process.env["TZ"] = own;
  }
});
