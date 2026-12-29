import { expect, it } from "vitest";

import {
  conditionsOf,
  daysAsked,
  newFilter,
  operatorsOf,
  periodsOf,
  valuesOf,
  waysOf,
  type Filter,
} from "../src/features/records/table/condition";
import type { Column, Field } from "../src/sync/records/types";

const about = (type: string, more: object = {}) =>
  ({ asks: "one", is: { type }, ...more }) as unknown as Column;
const filter = (is: Filter["is"], value: Filter["value"], more: Partial<Filter> = {}): Filter => ({
  ...{ id: "1", field: "one", is, value },
  ...more,
});

it("asks the instance only for what is finished", () => {
  const asked = (type: string, ...all: Filter[]) => conditionsOf(all, () => about(type));
  expect(asked("text", filter("contains", " Oslo "))).toEqual([
    { field: "one", is: "contains", value: "Oslo" },
  ]);
  expect(asked("text", filter("contains", "  "), filter("contains", ""))).toEqual([]);
  expect(asked("choice", filter("is", []))).toEqual([]);
  expect(asked("choice", filter("is", ["a"]), filter("is_not", ["a", "b"]))).toEqual([
    { field: "one", is: "is", value: "a" },
    { field: "one", is: "is_not", value: ["a", "b"] },
  ]);
  expect(asked("number", filter("more_than", "12,000"))).toEqual([
    { field: "one", is: "more_than", value: 12_000 },
  ]);
  expect(asked("number", filter("more_than", "many"))).toEqual([]);
  // What was typed before is not asked for, and nobody can want nothing or something else.
  expect(asked("text", filter("empty", "left over", { orEmpty: true }))).toEqual([
    { field: "one", is: "empty" },
  ]);
  expect(asked("choice", filter("is", ["a"], { orEmpty: true }))).toEqual([
    { field: "one", is: "is", value: "a", or_empty: true },
  ]);
  // The field is gone since.
  expect(conditionsOf([filter("contains", "Oslo")], () => undefined)).toEqual([]);
});

it("knows how a field can be asked about, also one inside another", () => {
  const field = (name: string, more: object) =>
    ({ field: name, name, needed: false, made: false, type: "text", ...more }) as unknown as Field;
  const fields = [
    field("companies", {
      operators: ["is"],
      parts: [field("job_title", { operators: ["contains"] })],
    }),
  ];
  expect(operatorsOf(fields, "job_title")).toEqual(["contains"]);
  expect(operatorsOf(fields, "name")).toContain("contains");
  expect(operatorsOf(fields, "gone")).toEqual([]);
});

it("offers more ways for a day than there are words", () => {
  const all: Filter["is"][] = ["before", "after", "in_last", "more_than_ago", "during", "empty"];
  const [column, today] = [about("moment", { made: true }), "2026-12-16"];
  const start = newFilter(column, all);
  expect([start.is, start.value]).toEqual(["more_than_ago", 30]);
  const ways = waysOf(column, all, { ...start, value: 60 }, today);
  // So many days stay when only the way changes.
  expect(ways.map(({ is, value }) => [is, value])).toEqual([
    ["more_than_ago", 60],
    ["in_last", 60],
    ["during", "this month"],
    ["before", today],
    ["after", today],
    ["empty", ""],
  ]);
});

it("offers days ahead only where there can be some", () => {
  const all: Filter["is"][] = ["in_last", "during", "empty"];
  const start = filter("during", "this month");
  const names = (operators: Filter["is"][]) =>
    waysOf(about("date"), operators, start, "2026-12-16").map(({ name }) => name);
  expect(names(all)).toEqual(["in the last …", "in a period", "is empty"]);
  expect(periodsOf(all)).toEqual([
    ...["today", "this week", "last week", "this month", "last month"],
    ...["this quarter", "last quarter", "this year", "last year"],
  ]);
  const ahead: Filter["is"][] = [...all, "in_next"];
  expect(names(ahead)).toEqual(["in the last …", "in the next …", "in a period", "is empty"]);
  for (const period of ["tomorrow", "next week", "next month", "next quarter"])
    expect(periodsOf(ahead)).toContain(period);
});

// The server has the same ones in a test in `query/statement.rs`.
it("says the days of a period at the turn of a month, a quarter and a year", () => {
  for (const [now, period, first, last] of [
    ["2026-12-31", "today", "Thursday 31 December 2026"],
    ["2026-12-31", "tomorrow", "Friday 1 January 2027"],
    ["2026-12-31", "this week", "Monday 28 December 2026", "Sunday 3 January 2027"],
    ["2026-12-31", "next week", "Monday 4 January 2027", "Sunday 10 January 2027"],
    ["2026-12-31", "next month", "Friday 1 January 2027", "Sunday 31 January 2027"],
    ["2026-12-31", "this quarter", "Thursday 1 October 2026", "Thursday 31 December 2026"],
    ["2026-12-31", "next quarter", "Friday 1 January 2027", "Wednesday 31 March 2027"],
    ["2027-01-01", "last week", "Monday 21 December 2026", "Sunday 27 December 2026"],
    ["2027-01-01", "last month", "Tuesday 1 December 2026", "Thursday 31 December 2026"],
    ["2027-01-01", "last quarter", "Thursday 1 October 2026", "Thursday 31 December 2026"],
    ["2027-01-01", "last year", "Thursday 1 January 2026", "Thursday 31 December 2026"],
    ["2027-01-01", "this year", "Friday 1 January 2027", "Friday 31 December 2027"],
    ["2028-01-31", "next month", "Tuesday 1 February 2028", "Tuesday 29 February 2028"],
    ["2028-02-29", "next month", "Wednesday 1 March 2028", "Friday 31 March 2028"],
    ["2027-06-30", "this quarter", "Thursday 1 April 2027", "Wednesday 30 June 2027"],
    ["2027-06-30", "next quarter", "Thursday 1 July 2027", "Thursday 30 September 2027"],
  ] as const) {
    const said = last ? `${first} to ${last}` : first;
    expect([now, period, daysAsked(filter("during", period), now)]).toEqual([now, period, said]);
  }
  const days = (is: Filter["is"], value: Filter["value"]) =>
    daysAsked(filter(is, value), "2026-12-31");
  expect(days("in_next", 90)).toBe("Thursday 31 December 2026 to Wednesday 31 March 2027");
  expect(days("in_last", 30)).toBe("Tuesday 1 December 2026 to Thursday 31 December 2026");
  expect(days("more_than_ago", 30)).toBe("");
});

it("starts a new record with what the filters name alone", () => {
  const all = [
    filter("is", ["a"], { field: "owner" }),
    filter("is", ["a", "b"], { field: "industry" }),
    filter("is_not", ["a"], { field: "source" }),
  ];
  expect(valuesOf(all)).toEqual({ owner: "a" });
});
