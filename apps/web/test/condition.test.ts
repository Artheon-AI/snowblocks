import { expect, it } from "vitest";

import {
  conditionsOf,
  daysAsked,
  isBlank,
  about as elsewhere,
  newFilter,
  operatorsOf,
  valuesOf,
  waysOf,
  whyNot,
  type Filter,
} from "../src/features/records/table/condition";
import { readDays } from "../src/features/records/table/typed-days";
import { missingIn } from "../src/sync/records/missing";
import type { Column, Field } from "../src/sync/records/types";

const about = (type: string, more: object = {}) =>
  ({ asks: "one", is: { type, currencies: ["EUR"] }, ...more }) as unknown as Column;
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
  expect(asked("money", filter("more_than", "€12.5k"), filter("less_than", "1.250,50"))).toEqual([
    { field: "one", is: "more_than", value: "12500" },
    { field: "one", is: "less_than", value: "1250.50" },
  ]);
  // What was typed before is not asked for, and nobody can want nothing or something else.
  expect(asked("text", filter("empty", "left over", { orEmpty: true }))).toEqual([
    { field: "one", is: "empty" },
  ]);
  expect(asked("choice", filter("is", ["a"], { orEmpty: true }))).toEqual([
    { field: "one", is: "is", value: "a", or_empty: true },
  ]);
});

it("never leaves out a condition that asks for something, and says what is not there", () => {
  const fields = [
    { field: "one", type: "money", currencies: ["EUR"] },
    { field: "companies", parts: [{ field: "companies.job_title" }] },
  ] as unknown as Field[];
  const missing = (one: Filter, isKnown = true) => {
    const where = conditionsOf([one], () => (isKnown ? about("money") : undefined));
    expect(where).toHaveLength(1);
    return missingIn({ kind: "deal", any: where }, fields).map(({ what }) => what);
  };
  expect(missing(filter("more_than", "5,000"))).toEqual([]);
  expect(missing(filter("more_than", "0"))).toEqual([]);
  for (const is of ["contains", "empty"] as const)
    expect(missing(filter(is, "Oslo", { field: "own.gone" }), false)).toEqual(["field"]);
  // The workspace counts in another currency since.
  expect(missing(filter("more_than", "$5,000"))).toEqual(["amount"]);
  // A view asks for what means won, and no option does.
  expect(missing(filter("is", [], { isOfView: true }))).toEqual(["option"]);
  expect(missing(filter("filled", "", { field: "name" }), false)).toEqual([]);
  expect(missing(filter("filled", "", { field: "companies.job_title" }), false)).toEqual([]);
  // Nobody knows the fields yet, and the server refuses what it does not have.
  const where = conditionsOf([filter("is", ["a"], { field: "own.gone" })], () => undefined);
  expect(missingIn({ kind: "deal", where }, undefined)).toEqual([]);
});

it("says why an amount cannot be compared", () => {
  const money = { type: "money", currencies: ["EUR", "USD"] } as const;
  const why = (typed: string) => whyNot({ ...money, currencies: [...money.currencies] }, typed);
  expect(why("5,000")).toBeUndefined();
  expect(why("€5k")).toBeUndefined();
  expect(why("$5,000")).toBe("Values are compared in EUR.");
  expect(why("5,000 CHF")).toBe("Values are compared in EUR.");
  expect(why("600 a month")).toBe("Write one amount, such as 7,200.");
  expect(why("many")).toBe("Not an amount.");
  expect(whyNot({ type: "days" }, "many")).toBe("This is not a number.");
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

it("keeps the value in another way to ask where that makes sense", () => {
  const all: Filter["is"][] = [
    ...(["before", "after", "in_last", "more_than_ago", "more_than_away"] as const),
    ...(["during", "empty", "filled"] as const),
  ];
  const ways = (now: Filter) => waysOf(all, now).map(({ is, to }) => [is, to.value]);
  expect(ways(filter("in_last", 60))).toEqual([
    ...[
      ["during", ""],
      ["in_last", 60],
      ["more_than_ago", 60],
    ],
    ...[
      ["before", ""],
      ["after", ""],
      ["empty", ""],
      ["filled", ""],
    ],
  ]);
  // Nobody asks for days far ahead in the list, but whoever typed it finds it there.
  expect(ways(filter("more_than_away", 45))).toContainEqual(["more_than_away", 45]);
  const chosen = waysOf(["is", "is_not", "empty"], filter("empty", ""));
  expect(chosen.map(({ to }) => to.value)).toEqual([[], [], ""]);
  // Each of these needs its value before it asks for something.
  expect(isBlank(newFilter(about("moment"), all))).toBe(true);
  expect(isBlank(filter("contains", "  "))).toBe(true);
  expect(isBlank(filter("filled", ""))).toBe(false);
});

it("asks another field the same only where that makes sense there", () => {
  const [past, ahead]: Filter["is"][][] = [["during"], ["during", "in_next"]];
  const other = (type: string, more: object = {}) => ({ ...about(type, more), asks: "two" });
  const now = filter("during", "next month");
  expect(elsewhere(now, [about("date"), ahead!], [other("date"), ahead!])).toEqual({
    ...now,
    field: "two",
  });
  expect(elsewhere(now, [about("date"), ahead!], [other("date"), past!])).toMatchObject({
    ...{ id: "1", field: "two", value: "" },
  });
  const [one, is] = [filter("is", ["a"]), ["is"] as Filter["is"][]];
  const link = { is: { type: "link", kind: "company" } };
  const contact = { is: { type: "link", kind: "contact" } };
  expect(elsewhere(one, [about("link", link), is], [other("link", link), is]).value).toEqual(["a"]);
  for (const [from, to] of [
    [about("link", link), other("link", contact)],
    [about("choice"), other("choice")],
  ] as const)
    expect(elsewhere(one, [from, is], [to, is]).value).toEqual([]);
});

const behind: Filter["is"][] = ["before", "after", "in_last", "more_than_ago", "during"];
const either: Filter["is"][] = [...behind, "in_next", "more_than_away"];
it("reads days as somebody says them", () => {
  // A Wednesday.
  const read = (operators: Filter["is"][], text: string) =>
    readDays(operators, text, "2026-12-16").map(({ is, value, orEmpty }) =>
      `${is} ${String(value)}${orEmpty ? " or empty" : ""}`.trim(),
    );
  for (const [text, ...said] of [
    ["next q", "during next quarter"],
    ["tomorrow", "during tomorrow"],
    ["tmr", "during tomorrow"],
    ["until tmr", "before 2026-12-18"],
    ["month", "during this month", "during next month", "during last month"],
    ["next year", "during next year"],
    ["last month or empty", "during last month or empty"],
    ["45", "in_next 45", "in_last 45", "more_than_ago 45"],
    ["in two weeks", "in_next 14"],
    ["last 3 months", "in_last 90"],
    ["30 days ago", "more_than_ago 30"],
    ["no move for 30 days", "more_than_ago 30"],
    ["more than 30 days away", "more_than_away 30"],
    ["before 20 january", "before 2027-01-20"],
    ["after next month", "after 2027-01-31"],
    // These name a day that counts too.
    ["since 1 dec", "after 2026-11-30"],
    ["until 20 jan", "before 2027-01-21"],
    ["by 20 jan", "before 2027-01-21"],
    ["until next month", "before 2027-02-01", "before 2027-01-01"],
    ["20 jan", "before 2027-01-20", "after 2027-01-20"],
    ["20 j"],
    ["empty", "empty"],
    ["filled in", "filled"],
    ["soon"],
    ["99999"],
  ] as const)
    expect([text, ...read(either, text)]).toEqual([text, ...said]);
  // Nothing was added on a day that is still to come, and a day without its year is the last one.
  for (const [text, ...said] of [
    ["45", "more_than_ago 45", "in_last 45"],
    ["next q"],
    ["tomorrow"],
    // The server does not know the short word.
    ["tmr"],
    ["before tmr", "before 2026-12-17"],
    ["yesterday", "before 2026-12-15", "after 2026-12-15"],
    ["more than 30 days away"],
    ["since 1 nov", "after 2026-10-31"],
    ["before 20 jan", "before 2026-01-20"],
  ] as const)
    expect([text, ...read(behind, text)]).toEqual([text, ...said]);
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
    filter("is", true, { field: "own.strategic" }),
    // One where nobody said anything is among these too.
    filter("is", false, { field: "own.partner" }),
  ];
  expect(valuesOf(all)).toEqual({ owner: "a", "own.strategic": "true" });
});
