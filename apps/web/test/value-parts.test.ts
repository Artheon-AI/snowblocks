import { expect, it } from "vitest";

import { partsIn, readParts, textIn, worthAt, type ValueParts } from "@/lib/value-parts";
import examples from "../../../crates/actions/src/amount/examples.json";
import type { Money } from "@/lib/amounts";

const none = { once: "", monthly: "", months: "12", currency: "EUR" };
const read = (parts: Partial<ValueParts>) => readParts({ ...none, ...parts });

it.each(examples.read)("reads $typed in the first field as in a cell", (example) => {
  const { typed, means, refused } = example as { typed: string; means?: Money; refused?: string };
  const found = read({ once: typed });
  if (typed.trim() && refused) expect(found).toEqual({ wrong: "once", why: refused });
  else if (means) expect(found).toEqual({ value: { currency: "EUR", ...means } });
});

it("puts each part of a value in its field, and says the same again", () => {
  const text = "£1,200 + 450/month for 24 months";
  const parts = partsIn(text, ["EUR", "GBP"]);
  expect(parts).toEqual({ once: "1,200", monthly: "450", months: "24", currency: "GBP" });
  expect(textIn(parts)).toBe(text);
  expect(partsIn("", ["EUR"])).toEqual(none);
  expect(textIn(none)).toBe("");
  // One that is exact is not rounded by looking at it.
  expect(textIn(partsIn("€833.333333/month for 12 months", ["EUR"]))).toBe(
    "€833.333333/month for 12 months",
  );
});

it("reads what is paid each month, and for how long", () => {
  const each = (monthly: string, months: string) => ({
    value: { monthly, months: Number(months), currency: "EUR" },
  });
  expect(read({ monthly: "600", months: "24" })).toEqual(each("600", "24"));
  expect(read({ monthly: "7,200 a year", months: "24" })).toEqual(each("600", "24"));
  expect(read({ once: "600 a month", months: "24" })).toEqual(each("600", "24"));
  expect(read({ once: "600 a month for 6 months", months: "24" })).toEqual(each("600", "6"));
  expect(read({ monthly: "600", months: "2 years" })).toEqual(each("600", "24"));
  expect(read({ monthly: "600", months: "" })).toEqual(each("600", "12"));
  expect(read({ once: "$5" })).toEqual({ value: { once: "5", currency: "USD" } });
});

it("says which field cannot be read, and keeps what stands there", () => {
  expect(read({ once: "0,125" })).toEqual({ wrong: "once", why: "not_an_amount" });
  expect(read({ monthly: "many" })).toEqual({ wrong: "monthly", why: "not_an_amount" });
  expect(read({ monthly: "5", months: "241" })).toEqual({ wrong: "months", why: "months" });
  expect(read({ monthly: "5", months: "0" })).toEqual({ wrong: "months", why: "months" });
  // An amount each month in any of the fields needs to know for how many.
  for (const months of ["many", "0", "241"]) {
    for (const part of ["once", "monthly"])
      for (const typed of ["600 a month", "7,200 a year", "1,500 + 600/month"])
        expect(read({ [part]: typed, months })).toEqual({ wrong: "months", why: "months" });
    expect(read({ once: "600 a month for 6 months", months })).toEqual({
      value: { monthly: "600", months: 6, currency: "EUR" },
    });
  }
  expect(read({ once: "600 a month", monthly: "5" })).toEqual({
    ...{ wrong: "monthly", why: "not_an_amount" },
  });
  expect(read({ monthly: "0", months: "24" })).toEqual({ value: { once: "0", currency: "EUR" } });
  // Without a monthly amount nobody sees for how many months it would be.
  expect(read({ once: "5", months: "many" })).toEqual({ value: { once: "5", currency: "EUR" } });
  expect(textIn({ ...none, once: "many", monthly: "5" })).toBe("EUR many + 5/month for 12 months");
  expect(partsIn("many", ["EUR"])).toEqual({ ...none, once: "many" });
});

it("works out what an amount is worth, to the cent", () => {
  expect(worthAt({ once: "1200", monthly: "450", months: 12 }, "1.15")).toBe("7590.00");
  expect(worthAt({ once: "0.01" }, "0.5")).toBe("0.01");
  expect(worthAt({ once: "3" }, "2")).toBe("6.00");
  expect(worthAt({ once: "100" }, "0.039874")).toBe("3.99");
});
