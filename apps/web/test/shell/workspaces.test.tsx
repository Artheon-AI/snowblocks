import { createSnowblocksClient } from "@snowblocks/api-client";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it } from "vitest";

import { SnowblocksApp } from "@/app";
import { button, closed, item, leave, openApp, prepare, settled, title } from "./app";
import { address, type Instance, instance_id, north, reply, sales, south } from "./instance";

let instance: Instance;
beforeEach(() => void (instance = prepare()));
afterEach(leave);
const open = (page?: string, path?: string) => openApp(instance, page, path);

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
