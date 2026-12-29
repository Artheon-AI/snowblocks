import { createSnowblocksClient } from "@snowblocks/api-client";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it } from "vitest";

import { SnowblocksApp } from "@/app";
import { wide } from "./viewport";

const address = "http://127.0.0.1:4123";
const instance_id = "156c4f4a-53d7-4601-8702-c82cee7818ba";
const alex = { account_id: "fbcc382d-6a48-437e-83c0-f320faf88b44", username: "alex", name: "alex" };
const north = {
  workspace_id: "4bd46cf4-2d3c-4a8f-9c0b-3d3f0f6d7a11",
  membership_id: "0c7f7d0e-6f0f-4f43-8a52-5f0a7cbb1f02",
  name: "North",
  time_zone: "UTC",
  currency: "EUR",
  role: "owner",
};
const south = {
  workspace_id: "31108e43-d4aa-4ba6-ab61-9c76638ac3f9",
  membership_id: "e2b7d0a4-53d7-4601-8702-c82cee7818ba",
  name: "South",
  time_zone: "UTC",
  currency: "EUR",
  role: "editor",
};
const sales = {
  block_id: "9f1b7c52-6a0e-4a67-8f0d-6f3f3d1c2b03",
  version: 1,
  name: "Sales",
  destination: "https://sales.example/",
  paint: "blue",
  glyph: null,
  personal: false,
};

function reply(body: unknown, status = 200) {
  const text = status === 204 ? null : JSON.stringify(body);
  return new Response(text, { status, headers: { "content-type": "application/json" } });
}

/** An instance that answers the app as a test sets it. It has two workspaces, North and South. */
class Instance {
  signedIn = true;
  /** Whose browser it is. */
  person = alex;
  /** Whether the instance never had a workspace, as far as it said. */
  fresh = false;
  role = "owner";
  email = "alex@example.test";
  blocks: object[] = [];
  members: object[] = [
    { membership_id: north.membership_id, username: "alex", name: "alex", role: "owner" },
  ];
  /** What the instance says to someone who logs out, if it answers. */
  revoke: (() => Promise<Response>) | undefined;
  /** What the instance answers to another name for the workspace. */
  renamed: () => Promise<Response> = () => Promise.reject(new TypeError("Failed to fetch"));
  /** The name in the list of workspaces, and what holds up the list of blocks. */
  directoryName = "North";
  listing: Promise<unknown> | undefined;
  invitations: { [key: string]: unknown }[] = [];
  agents: { [key: string]: unknown }[] = [];
  joinAddress = "https://north.example.test/join";
  asked: string[] = [];
  /** Holds every answer back until it settles. */
  slow: Promise<void> | undefined;
  /** Workspaces that the instance no longer opens. */
  ended: string[] = [];
  /** Whether the instance cannot say now which workspaces someone has. */
  down = false;
  /** Whether they have no workspace any more. */
  gone = false;
  /** The answers to these get lost, after the instance did what they ask. */
  lost: string[] = [];
  /** Answers to those who wait for changes. Without one they go on waiting. */
  news: (Promise<Response> | Response)[] = [];

  readonly fetch: typeof fetch = async (input) => {
    const request = new Request(input);
    const { pathname: path } = new URL(request.url);
    this.asked.push(path);
    // Changes that nobody made are not worth waiting for.
    if (!path.endsWith("/blocks/changes")) await this.slow;
    if (this.lost.some((end) => path.endsWith(end))) throw new TypeError("Failed to fetch");
    if (path === "/api/health") return reply({ status: "ok" });
    if (path === "/api/readiness")
      return reply({
        status: this.signedIn ? (this.fresh ? "resume_setup" : "signed_in") : "claimed",
        instance_id,
        ...(this.signedIn && this.person),
      });
    if (path === "/api/sessions")
      return reply([{ id: "here", device: "Chrome", current: true, created_at: null }]);
    if (path === "/api/agents") return reply(this.agents);
    if (path === "/api/account") return reply({ ...this.person, email: this.email, events: [] });
    if (path === "/api/account/name") {
      const { from, name } = (await request.json()) as { from: string; name: string };
      if (from !== this.person.name) return reply({ error: "name_changed" }, 409);
      if (!name) return reply({ error: "invalid_name" }, 422);
      this.person = { ...this.person, name };
      return reply(null, 204);
    }
    if (path === "/api/account/email") {
      const body = (await request.json()) as { from: string; email: string };
      if (body.from !== this.email) return reply({ error: "access_changed" }, 409);
      this.email = body.email;
      return reply(null, 204);
    }
    if (path === "/api/sign-in") {
      this.signedIn = true;
      return reply(null, 204);
    }
    if (path === "/api/sessions/revoke") {
      if (this.revoke) return this.revoke();
      this.signedIn = false;
      return reply(null, 204);
    }
    // Nothing changes while anyone waits for news.
    if (path.endsWith("/blocks/changes")) return this.news.shift() ?? new Promise(() => {});
    const mine = { ...north, role: this.role, name: this.directoryName };
    if (path === "/api/workspaces" && this.down) return reply({ error: "unavailable" }, 503);
    if (path === "/api/workspaces")
      return reply({
        person: this.person,
        can_create: this.fresh,
        workspaces: this.gone ? [] : [mine, south],
      });
    for (const workspace of [mine, south]) {
      const at = `/api/workspaces/${workspace.workspace_id}`;
      if (path === `${at}/open` && !this.ended.includes(workspace.name)) return reply(workspace);
      if (path === `${at}/blocks`) {
        const list = {
          ...{ position: 1, mark: "first", restored: false, blocks: this.blocks },
          layout: { version: 0, entries: [], off: [], changed: {} },
          workspace: { name: workspace.name, version: 0 },
        };
        await this.listing;
        return reply(list);
      }
      if (path === `${at}/rename`) return this.renamed();
      if (path === `${at}/crm/settings`) return reply({ creates_companies: true });
      if (path === `${at}/members`)
        return reply(this.members.map((member) => ({ assignable_roles: [], ...member })));
      if (path === `${at}/invitations`)
        return reply({
          ...{ join_address: this.joinAddress, roles: ["admin", "editor", "viewer"], replaced: [] },
          invitations: this.invitations,
        });
      if (path === `${at}/invitations/create`) {
        const made = {
          ...{ invitation_id: crypto.randomUUID(), role: "editor", invited_by: this.person },
          ...{ created_at: "2026-01-01T10:00:00Z", expires_at: "2026-01-08T10:00:00Z" },
          ...{ state: "pending", accepted_by: null, manageable: true },
        };
        this.invitations = [made, ...this.invitations];
        return reply(made);
      }
    }
    return reply({ error: "forbidden" }, 403);
  };

  /** Hold every answer back from here on. The function it returns lets them go. */
  hold() {
    let release = () => {};
    this.slow = new Promise((resolve) => (release = resolve));
    return () => {
      this.slow = undefined;
      release();
    };
  }
}

let instance: Instance;
beforeEach(() => {
  instance = new Instance();
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: { request: (_: string, __: object, run: (lock: object) => unknown) => run({}) },
  });
});
afterEach(() => {
  cleanup();
  wide(1024);
  localStorage.clear();
  sessionStorage.clear();
});

function open(
  page = "",
  initialPath = `/instances/${instance_id}/workspaces/${north.workspace_id}${page && `?page=${page}`}`,
) {
  const apiClient = createSnowblocksClient(address, { fetch: instance.fetch });
  render(<SnowblocksApp {...{ apiClient, initialPath }} apiBaseUrl={address} />);
  return userEvent.setup();
}
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const item = (name: string | RegExp) => screen.findByRole("menuitem", { name });
const title = (name: string) => screen.findByRole("heading", { name });
const tile = () => screen.queryByRole("button", { name: "Get started" });
/** What is on the page and not in the title bar, which only wider windows show. */
const page = () => within(screen.getByRole("tabpanel"));
const menu = async (user: UserEvent) => {
  await user.click(await button("Open navigation"));
  return within(await screen.findByRole("dialog", { name: "Navigation" }));
};
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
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
  instance.blocks = [sales];
  const user = open("start");
  await title("Get started");
  for (const place of ["Home", "Help", /^Sales, opens/]) {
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

it("offers to finish once every step is done, and stays until then", async () => {
  instance.blocks = [sales];
  instance.members = [
    ...instance.members,
    { membership_id: south.membership_id, username: "bea", name: "Bea", role: "editor" },
  ];
  // It hears that something about this person changed, and looks what it is.
  let hear!: (response: Response) => void;
  instance.news = [new Promise<Response>((resolve) => (hear = resolve))];
  const user = open("start");
  await screen.findByRole("heading", { name: "Connect your agent, to do" });
  await user.click(await button("Connect"));
  await screen.findByText(/claude mcp login snowblocks/);
  await button("Skip setup");
  instance.agents = [
    {
      ...{ id: "a1", name: "Claude Code", goes_to: null, current: false },
      ...{ created_at: "2026-12-03T09:00:00.000Z", used_at: "2026-12-03T09:00:00.000Z" },
    },
  ];
  hear(reply({ position: 1, mark: "first", role: "owner", people: "another", changes: [] }));
  await screen.findByRole("heading", { name: "Connect your agent, done" });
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
  instance.blocks = [sales];
  instance.members = [
    ...instance.members,
    { membership_id: south.membership_id, username: "bea", name: "Bea", role: "editor" },
  ];
  open();
  await button(/^Sales, opens/);
  await settled();
  expect(tile()).toBeNull();
  cleanup();
  localStorage.clear();
  instance.blocks = [];
  instance.role = "admin";
  const user = open("help");
  await user.click(await button("Show Get started"));
  await user.click(await button("Home"));
  await settled();
  expect(tile()).toBeTruthy();
  cleanup();
  localStorage.clear();
  instance.role = "editor";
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
  instance.revoke = () => Promise.reject(new TypeError("Failed to fetch"));
  await user.click(await item("Log out"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/Could not confirm/);
  instance.revoke = undefined;
  await user.click(await item("Log out"));
  await title("Sign in");
  expect(instance.asked.filter((path) => path === "/api/sessions/revoke")).toHaveLength(2);
});

it("does not log out twice, and says it failed on the page when the menu was closed", async () => {
  let fail = () => {};
  instance.revoke = () =>
    new Promise((_, reject) => {
      fail = () => reject(new TypeError("Failed to fetch"));
    });
  const user = open();
  await user.click(await button("alex, account menu"));
  await user.click(await item("Log out"));
  await user.click(await item("Logging out…"));
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  expect(instance.asked.filter((path) => path === "/api/sessions/revoke")).toHaveLength(1);
  fail();
  await screen.findByText(/Could not confirm that you are logged out/);
  await user.click(await button("Dismiss"));
  expect(screen.queryByText(/Could not confirm/)).toBeNull();
});

it("says on a phone that logging out failed after the menu was closed, in any workspace", async () => {
  wide(390);
  let fail = () => {};
  instance.revoke = () =>
    new Promise((_, reject) => {
      fail = () => reject(new TypeError("Failed to fetch"));
    });
  const user = open();
  const first = await menu(user);
  await user.click(first.getByRole("button", { name: "alex, account menu" }));
  await user.click(await item("Log out"));
  await user.keyboard("{Escape}{Escape}");
  await closed();
  await user.click(await button("North, Switch workspace"));
  await user.click(await item(/^South/));
  await button("South, Switch workspace");
  fail();
  await screen.findByText(/Could not confirm that you are logged out/);
  instance.revoke = undefined;
  await user.click(await button("Log out"));
  await title("Sign in");
});

it("has everything in one menu on a phone, with Help and the account below the blocks", async () => {
  wide(390);
  instance.blocks = Array.from({ length: 12 }, (_, i) => ({
    ...sales,
    block_id: sales.block_id.slice(0, -2) + String(10 + i),
    name: `App ${String(i)}`,
  }));
  const user = open();
  await button("North, Switch workspace");
  const inside = await menu(user);
  await inside.findByRole("button", { name: /^App 11, opens/ });
  const names = inside.getAllByRole("button").map((one) => one.getAttribute("aria-label"));
  expect(names).toEqual([
    "Get started",
    "Home",
    "CRM",
    ...instance.blocks.map((_, i) => `App ${String(i)}, opens sales.example outside Snowblocks`),
    ...["Add a block", "Help", "Settings", "alex, account menu"],
  ]);
  // Nothing in it opens a new tab.
  const block = inside.getByRole("button", { name: /^App 3, opens/ });
  await user.pointer({ keys: "[MouseRight]", target: block });
  await item("Open");
  expect(screen.queryByRole("menuitem", { name: "Open in a new tab" })).toBeNull();
  await user.keyboard("{Escape}");
  await user.keyboard("{Control>}");
  await user.click(block);
  await closed();
  // The page is named at the top, once, and has no list of its own.
  await title("App 3");
  await user.keyboard("{/Control}");
  let other = await menu(user);
  await user.keyboard("{Control>}");
  await user.click(other.getByRole("button", { name: "Get started" }));
  await user.keyboard("{/Control}");
  await title("Get started");
  expect(screen.queryByRole("button", { name: "Open tabs" })).toBeNull();
  other = await menu(user);
  await user.click(other.getByRole("button", { name: "Help" }));
  await user.keyboard("{Control>}");
  await user.click(other.getByRole("button", { name: "Keyboard shortcuts" }));
  await user.keyboard("{/Control}");
  expect(screen.queryByRole("button", { name: "Open tabs" })).toBeNull();
  await user.click((await menu(user)).getByRole("button", { name: /^App 3, opens/ }));
  await title("App 3");
  expect(screen.queryByRole("button", { name: /Switch workspace/ })).toBeNull();
  expect(screen.queryByRole("button", { name: "Open tabs" })).toBeNull();
  const again = await menu(user);
  expect(again.queryByRole("navigation", { name: "Help pages" })).toBeNull();
  await user.click(again.getByRole("button", { name: "Add a block" }));
  await screen.findByRole("dialog", { name: "Add a block" });
});

it("lets everyone add, edit and remove what is only theirs", async () => {
  const mail = {
    ...sales,
    block_id: sales.block_id.slice(0, -2) + "04",
    name: "Mail",
    personal: true,
  };
  instance.blocks = [sales, mail];
  instance.role = "viewer";
  const user = open();
  const tile = await button("Mail, opens sales.example outside Snowblocks, personal");
  const menuOf = async (target: Element) => {
    await user.pointer({ keys: "[MouseRight]", target });
    await item("Open");
    const names = screen.getAllByRole("menuitem").map((one) => one.textContent);
    await user.keyboard("{Escape}");
    return names.filter((name) => /edit|remove|share/i.test(name));
  };
  expect(await menuOf(tile)).toEqual(["Edit…", "Remove…"]);
  expect(await menuOf(await button("Sales, opens sales.example outside Snowblocks"))).toEqual([
    "Remove from my rail",
  ]);
  await user.click(tile);
  await title("Mail");
  screen.getByText("Personal");
  expect(screen.queryByRole("button", { name: "Share with everyone" })).toBeNull();
  await user.click(await button("Remove"));
  const sure = within(await screen.findByRole("alertdialog", { name: "Remove Mail?" }));
  // It says nothing about anyone else.
  sure.getByText("The app itself stays as it is.");
  await user.click(sure.getByRole("button", { name: "Cancel" }));
  await user.click(await button("Edit"));
  const form = within(await screen.findByRole("dialog", { name: "Edit Mail" }));
  expect(form.getByLabelText("Name").getAttribute("readonly")).toBeNull();
  await user.click(form.getByRole("button", { name: "Cancel" }));
  await user.click(await button("Sales, opens sales.example outside Snowblocks"));
  await title("Sales");
  expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  // Nobody asks them who gets a new one.
  await user.click(await button("Add to your rail"));
  const dialog = within(await screen.findByRole("dialog", { name: "Add to your rail" }));
  expect(dialog.queryByRole("group", { name: "Add apps for" })).toBeNull();
  await user.click(dialog.getByRole("button", { name: "Add your own app" }));
  await screen.findByText("You sign in there as usual.");
});

it("lets the Owner and Admins share a block of theirs, unless everyone has the same", async () => {
  const of = (end: string, more: object) => ({
    ...{ ...sales, block_id: sales.block_id.slice(0, -2) + end, app: "gmail", personal: true },
    ...more,
  });
  const mail = of("04", { name: "Mail", destination: "https://mail.example/" });
  const own = of("05", { name: "My copy" });
  instance.blocks = [{ ...sales, app: "gmail" }, mail, own];
  instance.role = "admin";
  const user = open();
  const choices = async (name: string) => {
    const target = await button(name);
    await user.pointer({ keys: "[MouseRight]", target });
    await item("Open");
    const names = screen.getAllByRole("menuitem").map((one) => one.textContent);
    await user.keyboard("{Escape}");
    return names.filter((name) => /edit|remove|share/i.test(name));
  };
  expect(await choices("Mail, opens mail.example outside Snowblocks, personal")).toEqual([
    ...["Edit…", "Share with everyone…", "Remove…"],
  ]);
  expect(await choices("My copy, opens sales.example outside Snowblocks, personal")).toEqual([
    ...["Edit…", "Remove…"],
  ]);
  expect(await choices("Sales, opens sales.example outside Snowblocks")).toEqual([
    ...["Edit…", "Remove from my rail", "Remove from workspace…"],
  ]);
  await user.click(await button("Mail, opens mail.example outside Snowblocks, personal"));
  await title("Mail");
  await user.click(await button("Share with everyone"));
  const sure = within(
    await screen.findByRole("alertdialog", { name: "Share Mail with everyone?" }),
  );
  sure.getByText(
    /^It joins the end of every rail in .+ and belongs to the workspace from then on\. You cannot make it personal again\.$/,
  );
  sure.getByRole("button", { name: "Share" });
  await user.click(sure.getByRole("button", { name: "Cancel" }));
  await title("Mail");
});

it("asks the Owner and Admins who gets a new block, and suggests everyone", async () => {
  instance.role = "admin";
  const user = open();
  await user.click(await button("Add a block"));
  const dialog = within(await screen.findByRole("dialog", { name: "Add a block" }));
  const choices = within(dialog.getByRole("group", { name: "Add apps for" })).getAllByRole("radio");
  const chosen = () =>
    choices.map((one) => [one.closest("label")!.textContent, (one as HTMLInputElement).checked]);
  expect(chosen()).toEqual([
    ["Everyone", true],
    ["Just me", false],
  ]);
  const ownForm = async (hint: string) => {
    await user.click(await button("Add your own app"));
    await screen.findByText(hint);
    await user.click(await button("Back"));
  };
  await ownForm("Everyone signs in there with their own account.");
  await user.click(screen.getByRole("radio", { name: "Just me" }));
  await ownForm("You sign in there as usual.");
  expect(screen.getByRole<HTMLInputElement>("radio", { name: "Just me" }).checked).toBe(true);
});

const inSettings = async (user: UserEvent, ...pages: string[]) => {
  await user.click(await button("Settings"));
  const settings = within(await screen.findByRole("dialog", { name: "Settings" }));
  for (const name of pages) await user.click(await settings.findByRole("button", { name }));
  return settings;
};

it("lists the blocks of the workspace in Settings, and nobody's own", async () => {
  const mail = {
    ...sales,
    block_id: sales.block_id.slice(0, -2) + "04",
    name: "Mail",
    personal: true,
  };
  instance.blocks = [sales, mail];
  instance.role = "admin";
  const settings = await inSettings(open(), "Workspace", "Blocks");
  const rows = within(settings.getByRole("list", { name: "Blocks" })).getAllByRole("listitem");
  expect(rows.map((row) => row.textContent)).toEqual(["SSaleshttps://sales.example/"]);
  settings.getByRole("button", { name: "Edit Sales" });
  settings.getByRole("button", { name: "Remove Sales" });
});

it("says in Settings that the blocks could not be loaded, and loads them again", async () => {
  instance.blocks = [sales];
  instance.lost = ["/blocks"];
  const user = open();
  const settings = await inSettings(user, "Workspace", "Blocks");
  await settings.findByText("Could not load the blocks.");
  expect(settings.queryByText(/no blocks yet/)).toBeNull();
  instance.lost = [];
  await user.click(settings.getByRole("button", { name: "Retry" }));
  await settings.findByText("Sales");
});

it("keeps the blocks in Settings from Editors and Viewers", async () => {
  for (instance.role of ["editor", "viewer"]) {
    const settings = await inSettings(open(), "Workspace");
    await settings.findByRole("heading", { name: "Workspace details" });
    expect(settings.queryByRole("button", { name: "Blocks" })).toBeNull();
    cleanup();
  }
});

it("does not count an app that someone added for themselves as the workspace's first", async () => {
  instance.blocks = [{ ...sales, personal: true }];
  open("start");
  await title("Add the apps you use, to do");
});

it("opens Help from the phone menu with its own list of pages", async () => {
  wide(390);
  const user = open();
  const inside = await menu(user);
  const tile = inside.getByRole("button", { name: "Help" });
  expect(tile.getAttribute("aria-expanded")).toBe("false");
  await user.click(tile);
  expect(tile.getAttribute("aria-expanded")).toBe("true");
  await user.click(inside.getByRole("button", { name: "Keyboard shortcuts" }));
  await closed();
  await title("Keyboard shortcuts");
  // Its list is there again while they are in Help.
  const again = await menu(user);
  again.getByRole("navigation", { name: "Help pages" });
  expect(again.getByRole("button", { name: "Help" }).getAttribute("aria-current")).toBe("page");
  await user.click(again.getByRole("button", { name: "Home" }));
  await closed();
  await button("North, Switch workspace");
});

it("keeps the tabs of a window that gets narrow behind one icon", async () => {
  instance.blocks = [sales];
  const user = open();
  await user.click(await button(/^Sales, opens/));
  await user.click(await button("New tab"));
  await user.click(await button("New tab"));
  await user.click(await button("Help"));
  const tabs = () => screen.getAllByRole("tab").map((tab) => tab.title);
  expect(tabs()).toEqual(["Sales", "Home", "Getting around"]);
  expect(page().queryByRole("button", { name: "Open tabs" })).toBeNull();
  wide(390);
  await user.click(await button("Open tabs"));
  const list = within(await screen.findByRole("dialog", { name: "Open tabs" }));
  const rows = () =>
    list.getAllByRole("button", { name: /^Close / }).map((x) => x.getAttribute("aria-label"));
  expect(rows()).toEqual(["Close Sales", "Close Home", "Close Getting around"]);
  const current = list.getByRole("button", { current: true });
  expect(current.textContent).toBe("Getting around");
  await waitFor(() => expect(document.activeElement).toBe(current));
  await user.click(list.getByRole("button", { name: /^S?Sales$/ }));
  await closed();
  await title("Sales");
  wide(1024);
  expect(tabs()).toEqual(["Sales", "Home", "Getting around"]);
  // Wider with the list open closes it. Nothing is left to press there.
  wide(390);
  await user.click(await button("Open tabs"));
  await screen.findByRole("dialog", { name: "Open tabs" });
  wide(1024);
  await closed();
  wide(390);
  await user.click(await button("Open tabs"));
  await user.click(await button("Close Home"));
  // The keyboard goes on with the tab that took its place.
  await waitFor(() => expect(document.activeElement?.textContent).toBe("Getting around"));
  await user.click(await button("Close Sales"));
  await closed();
  await title("Getting around");
  expect(screen.queryByRole("button", { name: "Open tabs" })).toBeNull();
  await waitFor(() =>
    expect(screen.getByRole("tabpanel").contains(document.activeElement)).toBe(true),
  );
  expect(page().queryByRole("button", { name: "Back" })).toBeNull();
});

it("leaves moving a block to the rail", async () => {
  instance.blocks = [sales];
  open(`block-${sales.block_id}`);
  await button("Edit");
  expect(screen.queryByRole("button", { name: "Move" })).toBeNull();
});

it("goes on in search with the arrow keys after a click elsewhere in the window", async () => {
  instance.blocks = [sales];
  const user = open();
  await button(/^Sales, opens/);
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

const inviting = async () =>
  within(await screen.findByRole("dialog", { name: "Invite a teammate" }));

it("invites in one window that turns into the link, and says once how long it works", async () => {
  const user = open("start");
  await user.click(await button("Invite a teammate"));
  let dialog = await inviting();
  await dialog.findByText(/works once, for 7 days/);
  await user.click(await dialog.findByRole("button", { name: "Create link" }));
  dialog = await inviting();
  const link = await dialog.findByRole<HTMLInputElement>("textbox", { name: "Link for an Editor" });
  expect(link.value).toMatch(/^https:\/\/north\.example\.test\/join#/);
  expect(dialog.getAllByText(/7 days/)).toHaveLength(1);
  // Nothing of the form is left, and the other invitations are in Settings.
  expect(dialog.queryByRole("button", { name: "Create link" })).toBeNull();
  expect(dialog.queryByRole("combobox")).toBeNull();
  expect(dialog.queryByRole("list")).toBeNull();
  await user.click(dialog.getByRole("button", { name: "Copy link" }));
  await dialog.findByText(/Copied/);
  expect(await navigator.clipboard.readText()).toBe(link.value);
  expect(dialog.queryByText(/only.*this machine|this machine/i)).toBeNull();
  await user.click(dialog.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await button("Invite someone else");
});

it("tells whoever invites, and nobody else, that only this machine can open the link", async () => {
  instance.joinAddress = `${address}/join`;
  const user = open("start");
  await user.click(await button("Invite a teammate"));
  const dialog = await inviting();
  await dialog.findByText(/Only this machine can open links to 127\.0\.0\.1:4123/);
  await user.click(dialog.getByRole("button", { name: "Inviting people on other devices" }));
  await screen.findByText(/HTTPS address/);
  await user.click(dialog.getByRole("button", { name: "Cancel" }));
  await user.click(await button("Settings"));
  await user.click(await button("Workspace"));
  await title("Invitations");
  await settled();
  expect(screen.queryByText(/this machine can/i)).toBeNull();
});

it("makes a link to the address that the instance has by then", async () => {
  const user = open("start");
  await user.click(await button("Invite a teammate"));
  const dialog = await inviting();
  const create = await dialog.findByRole("button", { name: "Create link" });
  // Someone sets a domain while this window is open.
  instance.joinAddress = "https://sales.example.test/join";
  await user.click(create);
  const link = await dialog.findByRole<HTMLInputElement>("textbox", { name: "Link for an Editor" });
  expect(link.value).toMatch(/^https:\/\/sales\.example\.test\/join#/);
});

it("says that someone joined in the window that still shows their link", async () => {
  const user = open("start");
  await user.click(await button("Invite a teammate"));
  const dialog = await inviting();
  await user.click(await dialog.findByRole("button", { name: "Create link" }));
  await dialog.findByRole("textbox");
  instance.invitations = [
    {
      ...instance.invitations[0]!,
      state: "accepted",
      accepted_by: { username: "erin", name: "Erin" },
    },
  ];
  window.dispatchEvent(new Event("visibilitychange"));
  await dialog.findByText("Accepted by Erin");
  expect(dialog.queryByRole("textbox")).toBeNull();
  dialog.getByRole("button", { name: "Done" });
});

it("shows a new name everywhere before the instance answers, and says so until it does", async () => {
  let answer: ((response: Response) => void) | undefined;
  instance.renamed = () => new Promise((resolve) => (answer = resolve));
  const user = open();
  await button("North, Switch workspace");
  await user.click(await button("Settings"));
  await user.click(await button("Workspace"));
  await user.click(await button("Rename"));
  const name = await screen.findByLabelText<HTMLInputElement>("Workspace name");
  await waitFor(() => expect(document.activeElement).toBe(name));
  expect(name.value).toBe("North");
  await user.clear(name);
  await user.type(name, " Harbour {Enter}");
  await screen.findByText("Saving…", { selector: "dd *" });
  await user.click(await button("Close"));
  // The form is gone, and Settings under it is not.
  await waitFor(() => expect(screen.queryByLabelText("Workspace name")).toBeNull());
  screen.getByText("Harbour", { selector: "dd *" });
  await user.click(await button("Close settings"));
  await closed();
  await title("Harbour");
  await button("Harbour, Switch workspace");
  expect(screen.queryByText("North")).toBeNull();
  answer!(reply({ error: "forbidden" }, 403));
  await button("North, Switch workspace");
  const notice = within(
    await screen.findByRole("region", { name: "Changes to the workspace name" }),
  );
  notice.getByText("Your changes to the workspace name were not saved");
  await user.click(notice.getByRole("button", { name: "Review" }));
  expect((await screen.findByLabelText<HTMLInputElement>("Workspace name")).value).toBe("Harbour");
  await user.click(await button("Cancel"));
  await waitFor(() => expect(screen.queryByLabelText("Workspace name")).toBeNull());
  await user.click(await button("Close settings"));
  await closed();
  expect(screen.queryByRole("region", { name: "Changes to the workspace name" })).toBeNull();
});

it("never goes back to the earlier name when the list of blocks comes late", async () => {
  let release = () => {};
  instance.listing = new Promise<void>((resolve) => (release = resolve));
  open();
  // The workspace waits a second for its list, and then opens without it.
  await screen.findByRole("button", { name: "North, Switch workspace" });
  // The list was read before someone renamed it, and the list of workspaces after.
  instance.directoryName = "Harbour";
  const before = instance.asked.length;
  for (const event of ["visibilitychange", "focus"]) window.dispatchEvent(new Event(event));
  await waitFor(() => expect(instance.asked.slice(before)).toContain("/api/workspaces"));
  await settled();
  expect(screen.queryByRole("button", { name: "Harbour, Switch workspace" })).toBeNull();
  release();
  await settled();
  await button("North, Switch workspace");
});

it("lets only the Owner and Admins rename the workspace", async () => {
  for (const [who, offered] of [
    ["owner", true],
    ["admin", true],
    ["editor", false],
    ["viewer", false],
  ] as const) {
    instance.role = who;
    const user = open();
    await button("North, Switch workspace");
    await user.click(await button("Settings"));
    await user.click(await button("Workspace"));
    await screen.findByRole("heading", { name: "Workspace details" });
    await settled();
    expect(!!screen.queryByRole("button", { name: "Rename" }), who).toBe(offered);
    cleanup();
  }
});

it("shows everyone the settings and the members, and only the Owner and Admins can change them", async () => {
  instance.members = [
    ...instance.members,
    { membership_id: "b", username: "bo", name: "Bo", email: "bo@example.test", role: "viewer" },
  ];
  for (const [who, manages] of [
    ["owner", true],
    ["admin", true],
    ["editor", false],
    ["viewer", false],
  ] as const) {
    instance.role = who;
    const user = open();
    const settings = await inSettings(user, "Workspace");
    await settings.findByText("bo@example.test");
    const zone = settings.queryByRole("combobox", { name: "Time zone" });
    expect(!!zone, who).toBe(manages);
    expect(!!settings.queryByRole("heading", { name: "Invitations" }), who).toBe(manages);
    await user.click(settings.getByRole("button", { name: "CRM" }));
    await settings.findByText("Create the company of a new contact");
    settings.getByText("Euro (EUR)");
    await waitFor(() =>
      expect(!!settings.queryByRole("switch", { checked: true }), who).toBe(manages),
    );
    if (!manages) await settings.findByText("On");
    cleanup();
  }
});

/** Every screen from here on, once for as long as it stays. */
function watchScreens() {
  const screens: string[] = [];
  const look = () => {
    const name = document
      .querySelector('[aria-label$="Switch workspace"]')
      ?.getAttribute("aria-label");
    const list = document.querySelector("nav a, nav [data-drag]") ? " with its blocks" : "";
    const now = name
      ? name.replace(", Switch workspace", "") + list
      : (document.querySelector("h2") ?? document.querySelector("main"))?.textContent;
    if (now !== undefined && now !== screens.at(-1)) screens.push(now);
  };
  look();
  new MutationObserver(look).observe(document, { childList: true, subtree: true });
  return screens;
}
async function switchTo(user: UserEvent, name: string) {
  await user.click(await button(/Switch workspace/));
  await user.click(await item(new RegExp(name)));
}

it("keeps the workspace someone leaves on screen, out of reach, until the next one is there", async () => {
  instance.blocks = [sales];
  const user = open();
  await waitFor(() => expect(document.querySelector("nav [data-drag]")).toBeTruthy());
  const screens = watchScreens();
  const release = instance.hold();
  await switchTo(user, "South");
  await screen.findByText("Opening workspace…");
  expect(screen.getByRole("main").closest("[inert]")).toBeTruthy();
  // The keys that work anywhere would open a window of the workspace they left.
  await user.keyboard("{Control>}k{/Control}");
  expect(screen.queryByRole("dialog")).toBeNull();
  release();
  await button("South, Switch workspace");
  expect(screen.queryByText("Opening workspace…")).toBeNull();
  expect(screen.getByRole("main").closest("[inert]")).toBeNull();
  expect(screens).toEqual(["North with its blocks", "South with its blocks"]);
});

it("says that access to the next workspace ended, and shows nothing of it", async () => {
  instance.ended = ["South"];
  const user = open();
  await button("North, Switch workspace");
  const screens = watchScreens();
  await switchTo(user, "South");
  await screen.findByText("Workspace unavailable");
  expect(screens).toEqual(["North", "Workspace unavailable"]);
});

it("waits once when the app opens and once after signing in, and asks once who is here", async () => {
  instance.signedIn = false;
  const screens = watchScreens();
  const user = open(undefined, "/");
  await user.type(await screen.findByLabelText("Username or email"), "alex");
  await user.type(screen.getByLabelText("Password"), "a long synthetic password");
  instance.asked = [];
  await user.click(await button("Sign in"));
  await button("North, Switch workspace");
  const waiting = "Checking your access…";
  expect(screens.filter(Boolean)).toEqual([waiting, "Sign in", waiting, "North"]);
  expect(instance.asked.filter((path) => path === "/api/readiness")).toHaveLength(1);
});

it("takes back that it may be out of date once a question from before the outage is answered", async () => {
  const nothing = { after: 1, position: 1, mark: "first", role: "owner", people: "a", changes: [] };
  let answer!: (response: Response) => void;
  const waiting = new Promise<Response>((resolve) => (answer = resolve));
  instance.news = [reply(nothing), waiting];
  open();
  await button("North, Switch workspace");
  // The page waits for changes when it cannot learn which workspaces there are.
  await waitFor(() => expect(instance.news).toEqual([]));
  await settled();
  instance.down = true;
  window.dispatchEvent(new Event("visibilitychange"));
  await screen.findByText(/What you see may be out of date/);
  instance.down = false;
  await settled();
  expect(screen.queryByText(/What you see may be out of date/)).toBeTruthy();
  answer(reply(nothing));
  await waitFor(() => expect(screen.queryByText(/What you see may be out of date/)).toBeNull());
});

it("keeps a window open until it says what became of a request", async () => {
  const user = open("start");
  await user.click(await button("Browse apps"));
  await user.click(await screen.findByRole("checkbox", { name: "Apollo" }));
  let release = instance.hold();
  await user.click(await button("Add 1 app"));
  await user.keyboard("{Escape}");
  await settled();
  await screen.findByRole("dialog", { name: "Add the apps you use" });
  release();
  await screen.findByText(/Only the Owner and Admins can add apps/);
  await user.keyboard("{Escape}");
  await closed();

  // The link is shown once, so closing too early would lose it.
  for (const place of ["start", "settings"]) {
    if (place === "settings") {
      await user.click(await button("Settings"));
      await user.click(await button("Workspace"));
    }
    await user.click(await button(/^Invite (a teammate|someone else)$/));
    const dialog = await inviting();
    const create = dialog.getByRole("button", { name: "Create link" });
    await waitFor(() => expect(create.getAttribute("aria-disabled")).not.toBe("true"));
    release = instance.hold();
    await user.click(create);
    await user.keyboard("{Escape}");
    await settled();
    release();
    await dialog.findByRole("textbox", { name: "Link for an Editor" });
    await user.click(dialog.getByRole("button", { name: "Done" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Invite a teammate" })).toBeNull(),
    );
  }
});

it("asks for the same link again after a lost answer, so the role stays", async () => {
  const user = open("start");
  await user.click(await button("Invite a teammate"));
  const dialog = await inviting();
  instance.lost = ["/invitations/create"];
  await user.click(await dialog.findByRole("button", { name: "Create link" }));
  await dialog.findByRole("alert");
  const chosen = dialog.getByRole("combobox", { name: "Role for the invitation" });
  await user.click(chosen);
  await user.click(await screen.findByRole("option", { name: "Viewer" }));
  await settled();
  expect(chosen.textContent).toMatch(/^Editor/);
});

it("puts an open window out of reach with the workspace it belongs to", async () => {
  const at = (id: string) => `/instances/${instance_id}/workspaces/${id}`;
  window.history.pushState(null, "", at(south.workspace_id));
  window.history.pushState(null, "", at(north.workspace_id));
  const apiClient = createSnowblocksClient(address, { fetch: instance.fetch });
  render(<SnowblocksApp apiClient={apiClient} apiBaseUrl={address} />);
  const user = userEvent.setup();
  await user.click(await button("Settings"));
  const dialog = await screen.findByRole("dialog");
  const release = instance.hold();
  window.history.back();
  await screen.findByText("Opening workspace…");
  expect(dialog.closest("[inert]")).toBeTruthy();
  await user.keyboard("{Escape}");
  window.history.forward();
  await waitFor(() => expect(screen.queryByText("Opening workspace…")).toBeNull());
  // They thought better of it, and go on where they were.
  expect(dialog.isConnected).toBe(true);
  expect(dialog.closest("[inert]")).toBeNull();
  window.history.back();
  await screen.findByText("Opening workspace…");
  release();
  await button("South, Switch workspace");
  expect(document.querySelector("[inert]")).toBeNull();
  window.history.replaceState(null, "", "/");
});

it("keeps a tab that another window opened for a block this one has not heard of yet", async () => {
  let release = () => {};
  instance.listing = new Promise<void>((resolve) => (release = resolve));
  let hear!: (response: Response) => void;
  instance.news = [new Promise<Response>((resolve) => (hear = resolve))];
  open();
  await waitFor(() => expect(instance.asked.some((path) => path.endsWith("/blocks"))).toBe(true));
  const { account_id } = alex;
  const tab = (id: string, place: string) => ({ id, step: id, place, back: [], forward: [] });
  localStorage.setItem(
    ["snowblocks:layout", instance_id, account_id, north.workspace_id, north.membership_id].join(
      ":",
    ),
    JSON.stringify({ tabs: [tab("a", "home"), tab("b", `block-${sales.block_id}`)], active: "a" }),
  );
  release();
  await button("North, Switch workspace");
  await settled();
  expect(screen.getAllByRole("tab")).toHaveLength(2);
  const change = { position: 2, mark: "second", operation_id: crypto.randomUUID(), block: sales };
  hear(
    reply({
      ...{ after: 1, position: 2, mark: "second", role: "owner", people: "a" },
      changes: [change],
    }),
  );
  await screen.findByRole("tab", { name: "Sales" });
});

it("keeps a refused name until someone saw why, and goes back to where it was asked", async () => {
  let answer!: (response: Response) => void;
  instance.renamed = () => new Promise((resolve) => (answer = resolve));
  const user = open();
  const rename = async () => {
    await user.click(await button("Settings"));
    await user.click(await button("Workspace"));
    await user.click(await button("Rename"));
    return screen.findByLabelText("Workspace name");
  };
  const form = () => screen.queryByLabelText("Workspace name");
  await user.type(await rename(), " Harbour{Enter}");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(form()).toBeNull());
  await waitFor(async () => expect(document.activeElement).toBe(await button("Rename")));
  await user.click(await button("Close settings"));
  await closed();
  answer(reply({ error: "forbidden" }, 403));
  const notice = "Changes to the workspace name";
  await screen.findByRole("region", { name: notice });

  // Back here later the list is late, and the form cannot show anything without it.
  await switchTo(user, "South");
  await button("South, Switch workspace");
  let release = () => {};
  instance.listing = new Promise<void>((resolve) => (release = resolve));
  await switchTo(user, "North");
  const region = await screen.findByRole("region", { name: notice });
  await user.click(within(region).getByRole("button", { name: "Review" }));
  await title("Workspace details");
  expect(form()).toBeNull();
  await user.click(await button("Close settings"));
  await closed();
  await screen.findByRole("region", { name: notice });
  release();
  await settled();
  await user.click(await button("Settings"));
  await user.click(await button("Workspace"));
  await title("Workspace details");
  await settled();
  expect(form()).toBeNull();
});

it("replaces the email address someone saw, and not one that came after it", async () => {
  const user = open();
  await user.click(await button("Settings"));
  await user.click(await button("Change email address"));
  // The page behind the form hears of the newer one, and the form still replaces the other.
  instance.email = "newer@example.test";
  window.dispatchEvent(new Event("visibilitychange"));
  await screen.findByText(instance.email);
  await user.type(await screen.findByLabelText("New email address"), "alex@new.test");
  await user.type(screen.getByLabelText("Current password"), "a long synthetic password{Enter}");
  await screen.findByText(/Your email address was changed meanwhile/);
  expect(instance.email).toBe("newer@example.test");
  await user.keyboard("{Enter}");
  await screen.findByText("Your email address is changed.");
  expect(instance.email).toBe("alex@new.test");
});

it("changes the name someone saw, everywhere on their page, and not one that came after it", async () => {
  const user = open();
  await title("Welcome back, alex");
  await user.click(await button("Settings"));
  await user.click(await button("Change name"));
  instance.person = { ...instance.person, name: "Newer" };
  window.dispatchEvent(new Event("visibilitychange"));
  await screen.findByText("Newer");
  const field = await screen.findByLabelText<HTMLInputElement>("Name");
  expect(field.value).toBe("alex");
  await user.clear(field);
  await user.keyboard("{Enter}");
  await screen.findByText(/Your name was changed meanwhile/);
  await user.keyboard("{Enter}");
  await screen.findByText(/^Use 1 to 100 characters/);
  expect(instance.person.name).toBe("Newer");
  await user.type(field, "Alex Stone{Enter}");
  await screen.findByText("Your name is changed.");
  expect(instance.person.name).toBe("Alex Stone");
  await user.keyboard("{Escape}");
  await title("Welcome back, Alex Stone");
  await button("Alex Stone, account menu");
});

it("tells people with the same name apart, on screen and in the name of every control", async () => {
  const cam = { username: "cam", name: "Alex Stone", role: "editor" };
  const dan = { username: "dan", name: "Alex Stone", role: "viewer" };
  const may = { assignable_roles: ["editor", "viewer"], removable: true };
  instance.members = [
    ...instance.members,
    { membership_id: south.membership_id, ...cam, ...may },
    { membership_id: sales.block_id, ...dan, ...may },
  ];
  instance.invitations = [
    {
      ...{ invitation_id: sales.block_id, role: "editor", state: "accepted", manageable: true },
      ...{ created_at: "2026-01-01T10:00:00Z", expires_at: "2026-01-08T10:00:00Z" },
      ...{ invited_by: cam, accepted_by: dan },
    },
  ];
  const user = open();
  await user.click(await button("Settings"));
  await user.click(await button("Workspace"));
  await button("Remove Alex Stone (cam)");
  await button("Remove Alex Stone (dan)");
  await screen.findByRole("combobox", { name: "Role of Alex Stone (cam)" });
  await screen.findByText(/Accepted by Alex Stone \(dan\)/);
  const rows = screen.getAllByRole("listitem").map((row) => row.textContent);
  expect(rows.filter((text) => text.includes("Alex Stone cam"))).toHaveLength(1);
  expect(rows.filter((text) => text.includes("Alex Stone dan"))).toHaveLength(1);
});

it("no longer calls it the first workspace once there was one", async () => {
  instance.fresh = true;
  const user = open();
  await button("North, Switch workspace");
  instance.gone = true;
  window.dispatchEvent(new Event("visibilitychange"));
  await title("Your access to this workspace ended");
  await user.click(await button("New workspace"));
  await title("New workspace");
});

it("keeps the look someone chose in all their workspaces, and leaves other accounts alone", async () => {
  const look = () => document.documentElement.dataset["look"];
  const user = open();
  await user.click(await button("Settings"));
  expect(look()).toBe("default");
  await user.click(await screen.findByRole("radio", { name: "Compact" }));
  expect(look()).toBe("compact");
  cleanup();

  // The other workspace, after a reload.
  const elsewhere = `/instances/${instance_id}/workspaces/${south.workspace_id}`;
  const again = open("", elsewhere);
  await button("South, Switch workspace");
  expect(look()).toBe("compact");
  await again.click(await button("Settings"));
  expect((await screen.findByRole<HTMLInputElement>("radio", { name: "Compact" })).checked).toBe(
    true,
  );
  cleanup();

  instance.person = {
    account_id: "0d1d6a0e-8c0b-4a35-b0a3-52b2f3c1a9d4",
    username: "bea",
    name: "bea",
  };
  open("", elsewhere);
  await button("bea, account menu");
  expect(look()).toBe("default");
});

it("leaves the width of the page list to the look until someone chooses one", async () => {
  const chosen = () => {
    const pages = screen.getByRole("navigation", { name: "Help pages" });
    return pages.parentElement!.style.width;
  };
  const user = open("help");
  const edge = await screen.findByRole("separator", { name: "Resize the page list" });
  expect(chosen()).toBe("");
  edge.focus();
  await user.keyboard("{End}");
  expect(chosen()).toBe("360px");
  await user.dblClick(edge);
  expect(chosen()).toBe("");
  cleanup();

  // Every device has 240 saved from before, which nobody chose.
  for (const key of Object.keys(localStorage).filter((k) => k.startsWith("snowblocks:layout")))
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage[key]), width: 240 }));
  open("help");
  await screen.findByRole("separator", { name: "Resize the page list" });
  expect(chosen()).toBe("");
});
