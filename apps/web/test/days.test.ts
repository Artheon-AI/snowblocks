import { expect, test } from "vitest";

import examples from "../../../crates/actions/src/record/days.json";
import { dayIn, dayLabel, readDay } from "../src/lib/days";

test("weekdays in the app, terminal and tools agree", () => {
  for (const row of examples) {
    if (row.at) expect(dayIn(new Date(row.at), row.zone)).toBe(row.today);
    for (const [text, day] of Object.entries(row.examples))
      expect(readDay(text, row.today), text).toBe(day ?? undefined);
  }
});

// A Wednesday.
const now = "2026-12-16";

test("a day is read however somebody writes it", () => {
  for (const [text, day] of [
    ["today", "2026-12-16"],
    ["tmr", "2026-12-17"],
    ["Friday", "2026-12-18"],
    ["wed", "2026-12-23"],
    ["next Friday", "2026-12-25"],
    ["this Friday", "2026-12-18"],
    ["this Sunday", "2026-12-20"],
    ["this Wednesday", "2026-12-16"],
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

test("a day is the last one of its name where none lies ahead", () => {
  for (const [text, day] of [
    ["Friday", "2026-12-11"],
    ["this Monday", "2026-12-14"],
    ["this Friday", undefined],
    ["wed", "2026-12-09"],
    ["1 Nov", "2026-11-01"],
    ["20 Jan", "2026-01-20"],
    ["16 Dec", "2026-12-16"],
    ["20/1/2027", "2027-01-20"],
    ["yesterday", "2026-12-15"],
  ] as const)
    expect([text, readDay(text, now, true)]).toEqual([text, day]);
});

test("a week goes from Monday to Sunday", () => {
  for (const [text, now, day] of [
    // A Sunday, and the Monday after it.
    ["next week", "2026-12-27", "2026-12-28"],
    ["next Monday", "2026-12-27", "2026-12-28"],
    ["next week", "2026-12-28", "2027-01-04"],
    ["Sunday", "2026-12-28", "2027-01-03"],
    ["next Sunday", "2026-12-28", "2027-01-10"],
  ] as const)
    expect([text, readDay(text, now)]).toEqual([text, day]);
});

test("a day is called as somebody says it", () => {
  const called = (day: string) => dayLabel(day, now);
  expect(
    ["2026-12-16", "2026-12-15", "2026-12-18", "2026-11-09", "2026-01-05"].map(called),
  ).toEqual(["Today", "Yesterday", "Friday", "9 Nov", "5 Jan 2026"]);
});

test("a day begins where the workspace is", () => {
  const at = new Date("2026-12-31T23:30:00Z");
  expect(dayIn(at, "Europe/Prague")).toBe("2027-01-01");
  expect(dayIn(at, "America/New_York")).toBe("2026-12-31");
});
