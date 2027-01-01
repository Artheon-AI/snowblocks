import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";

import { button, leave, openApp, prepare, settled, title } from "./app";
import { type Instance, reply, sales, south } from "./instance";

let instance: Instance;
beforeEach(() => void (instance = prepare()));
afterEach(leave);
const open = (page?: string, path?: string) => openApp(instance, page, path);

const tile = () => screen.queryByRole("button", { name: "Get started" });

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

it("does not count an app that someone added for themselves as the workspace's first", async () => {
  instance.blocks = [{ ...sales, personal: true }];
  open("start");
  await title("Add the apps you use, to do");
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

it("opens the trash from search for an Editor, and offers it to no Viewer", async () => {
  instance.role = "editor";
  const user = open();
  await user.click(await button("Search North"));
  await user.type(await screen.findByRole("combobox"), "trash");
  await user.click(await screen.findByRole("option", { name: /^Open the trash/ }));
  await screen.findByRole("dialog", { name: "Trash" });
  cleanup();
  localStorage.clear();
  instance.role = "viewer";
  const viewer = open();
  await viewer.click(await button("Search North"));
  await viewer.type(await screen.findByRole("combobox"), "trash");
  await settled();
  expect(screen.queryByRole("option", { name: /^Open the trash/ })).toBeNull();
});
