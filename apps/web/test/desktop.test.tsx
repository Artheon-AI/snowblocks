import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it } from "vitest";

import { SnowblocksApp } from "@/app";

const instance_id = "156c4f4a-53d7-4601-8702-c82cee7818ba";
const address = "https://office.example.test";
const north = {
  workspace_id: "4bd46cf4-2d3c-4a8f-9c0b-3d3f0f6d7a11",
  membership_id: "0c7f7d0e-6f0f-4f43-8a52-5f0a7cbb1f02",
  name: "North",
  role: "owner",
};
const crm = {
  block_id: "9f1b7c52-6a0e-4a67-8f0d-6f3f3d1c2b03",
  version: 1,
  name: "CRM",
  destination: "https://crm.example/",
  paint: "blue",
  glyph: null,
};
const alex = { account_id: "fbcc382d-6a48-437e-83c0-f320faf88b44", username: "alex" };
type Call = { command: string; payload: Record<string, unknown> };
let calls: Call[];
let saved: string | null;
let listed: boolean;
let readiness: Record<string, string>;
let answer: ((outcome: string) => void) | undefined;
let failure: Record<string, string>;
let opening: Promise<void> | undefined;
let reopening: Promise<void> | undefined;
let launching: (() => Promise<void>) | undefined;

beforeEach(() => {
  calls = [];
  saved = address;
  listed = false;
  readiness = { status: "claimed", instance_id };
  answer = undefined;
  failure = {};
  opening = undefined;
  reopening = undefined;
  launching = undefined;
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  Object.defineProperty(globalThis, "__SNOWBLOCKS_DESKTOP__", {
    value: "macos",
    configurable: true,
  });
  // Stands in for the native host, which has its own tests.
  mockIPC((command, payload) => {
    const args = payload as Record<string, string>;
    calls.push({ command, payload: args });
    // Tauri rejects with the host's plain error code.
    // oxlint-disable-next-line prefer-promise-reject-errors
    if (failure[command]) return Promise.reject(failure[command]);
    if (command === "connection") return { address: saved };
    if (command === "connect") return (saved = args.address!);
    if (command === "begin_sign_in") {
      const started = { id: "attempt", check: "2A8A BFA8" };
      return opening ? opening.then(() => started) : started;
    }
    if (command === "finish_sign_in")
      return new Promise((resolve) => {
        answer = resolve;
      });
    if (command === "reopen_sign_in") return reopening;
    if (command === "open_page") return launching?.();
    if (command !== "request") return null;
    const reply = (body: unknown, status = 200) => ({
      status,
      content_type: "application/json",
      body: JSON.stringify(body),
    });
    if (args.path === "/api/health") return reply({ status: "ok" });
    if (args.path === "/api/readiness") return reply(readiness);
    if (args.path === "/api/workspaces")
      return reply({ can_create: false, workspaces: listed ? [north] : [] });
    if (args.path === `/api/workspaces/${north.workspace_id}/open`) return reply(north);
    if (args.path === `/api/workspaces/${north.workspace_id}/blocks`)
      return reply({
        ...{ position: 1, mark: "first", restored: false },
        blocks: [crm],
        layout: { version: 0, entries: [], changed: {} },
      });
    if (args.path === "/api/sessions") return reply([]);
    return reply({ error: "forbidden" }, 403);
  });
});

afterEach(() => {
  cleanup();
  clearMocks();
  Reflect.deleteProperty(globalThis, "__SNOWBLOCKS_DESKTOP__");
});

const made = (command: string) => calls.filter((call) => call.command === command);
const button = (name: string | RegExp) => screen.findByRole("button", { name });

it("asks for an instance first and explains an address it cannot use", async () => {
  saved = null;
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  const field = await screen.findByLabelText("Instance address");
  expect(made("request")).toEqual([]);
  await user.clear(field);
  await user.type(field, "http://office.example.test");
  failure.connect = "insecure_address";
  await user.click(await button("Connect"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/https/i);
  expect(document.activeElement).toBe(field);
  delete failure.connect;
  await user.clear(field);
  await user.type(field, address);
  await user.click(await button("Connect"));
  expect(await screen.findByText(address)).toBeTruthy();
  expect(await button("Sign in with your browser")).toBeTruthy();
});

it("signs in through the system browser and never asks for a password", async () => {
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.click(await button("Sign in with your browser"));
  expect(await screen.findByText("2A8A BFA8")).toBeTruthy();
  expect(document.querySelector("input")).toBeNull();
  expect(made("begin_sign_in")).toEqual([
    { command: "begin_sign_in", payload: { instance: instance_id } },
  ]);
  await user.click(await button("Open browser again"));
  expect(made("reopen_sign_in")[0]?.payload).toEqual({ id: "attempt" });
  readiness = {
    status: "signed_in",
    instance_id,
    ...alex,
  };
  answer!("connected");
  expect(await screen.findByText("No workspaces yet")).toBeTruthy();
  for (const { payload } of made("request")) expect(payload.address).toBe(address);
});

it("cancels, reports each failure and lets the person try again", async () => {
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.click(await button("Sign in with your browser"));
  // The button that had the keyboard is gone, so the next step has it.
  expect(document.activeElement).toBe(
    await screen.findByRole("heading", { name: "Continue in your browser" }),
  );
  await user.click(await button("Cancel"));
  expect(document.activeElement).toBe(await button("Sign in with your browser"));
  expect(made("cancel_sign_in")[0]?.payload).toEqual({ id: "attempt" });
  answer!("cancelled");
  for (const [outcome, message] of [
    ["denied", /cancelled in the browser/i],
    ["expired", /expired/i],
    ["storage", /keychain/i],
    ["failed", /could not finish/i],
  ] as const) {
    await user.click(await button("Sign in with your browser"));
    await screen.findByText("2A8A BFA8");
    answer!(outcome);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(message));
  }
  for (const [code, message] of [
    ["browser", /^could not open your browser/i],
    ["unreachable", /^could not reach the instance/i],
  ] as const) {
    failure.begin_sign_in = code;
    await user.click(await button("Sign in with your browser"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(message));
  }
  delete failure.begin_sign_in;
  await user.click(await button("Sign in with your browser"));
  failure.reopen_sign_in = "moved";
  await user.click(await button("Open browser again"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/^this sign-in ended/i);
});

it("ignores a cancelled sign-in that ends while the next one opens", async () => {
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.click(await button("Sign in with your browser"));
  await user.click(await button("Cancel"));
  const late = answer!;
  let opened = () => {};
  opening = new Promise((resolve) => {
    opened = resolve;
  });
  await user.click(await button("Sign in with your browser"));
  late("failed");
  await new Promise((resolve) => setTimeout(resolve, 20));
  await user.click(await button("Opening your browser…"));
  expect(made("begin_sign_in")).toHaveLength(2);
  expect(screen.queryByRole("alert")).toBeNull();
  opened();
  expect(await screen.findByText("2A8A BFA8")).toBeTruthy();
});

it("opens the workspace when cancelling came too late", async () => {
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.click(await button("Sign in with your browser"));
  await user.click(await button("Cancel"));
  readiness = {
    status: "signed_in",
    instance_id,
    ...alex,
  };
  answer!("connected");
  expect(await screen.findByText("No workspaces yet")).toBeTruthy();
});

it("keeps setup in the browser and lets the person choose another instance", async () => {
  readiness = { status: "setup_required", instance_id };
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  failure.open_instance = "unreachable";
  await user.click(await button("Open in browser"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/^could not reach the instance/i);
  delete failure.open_instance;
  await user.click(await button("Open in browser"));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(made("open_instance")).toHaveLength(2);
  expect(document.querySelector("input")).toBeNull();
  await user.click(await button("Use another address"));
  await user.clear(await screen.findByLabelText("Instance address"));
  await user.click(await button("Back"));
  await user.click(await button("Use another address"));
  const field = await screen.findByLabelText("Instance address");
  await user.clear(field);
  await user.type(field, "http://127.0.0.1:3001");
  // A different address keeps its own remembered installation.
  readiness = { status: "claimed", instance_id: "31108e43-d4aa-4ba6-ab61-9c76638ac3f9" };
  await user.click(await button("Connect"));
  expect(await button("Sign in with your browser")).toBeTruthy();
  expect(screen.queryByText(/different instance/i)).toBeNull();
});

it("warns before using a replacement at a remembered address", async () => {
  localStorage.setItem(`snowblocks:instance:${address}`, "31108e43-d4aa-4ba6-ab61-9c76638ac3f9");
  render(<SnowblocksApp />);
  expect(await screen.findByText(/now serves a different instance/i)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Sign in/ })).toBeNull();
});

it("says when a block could not open, whichever attempt answers last", async () => {
  listed = true;
  readiness = { status: "signed_in", instance_id, ...alex };
  const page = `/instances/${instance_id}/workspaces/${north.workspace_id}`;
  window.history.replaceState(null, "", `${page}?page=block-${crm.block_id}`);
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  const open = await screen.findByRole("link", { name: "Open CRM" });
  // Showing or restoring the block launches nothing.
  expect(made("open_page")).toEqual([]);
  // Tauri rejects with the host's plain error code.
  // oxlint-disable-next-line prefer-promise-reject-errors
  launching = () => Promise.reject("browser");
  await user.click(open);
  expect(made("open_page")[0]?.payload).toEqual({ url: crm.destination });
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
  saved = null;
  failure.open_page = "browser";
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.click(await screen.findByRole("link", { name: "Read the setup guide" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/could not open your browser/i);
});

it("ignores a browser that fails to reopen after the person cancelled", async () => {
  const user = userEvent.setup();
  let fail = () => {};
  render(<SnowblocksApp />);
  await user.click(await button("Sign in with your browser"));
  reopening = new Promise((_, reject) => {
    // oxlint-disable-next-line prefer-promise-reject-errors
    fail = () => reject("browser");
  });
  await user.click(await button("Open browser again"));
  await user.click(await button("Cancel"));
  fail();
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.queryByRole("alert")).toBeNull();
  await user.click(await button("Sign in with your browser"));
  await screen.findByText("2A8A BFA8");
  expect(screen.queryByRole("alert")).toBeNull();
});
