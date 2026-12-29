import { expect, it } from "vitest";

import {
  readAmount,
  readMoney,
  sayMoney,
  sayShort,
  sayWhole,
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

it("writes one month as one", () => {
  const value = { monthly: "600", months: 1, currency: "EUR" };
  expect(typeMoney(value)).toBe("€600/month for 1 month");
  expect(readMoney(typeMoney(value))).toEqual(value);
});

it("takes one amount by itself for a filter", () => {
  expect(readAmount("€18.5k")).toBe("18500");
  expect(readAmount("600 a month")).toBeUndefined();
  expect(readAmount("many")).toBeUndefined();
});

it("says a sum in whole units, rounded and not cut off", () => {
  expect(sayWhole("72681.50", "EUR")).toBe("€72,682");
  expect(sayWhole("72681.49", "EUR")).toBe("€72,681");
  expect(sayWhole("0", "EUR")).toBe("€0");
});
