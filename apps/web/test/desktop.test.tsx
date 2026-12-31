import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { SnowblocksApp } from "@/app";
// The app loads this once it is needed. Compiling it takes longer than a test waits when the
// checkout is new and the machine is busy.
import "@/features/shell/station";
import { holdOnly } from "@/lib/held-link";
import { wide } from "./viewport";

const instance_id = "156c4f4a-53d7-4601-8702-c82cee7818ba";
const address = "https://office.example.test";
const north = {
  workspace_id: "4bd46cf4-2d3c-4a8f-9c0b-3d3f0f6d7a11",
  membership_id: "0c7f7d0e-6f0f-4f43-8a52-5f0a7cbb1f02",
  name: "North",
  role: "owner",
};
const sales = {
  block_id: "9f1b7c52-6a0e-4a67-8f0d-6f3f3d1c2b03",
  version: 1,
  name: "Sales",
  destination: "https://sales.example/",
  paint: "blue",
  glyph: null,
};
const alex = { account_id: "fbcc382d-6a48-437e-83c0-f320faf88b44", username: "alex", name: "alex" };
const office = { id: "office", address, instance: instance_id };
type Call = { command: string; payload: Record<string, unknown> };
let calls: Call[];
type Connection = { id: string; address: string; instance: string | null };
let known: Connection[];
let current: string | null;
/** Who answers at an address, if that is not the instance above. */
let installed: Record<string, string>;
let listed: boolean;
/** Whether they are an administrator of the instance. */
let operates: boolean;
let readiness: Record<string, string>;
/** What the host answers to an operation, by its path, or the plain code that it rejects with. */
let answers: Record<string, { status: number; body?: unknown } | string>;
let failure: Record<string, unknown>;
let launching: (() => Promise<void>) | undefined;
/** Another installation answers. The host tells the page, and asks it only who it is. */
let replaced: boolean;
/** One side is too old. The host asked for the levels and sends nothing else. */
let misfit: "client_too_old" | "server_too_old" | undefined;
/** What an older instance does not know, by the end of its path. The host does not ask for it. */
let lacking: string | undefined;
/** Holds the answer to an address back until it settles. */
let holding: Promise<void> | undefined;
/** What the host says about the server that it set up on this machine. */
let machine: object | null;

beforeEach(() => {
  calls = [];
  known = [office];
  current = office.id;
  installed = {};
  listed = false;
  operates = false;
  readiness = { status: "claimed", instance_id };
  answers = {};
  failure = {};
  launching = undefined;
  replaced = false;
  misfit = undefined;
  lacking = undefined;
  machine = null;
  holding = undefined;
  localStorage.clear();
  sessionStorage.clear();
  holdOnly();
  window.history.replaceState(null, "", "/");
  Object.defineProperty(globalThis, "__SNOWBLOCKS_DESKTOP__", {
    value: "macos",
    configurable: true,
  });
  // Stands in for the native host, which has its own tests.
  mockIPC(async (command, payload) => {
    const args = payload as Record<string, string>;
    calls.push({ command, payload: args });
    if (command === "connect") await holding;
    // Tauri rejects with the host's plain error code.
    // oxlint-disable-next-line prefer-promise-reject-errors
    if (failure[command]) return Promise.reject(failure[command]);
    if (command === "connections") return { connections: [...known], current };
    if (command === "connect") {
      const instance = installed[args.address!] ?? instance_id;
      const same = known.find((c) => c.instance === instance);
      if (same && same.address !== args.address && !args.moved)
        return { result: "known", connection: same, address: args.address };
      const there = known.find((c) => c.address === args.address);
      const connection = there ?? { id: args.address!, address: args.address!, instance };
      if (!there) known = [...known.filter((c) => c.id !== args.moved), connection];
      return { result: "connected", connection };
    }
    if (command === "trust_instance") {
      const earlier = known.find((c) => c.id === args.connection)!;
      const own = !earlier.instance || earlier.instance === args.instance;
      const connection = { ...earlier, id: own ? earlier.id : "next", instance: args.instance! };
      known = known.map((c) => (c === earlier ? connection : c));
      return connection;
    }
    if (command === "forget_connection") {
      known = known.filter((c) => c.id !== args.connection);
      return { ended: true };
    }
    if (command === "open_page") return launching?.();
    if (command === "look_at_machine") return machine;
    if (command === "get_update") return { state: "current" };
    if (command !== "request") return null;
    const reply = (body: unknown, status = 200) => ({
      status,
      content_type: "application/json",
      body: JSON.stringify(body),
    });
    // oxlint-disable-next-line prefer-promise-reject-errors
    if (misfit) return Promise.reject(misfit);
    // oxlint-disable-next-line prefer-promise-reject-errors
    if (lacking && args.path!.endsWith(lacking)) return Promise.reject("needs_newer_server");
    if (args.path === "/api/health") return reply({ status: "ok" });
    // While it is being updated, an instance says so to everything.
    if (readiness.status === "updating" && args.path !== "/api/readiness")
      return reply({ error: "updating" }, 503);
    if (args.path === "/api/readiness")
      return reply(readiness, readiness.status === "updating" ? 503 : 200);
    // oxlint-disable-next-line prefer-promise-reject-errors
    if (replaced) return Promise.reject("replaced");
    // oxlint-disable-next-line prefer-promise-reject-errors
    if (args.path!.endsWith("/blocks/edit")) return Promise.reject("unreachable");
    const told = answers[args.path!];
    // oxlint-disable-next-line prefer-promise-reject-errors
    if (typeof told === "string") return Promise.reject(told);
    if (told) return reply(told.body ?? null, told.status);
    if (args.path === "/api/workspaces")
      return reply({ person: alex, can_create: operates, workspaces: listed ? [north] : [] });
    if (args.path === `/api/workspaces/${north.workspace_id}/open`) return reply(north);
    if (args.path === `/api/workspaces/${north.workspace_id}/blocks`)
      return reply({
        ...{ position: 1, mark: "first", restored: false },
        blocks: [sales],
        layout: { version: 0, entries: [], off: [], changed: {} },
        workspace: { name: north.name, version: 0 },
      });
    if (args.path === "/api/sessions")
      return reply([
        { id: "here", device: "Snowblocks", current: true, created_at: "2026-01-02T03:04:05.000Z" },
      ]);
    return reply({ error: "forbidden" }, 403);
  });
});

afterEach(() => {
  cleanup();
  clearMocks();
  Reflect.deleteProperty(globalThis, "__SNOWBLOCKS_DESKTOP__");
  Reflect.deleteProperty(navigator, "locks");
});

const wrong = { status: 401, body: { error: "invalid_credentials" } };
const signedIn = () => (readiness = { status: "signed_in", instance_id, ...alex });
/** What a page asked of an instance with this in it, by path. */
const sent = (part: string) =>
  calls
    .filter(({ payload }) => JSON.stringify(payload).includes(part))
    .map(({ command, payload }) => payload.path ?? command);
const password = "synthetic alex password";
async function type(user: ReturnType<typeof userEvent.setup>, label: string, text: string) {
  const field = await screen.findByLabelText<HTMLInputElement>(label);
  await user.clear(field);
  await user.type(field, text);
  return field;
}

/** Every browser has them, and jsdom does not. */
function giveLocks() {
  const request = (_: string, __: object, run: (lock: object) => unknown) => run({});
  Object.defineProperty(navigator, "locks", { value: { request }, configurable: true });
}

const made = (command: string) => calls.filter((call) => call.command === command);
const button = (name: string | RegExp) => screen.findByRole("button", { name });

it("asks where Snowblocks is and explains an address it cannot use", async () => {
  known = [];
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await screen.findByRole("heading", { name: "Where should Snowblocks run?" });
  await user.click(await button(/^It already runs somewhere/));
  await user.click(await button("Back"));
  expect(document.activeElement).toBe(await button(/^It already runs somewhere/));
  await user.click(await button(/^It already runs somewhere/));
  expect(made("request")).toEqual([]);
  failure.connect = "insecure_address";
  const field = await type(user, one, "http://office.example.test{Enter}");
  expect((await screen.findByRole("alert")).textContent).toMatch(/https/i);
  expect(document.activeElement).toBe(field);
  for (const [code, next] of [
    ["not_snowblocks", /Check the address/],
    ["unreachable", /Check that the instance is running/],
  ] as const) {
    failure.connect = code;
    await user.click(await button("Continue"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(next));
  }
  delete failure.connect;
  await type(user, one, address);
  await user.click(await button("Continue"));
  expect(await screen.findByText(address)).toBeTruthy();
  expect(await button("Sign in")).toBeTruthy();
  // Signing in is only for an account that is there.
  await user.click(await screen.findByRole("link", { name: "Join or create a workspace" }));
  await user.click(await screen.findByRole("link", { name: "Create a workspace" }));
  await screen.findByRole("heading", { name: "Sign in to create a workspace" });
});

it("goes back with Escape wherever there is a way back", async () => {
  const user = userEvent.setup();
  machine = { condition: "missing", address: null, done: 0, trouble: null };
  render(<SnowblocksApp />);
  const titled = (name: string) => screen.findByRole("heading", { name });
  await user.click(await button("Connections"));
  await user.click(await button("Forget office.example.test"));
  // A question is closed first, and the page under it stays.
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await user.click(await button("Connect another"));
  failure.set_up_machine = { error: "no_releases", message: "For whoever types commands." };
  await user.click(await button(/^On this machine/));
  await titled("Setting up this machine didn’t work");
  await user.keyboard("{Escape}");
  await user.click(await button(/^On a server/));
  await user.type(await screen.findByRole("textbox"), "office");
  await user.keyboard("{Escape}");
  await titled("Connect another Snowblocks");
  expect(document.activeElement).toBe(await button(/^On a server/));
  await user.keyboard("{Escape}");
  await titled("Connections");
  await user.keyboard("{Escape}");
  await button("Sign in");
});

it("stays with Escape where nothing is behind the page, or while it connects", async () => {
  known = [];
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.click(await button(/^On a server/));
  let answer = () => {};
  holding = new Promise((resolve) => (answer = resolve));
  await user.type(await screen.findByRole("textbox"), address + "{Enter}");
  await button("Connecting…");
  await user.keyboard("{Escape}");
  await button("Connecting…");
  failure.connect = "unreachable";
  answer();
  await screen.findByRole("alert");
  await user.keyboard("{Escape}");
  await screen.findByRole("heading", { name: "Where should Snowblocks run?" });
  await user.keyboard("{Escape}");
  await screen.findByRole("heading", { name: "Where should Snowblocks run?" });
});

it("cancels a stop and warns what deleting the data on this machine would remove", async () => {
  const own = "http://127.0.0.1:7669";
  known = [{ id: "own", address: own, instance: instance_id }];
  current = "own";
  listed = true;
  operates = true;
  signedIn();
  machine = { address: own, done: 0, starts_at_login: true, trouble: null, condition: "running" };
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.click(await button("Settings"));
  await user.click(await button("Snowblocks instance"));
  await user.click(await button("Stop"));
  await screen.findByRole("alertdialog", { name: "Stop Snowblocks?" });
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  // The settings under it stay.
  await screen.findByRole("heading", { name: "On this machine" });
  expect(made("stop_machine")).toEqual([]);
  await user.click(await button("Remove"));
  const deletion = await screen.findByRole("checkbox", {
    name: /all workspaces, accounts and files/,
  });
  expect(deletion.getAttribute("aria-checked")).toBe("false");
});

const one = "Invitation or address";
const secret = "0123456789abcdef0123456789abcdef";
const invitation = (at: string, instance = instance_id) => `${at}/join#${instance}.${secret}`;
/** What the instance was asked with the secret in it. The host gets nothing else. */
const told = () => calls.filter(({ payload }) => JSON.stringify(payload).includes(secret));

it("joins from the first screen, and sends only the address before it knows the instance", async () => {
  known = [];
  readiness = { status: "signed_in", instance_id, ...alex };
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.click(await button(/^It already runs somewhere/));
  const field = await screen.findByLabelText(one);
  // Without its address nobody can tell where a link leads.
  await user.type(field, invitation("").slice(1) + "{Enter}");
  expect((await screen.findByRole("alert")).textContent).toMatch(/whole invitation link/);
  expect(made("connect")).toEqual([]);
  await user.clear(field);
  await user.type(field, invitation("https://north.example.test@office.example.test") + "{Enter}");
  await waitFor(() => expect(told().map(({ payload }) => payload.path)).toHaveLength(1));
  expect(told()[0]?.payload.path).toBe("/api/invitations/preview");
  expect(made("connect")).toEqual([{ command: "connect", payload: { address, moved: null } }]);
  expect(window.location.href).not.toContain(secret);
});

it("connects to where a link leads, and tells no other instance about it", async () => {
  const other = "https://north.example.test";
  const theirs = "31108e43-d4aa-4ba6-ab61-9c76638ac3f9";
  installed[other] = theirs;
  readiness = { status: "signed_in", instance_id, ...alex };
  window.history.replaceState(null, "", "/join");
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.type(
    await screen.findByLabelText("Invitation link"),
    invitation(other, theirs) + "{Enter}",
  );
  const connect = await button("Connect to north.example.test");
  expect(made("connect")).toEqual([]);
  failure.connect = "unreachable";
  await user.click(connect);
  await screen.findByText(/^Could not reach this address/);
  expect(told()).toEqual([]);
  delete failure.connect;
  readiness = { status: "signed_in", instance_id: theirs, ...alex };
  await user.click(connect);
  await waitFor(() => expect(told()).toHaveLength(1));
  expect(made("connect").at(-1)?.payload).toEqual({ address: other, moved: null });
  expect(told()[0]?.payload.connection).toBe(other);
});

it("drops an invitation when someone goes to another address by themselves", async () => {
  readiness = { status: "signed_in", instance_id, ...alex };
  window.history.replaceState(null, "", "/join");
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  const field = await screen.findByLabelText("Invitation link");
  await user.type(field, `/join#31108e43-d4aa-4ba6-ab61-9c76638ac3f9.${secret}{Enter}`);
  await user.click(await button("Connections"));
  const south = "https://south.example.test";
  installed[south] = "31108e43-d4aa-4ba6-ab61-9c76638ac3f8";
  readiness = { status: "claimed", instance_id: installed[south] };
  await user.click(await button("Connect another"));
  await user.click(await button(/^It already runs somewhere/));
  await user.type(await screen.findByLabelText(one), south + "{Enter}");
  expect(await screen.findByText("https://south.example.test")).toBeTruthy();
  await user.click(await screen.findByRole("link", { name: "Join or create a workspace" }));
  expect(await screen.findByLabelText("Invitation link")).toBeTruthy();
  await user.click(screen.getByRole("link", { name: "Create a workspace" }));
  expect(await screen.findByText("Sign in to create a workspace")).toBeTruthy();
  expect(told()).toEqual([]);
});

it("takes a password itself and says it to nobody else", async () => {
  giveLocks();
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  answers["/api/sign-in"] = wrong;
  await type(user, "Username or email", "alex");
  await type(user, "Password", password + "{Enter}");
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toMatch(/Check your username or email and your password/);
  answers["/api/sign-in"] = { status: 204 };
  signedIn();
  await user.click(await button("Sign in"));
  expect(await screen.findByText("No workspaces yet")).toBeTruthy();
  expect(sent(password)).toEqual(["/api/sign-in", "/api/sign-in"]);
  for (const { payload } of made("request")) expect(payload.connection).toBe(office.id);
  expect(JSON.stringify([localStorage, sessionStorage])).not.toContain(password);
  expect(made("open_page")).toEqual([]);
  expect(made("open_instance")).toEqual([]);
});

it.each([
  ["storage", /Unlock the system keychain/],
  ["unreachable", /Check your connection and that it is running/],
  ["unavailable", /Check your connection and that it is running/],
])("says what to do when a sign-in ends with %s", async (code, next) => {
  giveLocks();
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  answers["/api/sign-in"] = code;
  await type(user, "Username or email", "alex");
  const field = await type(user, "Password", password + "{Enter}");
  expect((await screen.findByRole("alert")).textContent).toMatch(next);
  // They try again without typing it again.
  expect(field.value).toBe(password);
});

it("creates the first account with a setup link, which is spent only then", async () => {
  known = [];
  readiness = { status: "setup_required", instance_id };
  operates = true;
  giveLocks();
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.click(await button(/^On a server/));
  const link = `${address}/setup#${instance_id}.${secret}`;
  const field = await type(user, "Setup link or address", link.slice(0, -4) + "{Enter}");
  expect((await screen.findByRole("alert")).textContent).toMatch(/whole setup link/);
  expect(made("connect")).toEqual([]);
  await user.clear(field);
  await user.type(field, link + "{Enter}");
  await screen.findByRole("heading", { name: "Create your account" });
  expect(
    screen.getByText(/^On office\.example\.test\. You will be its administrator/),
  ).toBeTruthy();
  expect(screen.queryByLabelText("Setup code")).toBeNull();
  // Looking changes nothing, and only the address left this page.
  expect(made("connect")).toEqual([{ command: "connect", payload: { address, moved: null } }]);
  expect(sent(secret)).toEqual([]);

  answers["/api/claim"] = { status: 403, body: { error: "invalid_code" } };
  await type(user, "Username", "alex");
  await type(user, "Email address", "alex@example.test");
  await type(user, "Password", password + "{Enter}");
  const code = await screen.findByLabelText("Setup code");
  expect((await screen.findByRole("alert")).textContent).toMatch(/Get a new one/);
  expect(sent(secret)).toEqual(["/api/claim"]);
  await user.type(code, "another code");
  answers["/api/claim"] = { status: 204 };
  readiness = { status: "resume_setup", instance_id, ...alex };
  await user.click(await button("Create account"));
  await screen.findByRole("heading", { name: "Name your workspace" });
  expect(sent("another code")).toEqual(["/api/claim"]);
});

it("signs in to an instance that someone else has set up meanwhile", async () => {
  const user = userEvent.setup();
  known = [];
  render(<SnowblocksApp />);
  await user.click(await button(/^It already runs somewhere/));
  await type(user, one, `${address}/setup#${instance_id}.${secret}{Enter}`);
  expect((await screen.findByRole("alert")).textContent).toMatch(
    /set up already\. Sign in, or ask/,
  );
  await button("Sign in");
  expect(sent(secret)).toEqual([]);
});

it("creates an account for whoever was invited, and joins with it", async () => {
  giveLocks();
  const user = userEvent.setup();
  known = [];
  render(<SnowblocksApp />);
  await user.click(await button(/^It already runs somewhere/));
  answers["/api/invitations/preview"] = {
    status: 200,
    body: { status: "open", workspace_name: "North", invited_by: alex, role: "editor" },
  };
  await type(user, one, invitation(address) + "{Enter}");
  await screen.findByRole("heading", { name: "Join North" });
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Username")));
  await type(user, "Username", "bea");
  await type(user, "Email address", "bea@example.test");
  await type(user, "Password", password);
  // The answer got lost. The same form again signs them in, so it is the same.
  answers["/api/invitations/join"] = "unreachable";
  await user.click(await button("Create account and join"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/Check your connection/);
  answers["/api/invitations/join"] = {
    status: 409,
    body: { error: "invitation_used" },
  };
  await user.click(await button("Create account and join"));
  await screen.findByRole("heading", { name: "This invitation was already used" });
  expect(screen.getByText(/sign in with the account you used.*ask for a new link/)).toBeTruthy();
  await button("Sign in");
  const forms = made("request")
    .filter(({ payload }) => payload.path === "/api/invitations/join")
    .map(({ payload }) => (JSON.parse(payload.body as string) as { form: string }).form);
  expect(forms).toHaveLength(2);
  expect(forms[0]).toBe(forms[1]);
  expect(made("open_page")).toEqual([]);
});

it("sets a new password with a link that someone pastes", async () => {
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.click(await screen.findByRole("link", { name: "Forgot your password?" }));
  const label = "Link for a new password";
  const link = `${address}/reset#${instance_id}.${secret}`;
  await type(user, label, link.slice(0, -1) + "{Enter}");
  expect((await screen.findByRole("alert")).textContent).toMatch(/isn’t a whole link/);
  expect(sent(secret.slice(0, 20))).toEqual([]);
  answers["/api/password/link"] = { status: 200, body: { username: "alex", name: "Alex Doe" } };
  answers["/api/password/reset"] = { status: 204 };
  await type(user, label, link + "{Enter}");
  await type(user, "New password", password + "{Enter}");
  await screen.findByRole("heading", { name: "Your new password is set" });
  expect(sent(password)).toEqual(["/api/password/reset"]);
  // It signs nobody in, so they type the new one.
  await button("Sign in");
});

it("takes a link for a new password in the field of the first screen, and another instance's", async () => {
  const other = "https://north.example.test";
  installed[other] = theirs;
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.click(await button("Connections"));
  await user.click(await button("Connect another"));
  await user.click(await button(/^It already runs somewhere/));
  answers["/api/password/link"] = { status: 200, body: { username: "alex", name: "Alex Doe" } };
  await type(user, one, `Here: <${address}/reset#${instance_id}.${secret}>.{Enter}`);
  await screen.findByLabelText("New password");
  expect(made("connect")).toEqual([]);
  await user.click(await screen.findByRole("link", { name: "Back to Snowblocks" }));
  await user.click(await screen.findByRole("link", { name: "Forgot your password?" }));
  calls = [];
  await type(user, "Link for a new password", `${other}/reset#${theirs}.${secret}{Enter}`);
  await screen.findByRole("heading", { name: "This link is for another Snowblocks" });
  expect(sent(secret)).toEqual([]);
  readiness = { status: "claimed", instance_id: theirs };
  await user.click(await button("Connect to north.example.test"));
  await screen.findByRole("heading", { name: "Set a new password" });
  expect(made("request").at(-1)?.payload.connection).toBe(other);
});

it("sends an administrator without a workspace to the browser to help someone", async () => {
  readiness = { status: "signed_in", instance_id, ...alex };
  operates = true;
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  expect(await screen.findByText("No workspaces yet")).toBeTruthy();
  await user.click(await button("Account"));
  const accounts = within(await screen.findByRole("region", { name: "Accounts" }));
  // Without a workspace there is no Settings to go to.
  expect(accounts.queryByText(/Settings/)).toBeNull();
  await user.click(accounts.getByRole("button", { name: "Open in browser" }));
  expect(made("open_instance").map((call) => call.payload)).toEqual([{ connection: office.id }]);
  expect(document.querySelector("input")).toBeNull();
});

it("lets the person choose another instance before this one is set up", async () => {
  readiness = { status: "setup_required", instance_id };
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await screen.findByLabelText("Setup code");
  // Looking at the others and coming back changes nothing.
  await user.click(await button("Connections"));
  await user.click(await button("Back"));
  await user.click(await button("Connections"));
  await user.click(await button("Connect another"));
  await user.click(await button(/^It already runs somewhere/));
  const next = "http://127.0.0.1:3101";
  installed[next] = "31108e43-d4aa-4ba6-ab61-9c76638ac3f9";
  readiness = { status: "claimed", instance_id: installed[next] };
  await type(user, one, next);
  await user.click(await button("Continue"));
  expect(await button("Sign in")).toBeTruthy();
  expect(screen.queryByText(/Another Snowblocks answers/)).toBeNull();
});

const theirs = "31108e43-d4aa-4ba6-ab61-9c76638ac3f9";

it("warns before using a replacement at a remembered address", async () => {
  known = [{ ...office, instance: theirs }];
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  expect(await screen.findByText(/^Another Snowblocks answers/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Sign in/ })).toBeNull();
  await user.click(await button("Use the new one"));
  expect(await button("Sign in")).toBeTruthy();
  expect(known).toEqual([{ id: "next", address, instance: instance_id }]);
});

it("takes over what an earlier version of the app remembered", async () => {
  known = [{ ...office, instance: null }];
  localStorage.setItem(`snowblocks:instance:${address}`, theirs);
  render(<SnowblocksApp />);
  expect(await screen.findByText(/^Another Snowblocks answers/)).toBeTruthy();
  expect(known[0]?.instance).toBe(theirs);
  expect(localStorage.length).toBe(0);
});

it("says that an instance it knows is at a new address, and lets the person decide", async () => {
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  const connect = async () => {
    await user.click(await button("Connections"));
    await user.click(await button("Connect another"));
    await user.click(await button(/^It already runs somewhere/));
    const field = await screen.findByLabelText(one);
    await user.type(field, "https://new.example.test{Enter}");
    await screen.findByRole("heading", { name: "You already use this Snowblocks" });
  };
  await connect();
  await user.click(await button("Keep office.example.test"));
  await button("Sign in");
  expect(known).toEqual([office]);
  await connect();
  await user.click(await button("Use new.example.test from now on"));
  await button("Sign in");
  expect(known.map((c) => c.address)).toEqual(["https://new.example.test"]);
});

it("opens a pasted workspace link in the connection it is for, without asking its address", async () => {
  known = [office, { id: "north", address: "https://north.example.test", instance: theirs }];
  current = "north";
  listed = true;
  readiness = { status: "signed_in", instance_id, ...alex };
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.click(await button("Connections"));
  await user.click(await button("Connect another"));
  await user.click(await button(/^It already runs somewhere/));
  const page = `/instances/${instance_id}/workspaces/${north.workspace_id}?page=help`;
  await user.type(await screen.findByLabelText(one), `https://old.example.test${page}{Enter}`);
  await screen.findByRole("tab", { name: "Getting around", selected: true });
  expect(made("connect")).toEqual([]);
  expect(made("select_connection").at(-1)?.payload).toEqual({ connection: office.id });
});

it("forgets a connection with all that names it, and says when its session may be open", async () => {
  localStorage.setItem(`snowblocks:last:${instance_id}:x`, north.workspace_id);
  sessionStorage.setItem(`snowblocks:layout:${instance_id}:x:y`, "{}");
  localStorage.setItem(`snowblocks:last:${theirs}:x`, north.workspace_id);
  known = [office, { id: "north", address: "https://north.example.test", instance: theirs }];
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.click(await button("Connections"));
  await user.click(await button("Forget office.example.test"));
  await user.click(await button("Cancel"));
  expect(made("forget_connection")).toEqual([]);
  await user.click(await button("Forget office.example.test"));
  failure.forget_connection = "storage";
  await user.click(await button("Forget"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/keychain/);
  delete failure.forget_connection;
  await user.click(await button("Forget"));
  await screen.findByText("office.example.test is forgotten.");
  expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  expect(Object.keys(localStorage)).toEqual([`snowblocks:last:${theirs}:x`]);
  expect(Object.keys(sessionStorage)).toEqual([]);
});

it("goes on without a connection that another run of the app forgot", async () => {
  render(<SnowblocksApp />);
  await button("Sign in");
  known = [];
  window.dispatchEvent(new Event("focus"));
  await screen.findByRole("heading", { name: "Where should Snowblocks run?" });
});

it("says when a block could not open, whichever attempt answers last", async () => {
  listed = true;
  readiness = { status: "signed_in", instance_id, ...alex };
  const page = `/instances/${instance_id}/workspaces/${north.workspace_id}`;
  window.history.replaceState(null, "", `${page}?page=block-${sales.block_id}`);
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  const open = await screen.findByRole("link", { name: "Open Sales" });
  // Showing or restoring the block launches nothing.
  expect(made("open_page")).toEqual([]);
  // Tauri rejects with the host's plain error code.
  // oxlint-disable-next-line prefer-promise-reject-errors
  launching = () => Promise.reject("browser");
  await user.click(open);
  expect(made("open_page")[0]?.payload).toEqual({ url: sales.destination });
  expect((await screen.findByRole("alert")).textContent).toMatch(/could not open your browser/i);
  let fail = () => {};
  launching = () =>
    new Promise((_, reject) => {
      // oxlint-disable-next-line prefer-promise-reject-errors
      fail = () => reject("browser");
    });
  await user.click(open);
  expect(screen.queryByRole("alert")).toBeNull();
  // The first attempt fails after the next one has worked.
  launching = undefined;
  await user.click(open);
  fail();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(made("open_page")).toHaveLength(3);
});

it("says when the setup guide could not open", async () => {
  known = [];
  failure.open_page = "browser";
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.click(await button(/^On a server/));
  await user.click(await screen.findByRole("link", { name: "Read the setup guide" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/could not open your browser/i);
});

/** An edit that nobody answered, with its form closed. */
async function unanswered(user: ReturnType<typeof userEvent.setup>) {
  listed = true;
  readiness = { status: "signed_in", instance_id, ...alex };
  render(<SnowblocksApp />);
  await user.click(await button(/^Sales, opens/));
  await user.click(await button("Edit"));
  const field = await screen.findByLabelText("Name");
  await user.clear(field);
  await user.type(field, "Clients{Enter}");
  await screen.findByText(/Could not confirm/);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}
const loses = "1 change may not be saved. This device forgets it if you go on.";

it("says what someone would lose wherever a connection or a session is given up", async () => {
  const user = userEvent.setup();
  await unanswered(user);
  await user.click(await button("Settings"));
  await button("Log out this device");
  await screen.findByText(loses);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  await user.click(await button(/, Switch workspace$/));
  await user.click(await screen.findByRole("menuitem", { name: "Connections" }));
  await button(/^office.example.test.*1 change may not be saved$/);
  expect(document.body.textContent).not.toContain("not saved yet");
  await user.click(await button("Forget office.example.test"));
  await screen.findByText(loses);
  await user.click(await button("Cancel"));
  await user.click(await button("New address for office.example.test"));
  await screen.findByText(loses);
  await user.click(await button("Back"));
  await user.click(await button("Connect another"));
  await user.click(await button(/^It already runs somewhere/));
  await user.type(await screen.findByLabelText(one), "https://new.example.test{Enter}");
  await screen.findByRole("heading", { name: "You already use this Snowblocks" });
  await screen.findByText(loses);
}, 20_000);

it("says it also where the app has to restart to go on", async () => {
  const user = userEvent.setup();
  machine = { condition: "missing", address: null, done: 0, trouble: null };
  await unanswered(user);
  await user.click(await button(/, Switch workspace$/));
  await user.click(await screen.findByRole("menuitem", { name: "Connections" }));
  await user.click(await button("Connect another"));
  await user.click(await button(/^It already runs somewhere/));
  expect(screen.queryByText(loses)).toBeNull();
  failure.connect = "client_too_old";
  await user.type(await screen.findByLabelText(one), "https://new.example.test{Enter}");
  await screen.findByText(/^This app is too old/);
  await screen.findByText(loses);
  await user.click(await button("Back"));
  failure.set_up_machine = { error: "newer_version", message: "For whoever types commands." };
  await user.click(await button(/^On this machine/));
  await screen.findByText(/^A newer version/);
  await screen.findByText(loses);
}, 20_000);

it("says so when another run of the app has just connected to the new one", async () => {
  known = [{ ...office, instance: theirs }];
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await screen.findByText(/^Another Snowblocks answers/);
  failure.trust_instance = "known";
  await user.click(await button("Use the new one"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/already has a connection/);
  // Now this run knows it too, and offers the way there.
  delete failure.trust_instance;
  known = [...known, { id: "new", address: "https://new.example.test", instance: instance_id }];
  window.dispatchEvent(new Event("focus"));
  await button("Open new.example.test");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("keeps an open form while another installation answers", async () => {
  listed = true;
  readiness = { status: "signed_in", instance_id, ...alex };
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.click(await button(/^Sales, opens/));
  await user.click(await button("Edit"));
  const field = await screen.findByLabelText<HTMLInputElement>("Name");
  await user.clear(field);
  await user.type(field, "Typed for ten minutes");
  // The host notices before it sends anything.
  readiness = { status: "claimed", instance_id: theirs };
  replaced = true;
  await user.keyboard("{Enter}");
  await screen.findByText(/Could not confirm/);
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Typed for ten minutes");
  // Once it is closed there is nothing to lose but the change, which waits for the person.
  await user.keyboard("{Escape}");
  await screen.findByRole("heading", { name: /^Another Snowblocks answers/ }, { timeout: 15_000 });
  await screen.findByText(loses);
}, 25_000);

const appTooOld = "This app is too old for this instance";
const serverTooOld = "This instance is too old for this app";

it.each([
  ["client_too_old", appTooOld, /Until the app is updated/],
  ["server_too_old", serverTooOld, /administrator of the instance to update/],
] as const)("says who has to update what before anyone signs in: %s", async (side, title, next) => {
  misfit = side;
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await screen.findByRole("heading", { name: title });
  expect(screen.getByText(next)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Sign in/ })).toBeNull();
  // It is neither an outage nor a server that works as it should.
  expect(screen.queryByText(/unavailable|reachable/i)).toBeNull();
  // Once that is done, they go on from here.
  misfit = undefined;
  await user.click(await button("Retry"));
  expect(await button("Sign in")).toBeTruthy();
});

it("says so when a sign-in is about to begin, and when someone enters an address", async () => {
  giveLocks();
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await button("Sign in");
  misfit = "server_too_old";
  await type(user, "Username or email", "alex");
  await type(user, "Password", password + "{Enter}");
  await screen.findByRole("heading", { name: serverTooOld });
  await user.click(await button("Connections"));
  await user.click(await button("Connect another"));
  await user.click(await button(/^It already runs somewhere/));
  for (const [side, message] of [
    ["client_too_old", /^This app is too old.* Update the app, then try again/],
    ["server_too_old", /^This instance is too old.* Ask an administrator/],
  ] as const) {
    failure.connect = side;
    const field = await screen.findByLabelText(one);
    await user.clear(field);
    await user.type(field, "https://south.example.test{Enter}");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(message));
  }
});

it("keeps an open form when the instance does not accept this app any more", async () => {
  listed = true;
  readiness = { status: "signed_in", instance_id, ...alex };
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.click(await button(/^Sales, opens/));
  await user.click(await button("Edit"));
  const field = await screen.findByLabelText<HTMLInputElement>("Name");
  await user.clear(field);
  await user.type(field, "Typed for ten minutes");
  misfit = "client_too_old";
  await user.keyboard("{Enter}");
  await screen.findByText(/Could not confirm/);
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Typed for ten minutes");
  await user.keyboard("{Escape}");
  await screen.findByRole("heading", { name: appTooOld }, { timeout: 15_000 });
  // Closing the app to update it takes the change along.
  await screen.findByText(/^1 change may not be saved/);
  // The page found out once, and does not go on asking.
  const asked = made("request").length;
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(made("request")).toHaveLength(asked);
}, 25_000);

it("keeps an open form while the instance is being updated", async () => {
  // The page hears of it from the feed, which one window at a time asks.
  giveLocks();
  answers[`/api/workspaces/${north.workspace_id}/blocks/changes`] = "unreachable";
  const own = "http://127.0.0.1:7669";
  known = [{ id: "own", address: own, instance: instance_id }];
  current = "own";
  listed = true;
  signedIn();
  const state = { address: own, done: 0, starts_at_login: true, trouble: null };
  machine = { ...state, condition: "running" };
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.click(await button(/^Sales, opens/));
  await user.click(await button("Edit"));
  const field = await screen.findByLabelText<HTMLInputElement>("Name");
  await user.clear(field);
  await user.type(field, "Typed for ten minutes");
  readiness = { status: "updating", database: "ready" };
  machine = { ...state, condition: "updating" };
  await screen.findByText("Snowblocks is being updated", {}, { timeout: 10_000 });
  // While the new version starts nobody answers, and the app looks at this machine.
  failure.request = "unreachable";
  const looks = made("look_at_machine").length;
  await waitFor(() => expect(made("look_at_machine").length).toBeGreaterThan(looks + 1), {
    timeout: 5000,
  });
  expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Typed for ten minutes");
  delete failure.request;
  signedIn();
  machine = { ...state, condition: "running" };
  await screen.findByText("Snowblocks is back");
  expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Typed for ten minutes");
}, 25_000);

it("says that this machine is being updated when it opens, and goes on by itself", async () => {
  const own = "http://127.0.0.1:7669";
  known = [{ id: "own", address: own, instance: instance_id }];
  current = "own";
  listed = true;
  signedIn();
  const state = { address: own, done: 0, starts_at_login: true, trouble: null };
  machine = { ...state, condition: "updating" };
  render(<SnowblocksApp />);
  await screen.findByRole("heading", { name: "Snowblocks is being updated" });
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  machine = { ...state, condition: "running" };
  await screen.findByRole("button", { name: /^North.*Switch workspace$/ });
});

it("offers to go on with an update of this machine that does not end", async () => {
  const own = "http://127.0.0.1:7669";
  known = [{ id: "own", address: own, instance: instance_id }];
  current = "own";
  const trouble = { error: "updating", message: "For whoever types commands." };
  machine = { address: own, done: 0, starts_at_login: true, trouble, condition: "updating" };
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    render(<SnowblocksApp />);
    await screen.findByRole("heading", { name: "Snowblocks is being updated" });
    await vi.advanceTimersByTimeAsync(9 * 60_000);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    await screen.findByText("The update takes much longer than it should. Try again.");
    await screen.findByRole("button", { name: "Try again" });
  } finally {
    vi.useRealTimers();
  }
});

it("says that one thing needs a newer server, and the rest goes on", async () => {
  listed = true;
  lacking = "/api/sessions";
  readiness = { status: "signed_in", instance_id, ...alex };
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await button(/^Sales, opens/);
  const notice = () => screen.queryByRole("region", { name: "Needs a newer server" });
  expect(notice()).toBeNull();
  await user.click(await button("Settings"));
  await waitFor(() => expect(notice()).toBeTruthy());
  expect(notice()!.textContent).toMatch(/administrator of office\.example\.test/);
  await user.click(within(notice()!).getByRole("button", { name: "Dismiss" }));
  expect(notice()).toBeNull();
  // The window they asked in stays, and so does everything behind it.
  await screen.findByRole("dialog");
  await user.keyboard("{Escape}");
  await user.click(await button(/^Sales, opens/));
  await screen.findByRole("heading", { name: "Sales" });
});

it.each([
  ["client_too_old", /^south\.example\.test.*Needs a newer app/],
  ["server_too_old", /^south\.example\.test.*Its server needs an update/],
] as const)("says of an instance beside this one which side is too old: %s", async (side, name) => {
  known = [office, { id: "south", address: "https://south.example.test", instance: theirs }];
  misfit = side;
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.click(await button("Connections"));
  expect(await button(name)).toBeTruthy();
});

const layoutOf = (membership: string, workspace = north.workspace_id) =>
  `snowblocks:layout:${instance_id}:${alex.account_id}:${workspace}:${membership}`;

it("starts afresh for whoever comes back as a new member", async () => {
  listed = true;
  readiness = { status: "signed_in", instance_id, ...alex };
  const tab = { id: "one", step: "s", place: "help", back: [], forward: [] };
  const old = { tabs: [tab], active: "one", recent: ["help"], width: 300 };
  const other = `snowblocks:layout:${instance_id}:${alex.account_id}`;
  // From a membership that ended, from before memberships were noted, and of another account.
  localStorage.setItem(layoutOf("e2b7d0a4-53d7-4601-8702-c82cee7818ba"), JSON.stringify(old));
  localStorage.setItem(`${other}:${north.workspace_id}`, JSON.stringify(old));
  localStorage.setItem(`snowblocks:layout:${instance_id}:x:y:z`, "{}");
  render(<SnowblocksApp />);
  await screen.findByRole("tab", { name: "Home", selected: true });
  expect(screen.queryByRole("tab", { name: "Getting around" })).toBeNull();
  await waitFor(() =>
    expect(Object.keys(localStorage).filter((k) => k.startsWith("snowblocks:layout:"))).toEqual(
      expect.arrayContaining([
        layoutOf(north.membership_id),
        `snowblocks:layout:${instance_id}:x:y:z`,
      ]),
    ),
  );
  expect(Object.keys(localStorage).filter((k) => k.startsWith("snowblocks:layout:"))).toHaveLength(
    2,
  );
});

it("shows the theme that an account chose, and starts with it the next time", async () => {
  listed = true;
  readiness = { status: "signed_in", instance_id, ...alex };
  localStorage.setItem(`snowblocks:theme:${instance_id}:${alex.account_id}`, "dark");
  // Of whoever was here before.
  localStorage.setItem("snowblocks:theme", "light");
  const user = userEvent.setup();
  const { dataset } = document.documentElement;
  const { unmount } = render(<SnowblocksApp />);
  const account = await button("alex, account menu");
  expect(dataset["theme"]).toBe("dark");
  await user.click(account);
  await user.click(await screen.findByRole("menuitem", { name: "Light theme" }));
  expect(dataset["theme"]).toBe("light");
  unmount();
  delete dataset["theme"];
  // @ts-expect-error A plain script, which has no types.
  await import("../public/theme.js");
  expect(dataset["theme"]).toBe("light");
});

it("keeps Back and Forward in a narrow window", async () => {
  listed = true;
  readiness = { status: "signed_in", instance_id, ...alex };
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await button("Home");
  const bar = within(screen.getByRole("tabpanel"));
  expect(bar.queryByRole("button", { name: "Back" })).toBeNull();
  wide(480);
  try {
    const step = (name: string) => bar.getByRole<HTMLButtonElement>("button", { name });
    expect(step("Back").disabled).toBe(true);
    await user.click(await button("Open navigation"));
    const menu = within(await screen.findByRole("dialog", { name: "Navigation" }));
    await user.click(menu.getByRole("button", { name: "Help" }));
    await user.click(menu.getByRole("button", { name: "Keyboard shortcuts" }));
    await screen.findByRole("heading", { name: "Keyboard shortcuts" });
    await user.click(step("Back"));
    await button(/Switch workspace/);
    await user.click(step("Forward"));
    await screen.findByRole("heading", { name: "Keyboard shortcuts" });
    expect(step("Forward").disabled).toBe(true);
  } finally {
    wide(1024);
  }
});
