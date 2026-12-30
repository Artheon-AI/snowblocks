import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";

import { button, closed, inSettings, leave, openApp, prepare, settled, title } from "./app";
import { address, type Instance, sales, south } from "./instance";

let instance: Instance;
beforeEach(() => void (instance = prepare()));
afterEach(leave);
const open = (page?: string, path?: string) => openApp(instance, page, path);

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
    await waitFor(() => {
      const switches = settings.getAllByRole("switch", { checked: true });
      const isLocked = (one: HTMLElement) => one.getAttribute("aria-disabled") === "true";
      expect(switches.map(isLocked), who).toEqual(switches.map(() => !manages));
    });
    const why = settings.queryByText(/^Only the Owner and Admins can change/);
    expect(!!why, who).toBe(!manages);
    cleanup();
  }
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
