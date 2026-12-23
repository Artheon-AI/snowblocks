import { expect, it } from "vitest";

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
