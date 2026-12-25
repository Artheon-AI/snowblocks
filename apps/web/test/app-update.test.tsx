import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it } from "vitest";

import { SnowblocksApp } from "@/app";
import { holdOnly } from "@/lib/held-link";

const instance = "156c4f4a-53d7-4601-8702-c82cee7818ba";
let known: object[];
let asked: string[];
/** What the host found when it looked for a newer version. */
let update: object | Promise<object>;

beforeEach(() => {
  known = [{ id: "office", address: "https://office.example.test", instance }];
  asked = [];
  localStorage.clear();
  holdOnly();
  window.history.replaceState(null, "", "/");
  Object.defineProperty(globalThis, "__SNOWBLOCKS_DESKTOP__", {
    value: "macos",
    configurable: true,
  });
  // Stands in for the native host, in front of an instance that does not accept this app any more.
  mockIPC((command) => {
    asked.push(command);
    if (command === "connections")
      return { connections: known, current: known.length ? "office" : null };
    if (command === "get_update") return update;
    if (command === "look_at_machine")
      return known.length ? null : { condition: "missing", address: null, done: 0, trouble: null };
    // The host rejects with its plain code.
    // oxlint-disable-next-line prefer-promise-reject-errors
    if (["request", "connect"].includes(command)) return Promise.reject("client_too_old");
    if (command === "set_up_machine")
      // oxlint-disable-next-line prefer-promise-reject-errors
      return Promise.reject({ error: "newer_version", message: "For whoever types commands." });
    return null;
  });
});
afterEach(() => {
  cleanup();
  clearMocks();
  Reflect.deleteProperty(globalThis, "__SNOWBLOCKS_DESKTOP__");
});

const button = (name: string) => screen.findByRole("button", { name });

it("gets the newer version and restarts the app once somebody wants to", async () => {
  let arrive: (update: object) => void;
  update = new Promise((resolve) => (arrive = resolve));
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await screen.findByRole("heading", { name: "This app is too old for this instance" });
  await screen.findByText(/^Getting the newest version/);
  expect(screen.queryByRole("button", { name: "Restart the app" })).toBeNull();
  arrive!({ state: "ready", version: "0.2.0" });
  await screen.findByText("Version 0.2.0 of the app is ready.");
  expect(asked).not.toContain("restart_to_update");
  await user.click(await button("Restart the app"));
  await waitFor(() => expect(asked).toContain("restart_to_update"));
});

it("says how to update an app that somebody else looks after", async () => {
  update = {
    state: "by_hand",
    command: "brew upgrade --cask snowblocks-app",
    page: "https://releases.example.test/latest",
  };
  render(<SnowblocksApp />);
  await screen.findByText("brew upgrade --cask snowblocks-app");
  await button("Copy the command");
  expect(screen.queryByRole("link", { name: "Download the app" })).toBeNull();
});

it("leads to the download where the app cannot replace itself", async () => {
  update = { state: "by_hand", command: null, page: "https://releases.example.test/latest" };
  render(<SnowblocksApp />);
  const link = await screen.findByRole("link", { name: "Download the app" });
  expect(link.getAttribute("href")).toBe("https://releases.example.test/latest");
});

it("looks again with Retry when there was none, or it did not arrive", async () => {
  update = { state: "failed", message: "GitHub did not answer." };
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  expect((await screen.findByRole("alert")).textContent).toContain("GitHub did not answer.");
  update = { state: "current" };
  await user.click(await button("Retry"));
  await screen.findByText(/^There is no newer version of the app yet/);
  update = { state: "ready", version: "0.2.0" };
  await user.click(await button("Retry"));
  await button("Restart the app");
});

it("offers it also to whoever enters an address or sets up this machine", async () => {
  known = [];
  update = { state: "ready", version: "0.2.0" };
  const user = userEvent.setup();
  render(<SnowblocksApp />);
  await user.click(await screen.findByRole("button", { name: /^It already runs somewhere/ }));
  await user.type(
    await screen.findByLabelText("Invitation or address"),
    "https://south.example.test{Enter}",
  );
  expect((await screen.findByRole("alert")).textContent).toMatch(/^This app is too old/);
  await button("Restart the app");
  await user.click(await button("Back"));
  await user.click(await screen.findByRole("button", { name: /^On this machine/ }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/^A newer version/);
  await button("Restart the app");
});
