import { expect, it } from "vitest";

import { around, conditionOf, firstOf, operatorsOf } from "../src/features/records/table/condition";
import type { Field } from "../src/sync/records/types";

it("takes only what the instance can be asked", () => {
  const say = (type: Field["type"], is: "is" | "contains" | "in_last" | "empty", text: string) => {
    const read = conditionOf("one", type, is, text);
    return read && ("problem" in read ? "problem" : read.condition.value);
  };
  expect(say("text", "contains", " Oslo ")).toBe("Oslo");
  // Nothing is there yet, which is no mistake.
  expect(say("text", "contains", "  ")).toBeUndefined();
  expect(say("text", "contains", "x".repeat(201))).toBe("problem");
  expect(say("number", "is", "12,000")).toBe(12_000);
  expect(say("number", "is", "many")).toBe("problem");
  expect(["30", "0", "1.5", "36501"].map((days) => say("moment", "in_last", days))).toEqual([
    ...[30, "problem", "problem", "problem"],
  ]);
  expect(conditionOf("one", "text", "empty", "left over")).toEqual({
    condition: { field: "one", is: "empty" },
  });
});

it("knows how a field can be asked about, also one inside another", () => {
  const field = (name: string, more: object) =>
    ({ field: name, name, needed: false, made: false, type: "text", ...more }) as unknown as Field;
  const fields = [
    field("created_at", { operators: ["before", "after", "in_last"] }),
    field("companies", {
      operators: ["is"],
      parts: [field("job_title", { operators: ["contains"] })],
    }),
  ];
  expect(operatorsOf(fields, "job_title")).toEqual(["contains"]);
  expect(operatorsOf(fields, "name")).toContain("contains");
  expect(operatorsOf(fields, "gone")).toEqual([]);
  expect(firstOf(operatorsOf(fields, "created_at"))).toBe("in_last");
});

it("reads as a sentence", () => {
  expect(around("in_last", "1")).toEqual(["in the last", "day"]);
  expect(around("more_than_ago", "30")).toEqual(["more than", "days ago"]);
});
