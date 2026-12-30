import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";

import { ValueFields } from "../src/features/records/edit-value";
import { copied, OWN } from "../src/features/records/table/clipboard";
import { partsIn } from "../src/lib/value-parts";

const currencies = ["EUR", "USD"];
function Form() {
  const [parts, change] = useState(() => partsIn("€5", currencies));
  return <ValueFields {...{ parts, change, currencies }} />;
}
const inputOf = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const parts = () => ["One-off", "Monthly", "Months"].map((name) => inputOf(name).value);

it("takes a value that was copied here with all its parts, and only a number from elsewhere", () => {
  render(<Form />);
  const text = "$1,500 + 600/month for 24 months";
  const data: Record<string, string> = copied({ type: "money", currencies }, text, "");
  const paste = (from: Record<string, string>) =>
    fireEvent.paste(inputOf("One-off"), {
      clipboardData: { getData: (type: string) => from[type] ?? "" },
    });
  // Between other text it is what every program gets.
  inputOf("One-off").setSelectionRange(1, 1);
  expect(paste(data)).toBe(true);
  inputOf("One-off").select();
  expect(paste({ "text/plain": data["text/plain"]! })).toBe(true);
  expect(paste({ [OWN]: JSON.stringify({ type: "text", text: "Oslo" }) })).toBe(true);
  expect(parts()).toEqual(["5", "", "12"]);
  expect(paste(data)).toBe(false);
  expect(parts()).toEqual(["1,500", "600", "24"]);
  expect(screen.getByLabelText("Currency").textContent).toContain("USD");
});
