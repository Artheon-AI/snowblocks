import { expect, test } from "vitest";

import { callTo, mailTo } from "../src/lib/links";

test("a number and an address lead to whom they are for", () => {
  // The 0 in brackets is only for a call inside of the country.
  expect(callTo("+44 (0)20 7946 0000")).toBe("tel:+442079460000");
  expect(callTo("(020) 7946 0000")).toBe("tel:02079460000");
  expect(mailTo("ada+crm@example.com")).toBe("mailto:ada+crm@example.com");
  // This one is no question of its own behind the address.
  expect(mailTo("who?cc=eve@example.com")).toBe("mailto:who%3Fcc%3Deve@example.com");
});
