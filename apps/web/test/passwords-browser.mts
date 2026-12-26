import assert from "node:assert/strict";
import type { Browser, Page } from "playwright";

import { visitors } from "./invitations.mts";
import { asking, draw, fresh } from "./passwords.mts";
import { launch, workspacePassword } from "./support.mts";
import { expect, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Visitors = Awaited<ReturnType<typeof visitors>>;
export type Visitor = Awaited<ReturnType<Visitors["open"]>>;
export const type = async (page: Page, label: string, text: string) => {
  const field = page.getByLabel(label, { exact: true });
  await field.fill("");
  await field.pressSequentially(text, { delay: 5 });
  return field;
};
/** The instance does what is asked, and nobody hears of it. */
export const loseReply = (page: Page, operation: string, status = 204) =>
  page.route(
    `**/api/${operation}`,
    async (route) => {
      assert.equal((await route.fetch()).status(), status);
      await route.abort();
    },
    { times: 1 },
  );
export const focused = (page: Page, role: "button" | "heading" | "textbox", name: string) =>
  page.getByRole(role, { name, exact: true }).and(page.locator(":focus")).waitFor();

/** What an administrator does about an account is in the menu of its row. */
export async function choose({ page, button }: Visitor, person: string, item: string) {
  await button(`More for ${person}`).press("Enter");
  await page.getByRole("menuitem", { name: item, exact: true }).press("Enter");
}

/** People of one team who are signed in, or come back to be. */
export async function crowd(place: Visitors) {
  const { running, instance_id, origin, open } = place;
  const north = await (await signIn(running.url, instance_id, "alex")).enter("North");
  const address = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const enter = async (visitor: Visitor, name: string, password: string) => {
    await visitor.page.getByLabel("Username").fill(name);
    await visitor.page.getByLabel("Password", { exact: true }).fill(password);
    await visitor.button("Sign in").tap();
  };
  return {
    ...{ address, enter },
    come: async (name: string, width: number, height: number) => {
      const visitor = await open(width, height);
      await visitor.page.goto(address);
      await visitor.signIn(name);
      await visitor.titled("North");
      return visitor;
    },
    settings: async ({ page, button }: Visitor, scope: string) => {
      if ((page.viewportSize()?.width ?? 0) < 640) await button("Open navigation").tap();
      await button("Settings").tap();
      await button(scope).tap();
    },
  };
}

/** One browser changes the password while others watch, and an administrator helps out. */
export async function browserPasswords(database: Postgres, browser: Browser) {
  const place = await visitors(database, browser, "passwords-browser");
  const { running, instance_id, origin, forgets } = place;
  const ask = asking(running.url, instance_id);
  const { come, settings, enter } = await crowd(place);
  const [alex, cam, phone] = await Promise.all([
    ...[come("alex", 1200, 900), come("cam", 1200, 900), come("cam", 320, 640)],
  ] as const);
  const bea = await ask.enter("bea");

  // A wrong password is said at its field.
  await settings(cam, "You");
  await cam.button("Change password").press("Enter");
  const dialog = cam.page.getByRole("alertdialog", { name: "Change your password" });
  await type(cam.page, "Current password", "not my password");
  await (await type(cam.page, "New password", fresh)).press("Enter");
  await dialog.getByRole("alert").getByText("This isn’t your current password.").waitFor();
  await type(cam.page, "Current password", workspacePassword);
  assert.equal(await phone.page.getByRole("heading", { name: "North" }).count(), 1);

  // The reply is lost after it was saved. The phone hears of it at once, and is told why.
  await loseReply(cam.page, "account/password");
  await (await type(cam.page, "New password", fresh)).press("Enter");
  await dialog
    .getByText("Could not confirm the change. Try the same again. It isn’t made twice.")
    .waitFor();
  await phone.says("Your session ended. Sign in again.");
  await phone.says("You were logged out on this device, or your password changed.");
  await cam.button("Change password").last().press("Enter");
  await cam.says("Your password is changed. You’re logged out everywhere else.");
  await cam.says("You changed your password");
  assert.equal(await cam.page.getByText("You changed your password").count(), 1);
  // The question stays until the list of sessions is new, and hides what is behind it.
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await cam.button(/^Log out/).count(), 1, "A session that ended is still listed");
  assert(await ask.works(bea), "Someone else was signed out");

  // The address needs the password too.
  await cam.button("Change email address").press("Enter");
  const address = cam.page.getByRole("alertdialog", { name: "Change your email address" });
  await type(cam.page, "Current password", fresh);
  await loseReply(cam.page, "account/email");
  await (await type(cam.page, "New email address", "cam@new.test")).press("Enter");
  await address
    .getByText("Could not confirm the change. Try the same again. It isn’t made twice.")
    .waitFor();
  await cam.button("Change email address").last().press("Enter");
  await cam.says("Your email address is changed.");
  await cam.page.getByText("cam@new.test", { exact: true }).waitFor();
  assert.equal(await cam.page.getByText("You changed your email address").count(), 1);

  // The old password is worth nothing. Whoever forgot the new one asks for help.
  await enter(phone, "cam", workspacePassword);
  await phone.says("Check your username or email and your password.");
  await phone.page.getByRole("link", { name: "Forgot your password?" }).tap();
  await phone.titled("Forgot your password?");
  // It says the same to everyone, because nobody can enter a name.
  await phone.says("Ask an administrator for a link to set a new one.");
  await phone.says("snowblocks server recover");
  assert.equal(await phone.page.getByRole("textbox").count(), 0);

  // An administrator makes a link, with their own password. The first reply is lost.
  await settings(alex, "Snowblocks instance");
  await choose(alex, "cam", "Make a password link");
  const making = alex.page.getByRole("alertdialog", { name: "Make a password link for cam?" });
  await loseReply(alex.page, "accounts/reset", 200);
  await (await type(alex.page, "Your own password", workspacePassword)).press("Enter");
  await making.getByText("Could not confirm the link. Try again.").waitFor();
  await alex.button("Make link").press("Enter");
  await focused(alex.page, "button", "Copy link");
  const field = alex.page.getByLabel("Link for cam", { exact: true });
  const link = await field.inputValue();
  assert(link.startsWith(`${origin}/reset#${instance_id}.`), link);
  await alex.button("Done").press("Enter");
  // Another one, so that the first is over.
  await choose(alex, "cam", "New password link");
  await alex.page.getByText("The earlier link stops working at once.").waitFor();
  await (await type(alex.page, "Your own password", workspacePassword)).press("Enter");
  await focused(alex.page, "button", "Copy link");
  const latest = await field.inputValue();
  assert.notEqual(latest, link);
  // It could be used until here, and nobody was signed out by it.
  assert(await cam.button("Change password").isVisible());

  // The first one is over, and the page says so without a name.
  await phone.page.goto(link);
  await phone.titled("This link no longer works");
  assert.equal(phone.page.url(), origin + "/reset");
  assert.equal(await phone.page.getByText("cam").count(), 0);

  // Two browsers open the same link, and the server restarts while they look at it.
  const other = await place.open(430, 800);
  for (const visitor of [phone, other]) {
    await visitor.page.goto(origin);
    await visitor.page.goto(latest);
    await visitor.titled("Set a new password");
    await visitor.says("This logs you out everywhere, and changes that aren’t saved yet are lost.");
  }
  await running.stop();
  await phone.page.getByLabel("New password", { exact: true }).fill("another passphrase entirely");
  await phone.button("Set password").tap();
  await phone.says("Could not confirm the new password. Try again.");
  const again = await launch(database, running.port, undefined, Number(new URL(origin).port));
  await loseReply(phone.page, "password/reset");
  await phone.page.getByLabel("New password", { exact: true }).fill("another passphrase entirely");
  await phone.button("Set password").tap();
  await phone.says("Could not confirm the new password. Try again.");
  // The browser that was signed in the whole time is told as well.
  await cam.says("Your session ended. Sign in again.");
  await phone.button("Set password").tap();
  await phone.titled("Your new password is set");
  await other.page.getByLabel("New password", { exact: true }).fill("what someone else would like");
  await other.button("Set password").tap();
  await other.titled("This link was already used");
  await enter(phone, "cam", "another passphrase entirely");
  await phone.titled("North");
  assert(!phone.page.url().includes("/reset"));

  // Cam sees who made links, and so does whoever answers for the team.
  await settings(phone, "You");
  await phone.says("A new password was set with a link");
  await phone.says(/^alex made a link to set a new password.*, 2 times that day$/);
  await alex.button("Workspace").tap();
  await alex.says(/^Set a new password on .* with a link from alex$/);
  for (const one of [link, latest]) await forgets(one.split(".").at(-1)!, phone, other, alex);
  await again.stop();
}

/** A link is used where someone is signed in already, as that person or as another one. */
export async function browserReset(database: Postgres, browser: Browser) {
  const place = await visitors(database, browser, "reset-browser");
  const { running, instance_id, origin, forgets } = place;
  const { come, enter } = await crowd(place);
  const ask = asking(running.url, instance_id);
  const [alex, cam] = [await ask.enter("alex"), await come("cam", 1200, 900)];
  const { account_id } = (await ask.enter("cam")).actor;
  const handOver = async () => {
    const secret = draw();
    await expect(await ask.makeLink(alex, account_id, secret), 200);
    return { secret, link: `${origin}/reset#${instance_id}.${secret}` };
  };

  // Cam opens it in the browser that is signed in, where it ends that session as well.
  const first = await handOver();
  await cam.page.goto(first.link);
  await cam.titled("Set a new password");
  await (await type(cam.page, "New password", fresh)).press("Enter");
  await cam.titled("Your new password is set");
  await cam.page.getByRole("link", { name: "Forgot your password?" }).waitFor();
  await enter(cam, "cam", fresh);
  await cam.titled("North");

  // Someone else is signed in where the link is used, and stays.
  const second = await handOver();
  const dev = await come("dev", 430, 800);
  await dev.page.goto(second.link);
  await dev.titled("Set a new password");
  await dev.page.getByLabel("New password", { exact: true }).fill(workspacePassword);
  await dev.button("Set password").tap();
  await dev.says("This browser is still signed in as dev, which is another account.");
  await cam.says("Your session ended. Sign in again.");
  for (const { secret } of [first, second]) await forgets(secret, cam, dev);
  await running.stop();
}

/** An instance administrator without a workspace has no Settings, and helps from the first page. */
export async function browserHelper(database: Postgres, browser: Browser) {
  const place = await visitors(database, browser, "helper-browser");
  const { running, instance_id } = place;
  const { address } = await crowd(place);
  database.sql(`INSERT INTO memberships (workspace_id, account_id, role)
    SELECT w.id, a.id, 'viewer' FROM workspaces w, accounts a
    WHERE w.name = 'North' AND a.username IN ('operator', 'guest')`);
  const [operator, guest] = await Promise.all([place.open(1200, 900), place.open(1200, 900)]);
  const people = [
    [operator, "operator"],
    [guest, "guest"],
  ] as const;
  for (const [visitor, name] of people) {
    await visitor.page.goto(address);
    await visitor.signIn(name);
    await visitor.titled("North");
  }
  const accounts = (visitor: Visitor) =>
    visitor.page.getByRole("heading", { name: "Accounts", exact: true });

  // Their only workspace ends while they look at it.
  const north = await (await signIn(running.url, instance_id, "alex")).enter("North");
  const members = JSON.parse(await expect(await north.list(), 200)) as Parameters<
    typeof north.remove
  >[0][];
  for (const [visitor, name] of people) {
    await expect(await north.remove(members.find((m) => m.username === name)!), 204);
    await visitor.titled("Your access to this workspace ended");
    await visitor.button("Account").tap();
    await visitor.button("Change password").waitFor();
  }
  await operator.button("More for cam").waitFor();
  assert.equal(await accounts(operator).count(), 1);
  assert.equal(await accounts(guest).count(), 0);
  await running.stop();
}
