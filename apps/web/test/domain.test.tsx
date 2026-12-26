import { createSnowblocksClient } from "@snowblocks/api-client";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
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
let addresses: (Omit<Addresses, "reach"> & Partial<Addresses>) | undefined;
let copied: string | undefined;
/** What the instance says to a change. Nobody hears it if there is none. */
let answers: Record<string, () => Response | Promise<Response>> = {};
const json = { headers: { "content-type": "application/json" } };
const says = (status: number, error?: string) =>
  new Response(error ? JSON.stringify({ error }) : null, { status, ...json });

const client = createSnowblocksClient("http://127.0.0.1:4123", {
  fetch: async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/address")
      return new Response(JSON.stringify({ reach: "internet", ...addresses }), json);
    const answer = answers[pathname];
    if (!answer) throw new TypeError("Nobody answers");
    return answer();
  },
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
  answers = { "/api/address/check": () => says(204) };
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

it.each([
  ["https://aspen.tail1a2b.ts.net", "Only devices in your Tailscale network"],
  ["https://aspen.tail1a2b.ts.net:8443", "Only devices in your Tailscale network"],
  ["https://192.168.1.20", "Only devices in your network"],
  ["https://aspen.local", "Only devices in your network"],
])("says who can open %s, which is in a private network", async (address, note) => {
  addresses = { address, domain: null, reach: "network" };
  settings(false);
  await screen.findByText(note);
  cleanup();
  const user = show(<Globe admin={false} />);
  await user.click(await screen.findByRole("button", { name: /^Address: / }));
  await screen.findByText(note);
  expect(screen.queryByText("Your domain")).toBeNull();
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

it("offers no domain in the globe where the operator chose a name", async () => {
  addresses = { address: "https://blocks.example.com", domain: null };
  const user = show(<Globe admin />);
  await user.click(await screen.findByRole("button", { name: "Address: blocks.example.com" }));
  await screen.findByRole("menuitem", { name: "Copy blocks.example.com" });
  expect(screen.queryByRole("menuitem", { name: /domain|settings/ })).toBeNull();
});

/** From the empty form to the moment when the instance is asked to use the domain. */
async function bring() {
  vi.stubGlobal("fetch", () => Promise.resolve(new Response('{"proof":"0123"}')));
  const user = settings(true);
  await user.type(await screen.findByRole("textbox"), "crm.example.com{Enter}");
  const title = await screen.findByRole("heading", {
    name: "Point crm.example.com to your server",
  });
  // The field is gone, so the keyboard goes on at what came in its place.
  await waitFor(() => expect(document.activeElement).toBe(title));
  await user.click(screen.getByRole("button", { name: "Use this domain" }));
  return user;
}

it("says so and stops when nobody knows whether the domain was saved", async () => {
  await bring();
  await screen.findByText("Could not confirm that this domain is used. Try again.");
  expect(screen.queryByText("Looking for the record")).toBeNull();
});

it("says what the instance refused, as a refusal", async () => {
  answers["/api/address/domain"] = () => says(429, "busy");
  await bring();
  await screen.findByText(/^Snowblocks is busy, so nothing was changed/);
});

it("shows a domain that was saved although someone cancelled meanwhile", async () => {
  let resolve: (answer: Response) => void = nothing;
  const asked = vi.fn(() => new Promise<Response>((done) => (resolve = done)));
  answers["/api/address/domain"] = asked;
  const user = await bring();
  await waitFor(() => expect(asked).toHaveBeenCalled());
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await screen.findByRole("textbox");
  addresses = { address: "https://203.0.113.24", domain: "crm.example.com" };
  resolve(says(204));
  await screen.findByRole("link", { name: "Continue at crm.example.com" });
});

it("removes the domain on screen, says why not, and hands on the keyboard", async () => {
  addresses = { address: "https://203.0.113.24", domain: "crm.example.com" };
  answers["/api/address/domain/remove"] = () => says(409, "domain_changed");
  /** Something else on the page that the instance answered with an address in it. */
  const links = vi.fn(() => Promise.resolve(addresses));
  function Links() {
    useQuery({ queryKey: ["links"], queryFn: links });
    return null;
  }
  const user = show(
    <>
      <Links />
      <AddressSettings {...{ client, actor }} admin signedOut={nothing} recheck={nothing} />
    </>,
  );
  const remove = async () => {
    await user.click(await screen.findByRole("button", { name: /^More for/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Remove" }));
  };
  await remove();
  await screen.findByText("Someone set another domain meanwhile, so nothing was removed.");
  delete answers["/api/address/domain/remove"];
  await remove();
  await screen.findByText("Could not confirm that the domain was removed. Try again.");
  answers["/api/address/domain/remove"] = () => {
    addresses = { address: "https://203.0.113.24", domain: null };
    return says(204);
  };
  links.mockClear();
  await remove();
  await screen.findByRole("textbox", { name: "Use your own domain" });
  await waitFor(() => expect(links).toHaveBeenCalled());
  expect(screen.queryByRole("alert")).toBeNull();
  const heading = screen.getByRole("heading", { name: "Address" });
  await waitFor(() => expect(document.activeElement).toBe(heading));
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
