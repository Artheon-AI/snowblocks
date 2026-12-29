import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";

import { button, inSettings, item, leave, openApp, prepare, settled, title } from "./app";
import { alex, type Instance, instance_id, north, reply, sales } from "./instance";

let instance: Instance;
beforeEach(() => void (instance = prepare()));
afterEach(leave);
const open = (page?: string, path?: string) => openApp(instance, page, path);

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

it("leaves moving a block to the rail", async () => {
  instance.blocks = [sales];
  open(`block-${sales.block_id}`);
  await button("Edit");
  expect(screen.queryByRole("button", { name: "Move" })).toBeNull();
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
