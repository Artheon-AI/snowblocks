import { expect, it } from "vitest";

import { address, isAddress } from "@/features/blocks/block-fields";

// Browsers read some addresses that the instance refuses. It has to be said before the form is gone.
it("accepts an address only if the instance would", () => {
  for (const typed of ["not an address", "crm example.com", "crm%20.example", "https://"])
    expect(isAddress(address(typed)), typed).toBe(false);
  for (const typed of [
    "crm.example/my deals",
    "crm.example:8443",
    "m\u00fcller.example",
    "[::1]:80",
  ])
    expect(isAddress(address(typed)), typed).toBe(true);
});
