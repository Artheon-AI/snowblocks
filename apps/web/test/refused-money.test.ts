import { expect, it } from "vitest";

import { invalid } from "../src/features/records/refused";

it("says in words why an amount is not taken", () => {
  const why = (text: string) => invalid({ type: "money", currencies: ["EUR"] }, text);
  expect(why("a lot")).toBe("Not an amount.");
  expect(why("0,125")).toBe("Not an amount.");
  expect(why("1,000,000,000,000")).toBe("€999,999,999,999.99 is the most.");
  expect(why("600 a month for 241 months")).toBe("It can be for 1 to 240 months.");
  expect(why("$5")).toBe("This workspace has amounts in EUR.");
});
