import { expect, it } from "vitest";

import { address } from "@/components/station/block-form";
import { onlyThisComputer } from "@/lib/address";

it.each([
  ["http://127.0.0.1:5173", true],
  ["http://localhost:5173", true],
  ["http://[::1]:3001", true],
  ["https://north.localhost:8443", true],
  ["https://north.example.test", false],
  ["https://localhost.example.test", false],
  ["https://192.168.1.20", false],
])("knows whether %s stays on this computer", (address, local) => {
  expect(onlyThisComputer(address)).toBe(local);
});

it.each([
  [" crm.example ", "https://crm.example"],
  ["crm.example:8443/deals", "https://crm.example:8443/deals"],
  ["localhost:3000", "https://localhost:3000"],
  ["127.0.0.1:3000", "https://127.0.0.1:3000"],
  // The instance refuses these, and the person sees what they typed.
  ["javascript:0", "javascript:0"],
  ["JavaScript:0/crm.example", "JavaScript:0/crm.example"],
  ["file:1", "file:1"],
  ["data:1", "data:1"],
  ["tel:123", "tel:123"],
  ["http://crm.example", "http://crm.example"],
  ["", ""],
])("reads the typed address %s as %s", (typed, sent) => {
  expect(address(typed)).toBe(sent);
});
