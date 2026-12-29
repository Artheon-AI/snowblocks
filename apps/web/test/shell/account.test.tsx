import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";

import { wide } from "../viewport";
import { button, closed, item, leave, menu, openApp, prepare, title } from "./app";
import { type Instance, instance_id, south } from "./instance";

let instance: Instance;
beforeEach(() => void (instance = prepare()));
afterEach(leave);
const open = (page?: string, path?: string) => openApp(instance, page, path);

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
