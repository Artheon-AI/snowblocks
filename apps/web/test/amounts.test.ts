import { expect, it } from "vitest";

import {
  readAmount,
  readMoney,
  sayMoney,
  sayShort,
  totalOf,
  typeMoney,
  type Money,
} from "@/lib/amounts";
import examples from "../../../crates/actions/src/amount/examples.json";

it.each(examples.read)("reads $typed", ({ typed, means, refused }) => {
  expect(readMoney(typed)).toEqual(means ?? refused);
});

it.each(examples.said as { value: Money; total: string; long: string; short: string }[])(
  "says $long, and reads it again",
  ({ value, total, long, short }) => {
    expect(totalOf(value)).toBe(total);
    expect(sayMoney(value)).toBe(long);
    expect(sayShort(total, value.currency)).toBe(short);
    // What stands in a cell while somebody types is the exact value.
    expect(readMoney(typeMoney(value))).toEqual(value);
  },
);

it("takes one amount by itself for a filter", () => {
  expect(readAmount("€18.5k")).toBe("18500");
  expect(readAmount("600 a month")).toBeUndefined();
  expect(readAmount("many")).toBeUndefined();
});
