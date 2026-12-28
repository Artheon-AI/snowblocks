import { expect, test } from "vitest";

import { dayLabel, readDay } from "../src/lib/days";

// A Wednesday.
const now = "2026-12-16";

test("a day is read however somebody writes it", () => {
  for (const [text, day] of [
    ["today", "2026-12-16"],
    ["Friday", "2026-12-18"],
    ["wed", "2026-12-23"],
    ["next Friday", "2026-12-25"],
    ["next week", "2026-12-21"],
    ["tue next week", "2026-12-22"],
    ["in two weeks", "2026-12-30"],
    ["end of the month", "2026-12-31"],
    ["next month", "2027-01-01"],
    ["20 Jan", "2027-01-20"],
    ["Jan 20th", "2027-01-20"],
    ["1 December", "2026-12-01"],
    ["20.1.", "2027-01-20"],
    ["20/1/2025", "2025-01-20"],
    ["2027-02-28", "2027-02-28"],
  ] as const)
    expect([text, readDay(text, now)]).toEqual([text, day]);
  for (const text of ["", "soon", "31 Feb", "2027-02-30", "in many days", "40.1."])
    expect([text, readDay(text, now)]).toEqual([text, undefined]);
});

test("a day is called as somebody says it", () => {
  const called = (day: string) => dayLabel(day, now);
  expect(
    ["2026-12-16", "2026-12-15", "2026-12-18", "2026-11-09", "2026-01-05"].map(called),
  ).toEqual(["Today", "Yesterday", "Friday", "9 Nov", "5 Jan 2026"]);
});
