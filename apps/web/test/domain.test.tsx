import { createSnowblocksClient } from "@snowblocks/api-client";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { AddressMenu } from "@/features/address/address-menu";
import { AddressSettings } from "@/features/address/address-settings";
import { domainIn, recordName } from "@/features/address/domain";
import { useAddresses, type Addresses } from "@/features/address/queries";
import { newCache } from "@/lib/query-cache";
import { wide } from "./viewport";

const actor = {
  instance_id: "156c4f4a-53d7-4601-8702-c82cee7818ba",
  account_id: "fbcc382d-6a48-437e-83c0-f320faf88b44",
};
let addresses: Addresses | undefined;
let copied: string | undefined;

const client = createSnowblocksClient("http://127.0.0.1:4123", {
  fetch: async (request) =>
    request.url.endsWith("/api/address/check")
      ? new Response(null, { status: 204 })
      : addresses
        ? new Response(JSON.stringify(addresses), {
            headers: { "content-type": "application/json" },
          })
        : new Response("{}", { status: 503 }),
});
const nothing = () => {};
const manage = vi.fn();

function Globe({ admin }: { admin: boolean }) {
  const known = useAddresses(client, actor, nothing);
  return <AddressMenu addresses={known} manage={admin ? manage : undefined} className="" />;
}
function show(content: React.ReactNode) {
  render(<QueryClientProvider client={newCache()}>{content}</QueryClientProvider>);
  const user = userEvent.setup();
  vi.spyOn(navigator.clipboard, "writeText").mockImplementation((text) => {
    copied = text;
    return Promise.resolve();
  });
  return user;
}
const settings = (admin: boolean) =>
  show(<AddressSettings {...{ client, actor, admin }} signedOut={nothing} recheck={nothing} />);

beforeEach(() => {
  addresses = { address: "https://203.0.113.24", domain: null };
  copied = undefined;
  wide(1024);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("shows and copies the domain first, and still the address of the server", async () => {
  addresses = { address: "https://203.0.113.24", domain: "crm.example.com" };
  const user = show(<Globe admin={false} />);
  await user.click(await screen.findByRole("button", { name: "Address: crm.example.com" }));
  const items = await screen.findAllByRole("menuitem");
  expect(items.map((item) => item.getAttribute("aria-label"))).toEqual([
    "Copy crm.example.com",
    "Copy 203.0.113.24",
  ]);
  screen.getByText("Your domain");
  screen.getByText("Your server’s IP address");
  await user.click(items[1]!);
  await screen.findByText("Copied");
  expect(copied).toBe("https://203.0.113.24");
});

it("leads an administrator from the globe to their own domain", async () => {
  const user = show(<Globe admin />);
  await user.click(await screen.findByRole("button", { name: "Address: 203.0.113.24" }));
  await user.click(await screen.findByRole("menuitem", { name: "Use your own domain" }));
  expect(manage).toHaveBeenCalledOnce();
});

it("says that only this machine can open it, and offers nothing to copy", async () => {
  addresses = { address: null, domain: null };
  const user = show(<Globe admin />);
  await user.click(await screen.findByRole("button", { name: "Address: This machine" }));
  await screen.findByText("Only this machine can open it.");
  expect(screen.queryByRole("menuitem")).toBeNull();
});

it("shows a domain to everyone and lets only an administrator change it", async () => {
  addresses = { address: "https://203.0.113.24", domain: "crm.example.com" };
  settings(false);
  await screen.findByRole("button", { name: "Copy crm.example.com" });
  expect(screen.queryByRole("button", { name: "More for crm.example.com" })).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
  cleanup();
  settings(true);
  await screen.findByRole("button", { name: "More for crm.example.com" });
});

it("offers no domain where no IP address could take its record", async () => {
  for (const address of ["https://blocks.example.com", null]) {
    addresses = { address, domain: null };
    settings(true);
    await screen.findByText(address ? "Your domain" : "This machine");
    expect(screen.queryByRole("textbox")).toBeNull();
    cleanup();
  }
});

it("says after a while that the record is not there yet", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("No such name")));
  const user = settings(true);
  await user.type(await screen.findByRole("textbox"), "crm.example.com{Enter}");
  await user.click(await screen.findByRole("button", { name: "Use this domain" }));
  await screen.findByText("Looking for the record");
  await act(() => vi.advanceTimersByTimeAsync(20000));
  screen.getByText("Not found yet. A new record can take a while.");
});

it("reads a domain in whatever someone pasted", () => {
  for (const typed of ["crm.example.com", " https://CRM.example.com/start?x=1 "])
    expect(domainIn(typed)).toBe("crm.example.com");
  expect(domainIn("bücher.example")).toBe("xn--bcher-kva.example");
  expect(domainIn("not a domain")).toBeUndefined();
});

it("names the record as a domain provider does", () => {
  for (const [domain, name] of [
    ["example.com", "@"],
    ["crm.example.com", "crm"],
    ["crm.team.example.com", "crm.team"],
    ["example.co.uk", "@"],
    ["crm.example.co.uk", "crm"],
    ["crm.example.cz", "crm"],
  ])
    expect(recordName(domain!)).toBe(name);
});
