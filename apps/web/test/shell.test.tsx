import { createSnowblocksClient } from "@snowblocks/api-client";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it } from "vitest";

import { SnowblocksApp } from "@/app";

const address = "http://127.0.0.1:4123";
const instance_id = "156c4f4a-53d7-4601-8702-c82cee7818ba";
const alex = { account_id: "fbcc382d-6a48-437e-83c0-f320faf88b44", username: "alex" };
const north = {
  workspace_id: "4bd46cf4-2d3c-4a8f-9c0b-3d3f0f6d7a11",
  membership_id: "0c7f7d0e-6f0f-4f43-8a52-5f0a7cbb1f02",
  name: "North",
  role: "owner",
};
const south = {
  workspace_id: "31108e43-d4aa-4ba6-ab61-9c76638ac3f9",
  membership_id: "e2b7d0a4-53d7-4601-8702-c82cee7818ba",
  name: "South",
  role: "editor",
};
const crm = {
  block_id: "9f1b7c52-6a0e-4a67-8f0d-6f3f3d1c2b03",
  version: 1,
  name: "CRM",
  destination: "https://crm.example/",
  paint: "blue",
  glyph: null,
};

let signedIn: boolean;
let role: string;
let blocks: object[];
let members: object[];
/** What the instance says to someone who logs out, if it answers. */
let revoke: (() => Promise<Response>) | undefined;
let asked: string[];

function reply(body: unknown, status = 200) {
  const text = status === 204 ? null : JSON.stringify(body);
  return new Response(text, { status, headers: { "content-type": "application/json" } });
}
const instance: typeof fetch = async (input) => {
  const { pathname: path } = new URL(new Request(input).url);
  asked.push(path);
  if (path === "/api/health") return reply({ status: "ok" });
  if (path === "/api/readiness")
    return reply({
      status: signedIn ? "signed_in" : "claimed",
      instance_id,
      ...(signedIn && alex),
    });
  if (path === "/api/sessions")
    return reply([{ id: "here", device: "Chrome", current: true, created_at: null }]);
  if (path === "/api/sessions/revoke") {
    if (revoke) return revoke();
    signedIn = false;
    return reply(null, 204);
  }
  // Nothing changes while anyone waits for news.
  if (path.endsWith("/blocks/changes")) return new Promise(() => {});
  const mine = { ...north, role };
  if (path === "/api/workspaces") return reply({ can_create: false, workspaces: [mine, south] });
  for (const workspace of [mine, south]) {
    const at = `/api/workspaces/${workspace.workspace_id}`;
    if (path === `${at}/open`) return reply(workspace);
    if (path === `${at}/blocks`)
      return reply({
        ...{ position: 1, mark: "first", restored: false, blocks },
        layout: { version: 0, entries: [], changed: {} },
      });
    if (path === `${at}/members`) return reply(members);
    if (path === `${at}/invitations`) return reply({ invitations: [] });
  }
  return reply({ error: "forbidden" }, 403);
};

beforeEach(() => {
  signedIn = true;
  role = "owner";
  blocks = [];
  members = [{ membership_id: north.membership_id, username: "alex", role: "owner" }];
  revoke = undefined;
  asked = [];
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: { request: (_: string, __: object, run: (lock: object) => unknown) => run({}) },
  });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});

function open(page = "") {
  const apiClient = createSnowblocksClient(address, { fetch: instance });
  const initialPath = `/instances/${instance_id}/workspaces/${north.workspace_id}${page && `?page=${page}`}`;
  render(<SnowblocksApp {...{ apiClient, initialPath }} apiBaseUrl={address} />);
  return userEvent.setup();
}
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const item = (name: string | RegExp) => screen.findByRole("menuitem", { name });
const title = (name: string) => screen.findByRole("heading", { name });
const tile = () => screen.queryByRole("button", { name: "Get started" });
const settled = () => new Promise((resolve) => setTimeout(resolve, 100));

it("opens Help with one click, with its own pages and no workspace switcher", async () => {
  const user = open();
  await button("North, Switch workspace");
  await user.click(await button("Help"));
  await title("Getting around");
  expect(screen.queryByRole("menu")).toBeNull();
  expect(screen.queryByRole("button", { name: /Switch workspace/ })).toBeNull();
  expect((await button("Help")).getAttribute("aria-current")).toBe("page");
  const pages = within(screen.getByRole("navigation", { name: "Help pages" }));
  await user.click(pages.getByRole("button", { name: "Keyboard shortcuts" }));
  await title("Keyboard shortcuts");
  await user.click(await button("Home"));
  await button("North, Switch workspace");
});

it("keeps Get started in the rail on every page until setup is skipped, and brings it back", async () => {
  blocks = [crm];
  const user = open("start");
  await title("Get started");
  for (const place of ["Home", "Help", /^CRM, opens/]) {
    await user.click(await button(place));
    await settled();
    expect(tile()).toBeTruthy();
  }
  await user.click(tile()!);
  await user.click(await button("Skip setup"));
  const question = within(await screen.findByRole("alertdialog", { name: "Skip setup?" }));
  question.getByText(/Help/);
  // Whoever thinks again is back where they were.
  await user.click(question.getByRole("button", { name: "Cancel" }));
  await waitFor(async () => expect(document.activeElement).toBe(await button("Skip setup")));
  expect(tile()).toBeTruthy();
  await user.keyboard("{Enter}");
  await user.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Skip setup" }),
  );
  await title("Welcome back, alex");
  expect(tile()).toBeNull();
  await waitFor(() =>
    expect(screen.getByRole("tabpanel").contains(document.activeElement)).toBe(true),
  );

  await user.click(await button("Help"));
  await user.click(await button("Show Get started"));
  await title("Get started");
  expect(screen.queryByRole("alertdialog")).toBeNull();
  await user.click(await button("Help"));
  expect(tile()).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Show Get started" })).toBeNull();
});

it("offers to finish once both steps are done, and stays until then", async () => {
  blocks = [crm];
  members = [...members, { membership_id: south.membership_id, username: "bea", role: "editor" }];
  const user = open("start");
  await button("Finish setup");
  await user.click(await button("Home"));
  await settled();
  await user.click(tile()!);
  await user.click(await button("Finish setup"));
  await user.click(
    within(await screen.findByRole("alertdialog", { name: "Finish setup?" })).getByRole("button", {
      name: "Finish setup",
    }),
  );
  await title("Welcome back, alex");
  expect(tile()).toBeNull();
});

it("offers Get started to an Owner with something left to do, and to nobody else unasked", async () => {
  open();
  await button("Get started");
  cleanup();
  localStorage.clear();
  // Everything is done, on a browser that never offered it.
  blocks = [crm];
  members = [...members, { membership_id: south.membership_id, username: "bea", role: "editor" }];
  open();
  await button(/^CRM, opens/);
  await settled();
  expect(tile()).toBeNull();
  cleanup();
  localStorage.clear();
  blocks = [];
  role = "admin";
  const user = open("help");
  await user.click(await button("Show Get started"));
  await user.click(await button("Home"));
  await settled();
  expect(tile()).toBeTruthy();
  cleanup();
  localStorage.clear();
  role = "editor";
  open("help");
  await title("Getting around");
  await settled();
  expect(tile()).toBeNull();
  expect(screen.queryByRole("button", { name: "Show Get started" })).toBeNull();
});

it("switches workspace from the account menu with the keyboard, also in Help", async () => {
  const user = open("help");
  (await button("alex, account menu")).focus();
  await user.keyboard("{Enter}");
  (await item("Switch workspace")).focus();
  await user.keyboard("{ArrowRight}");
  await item(/^North/);
  await item("Join a workspace");
  (await item(/^South/)).focus();
  await user.keyboard("{Enter}");
  await button("South, Switch workspace");
});

it("logs out at the end of the account menu, and says so when nobody answers", async () => {
  const user = open();
  await user.click(await button("alex, account menu"));
  await item("Log out");
  expect(screen.getAllByRole("menuitem").at(-1)?.textContent).toBe("Log out");
  revoke = () => Promise.reject(new TypeError("Failed to fetch"));
  await user.click(await item("Log out"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/Could not confirm/);
  revoke = undefined;
  await user.click(await item("Log out"));
  await title("Sign in");
  expect(asked.filter((path) => path === "/api/sessions/revoke")).toHaveLength(2);
});

it("does not log out twice, and comes back to say it failed when the menu was closed", async () => {
  let fail = () => {};
  revoke = () =>
    new Promise((_, reject) => {
      fail = () => reject(new TypeError("Failed to fetch"));
    });
  const user = open();
  await user.click(await button("alex, account menu"));
  await user.click(await item("Log out"));
  await user.click(await item("Logging out…"));
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  expect(asked.filter((path) => path === "/api/sessions/revoke")).toHaveLength(1);
  fail();
  await screen.findByRole("menu");
  expect(screen.getByRole("alert").textContent).toMatch(/Could not confirm/);
});

it("leaves moving a block to the rail", async () => {
  blocks = [crm];
  open(`block-${crm.block_id}`);
  await button("Edit");
  expect(screen.queryByRole("button", { name: "Move" })).toBeNull();
});

it("goes on in search with the arrow keys after a click elsewhere in the window", async () => {
  blocks = [crm];
  const user = open();
  await button(/^CRM, opens/);
  await user.click(await button("Search North"));
  const input = await screen.findByRole("combobox");
  const chosen = () => screen.getByRole("option", { selected: true }).textContent;
  await waitFor(() => expect(document.activeElement).toBe(input));
  const first = chosen();
  await user.click(screen.getByRole("complementary", { name: "Preview" }));
  expect(document.activeElement).toBe(input);
  await user.keyboard("{ArrowDown}");
  const second = chosen();
  expect(second).not.toBe(first);
  await user.click(await button("Show preview"));
  expect(document.activeElement).toBe(input);
  // From the keyboard a button keeps it, and the arrows still work there.
  await user.tab();
  expect(document.activeElement).toBe(await button("Show preview"));
  await user.keyboard("{ArrowUp}");
  expect(chosen()).toBe(first);
  await user.keyboard("{Enter}");
  await screen.findByRole("complementary", { name: "Preview" });
});
