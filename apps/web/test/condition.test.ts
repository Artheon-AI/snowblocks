import { expect, it } from "vitest";

import {
  conditionsOf,
  newFilter,
  operatorsOf,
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

it("starts a new record with what the filters name alone", () => {
  const all = [
    filter("is", ["a"], { field: "owner" }),
    filter("is", ["a", "b"], { field: "industry" }),
    filter("is_not", ["a"], { field: "source" }),
  ];
  expect(valuesOf(all)).toEqual({ owner: "a" });
});
