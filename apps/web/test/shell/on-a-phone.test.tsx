import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";

import { wide } from "../viewport";
import { button, closed, item, leave, menu, openApp, prepare, title } from "./app";
import { type Instance, sales } from "./instance";

let instance: Instance;
beforeEach(() => void (instance = prepare()));
afterEach(leave);
const open = (page?: string, path?: string) => openApp(instance, page, path);

/** What is on the page and not in the title bar, which only wider windows show. */
const page = () => within(screen.getByRole("tabpanel"));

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
