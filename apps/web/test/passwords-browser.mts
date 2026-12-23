import assert from "node:assert/strict";
import type { Browser, Page } from "playwright";

import { invitee, inviter, visitors } from "./invitations.mts";
import { asking, draw, forgive, fresh, recover } from "./passwords.mts";
import { capture, captureAll } from "./station.mts";
import { launch, workspacePassword } from "./support.mts";
import { expect, fits, signIn, touchable } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Visitors = Awaited<ReturnType<typeof visitors>>;
type Visitor = Awaited<ReturnType<Visitors["open"]>>;
const type = async (page: Page, label: string, text: string) => {
  const field = page.getByLabel(label, { exact: true });
  await field.fill("");
  await field.pressSequentially(text, { delay: 5 });
  return field;
};
/** The instance does what is asked, and nobody hears of it. */
const loseReply = (page: Page, operation: string, status = 204) =>
  page.route(
    `**/api/${operation}`,
    async (route) => {
      assert.equal((await route.fetch()).status(), status);
      await route.abort();
    },
    { times: 1 },
  );
const focused = (page: Page, role: "button" | "heading" | "textbox", name: string) =>
  page.getByRole(role, { name, exact: true }).and(page.locator(":focus")).waitFor();

/** People of one team who are signed in, or come back to be. */
async function crowd(place: Visitors) {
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
    come: async (name: string, width: number, height: number, scheme?: "dark") => {
      const visitor = await open(width, height, scheme);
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
    ...[come("alex", 1200, 900), come("cam", 1200, 900), come("cam", 320, 640, "dark")],
  ] as const);
  const bea = await ask.enter("bea");

  // With the keyboard alone. What is wrong is said at the field, which has the keyboard.
  await settings(cam, "You");
  await cam.button("Change password").press("Enter");
  const dialog = cam.page.getByRole("alertdialog", { name: "Change your password" });
  await focused(cam.page, "textbox", "Current password");
  await captureAll(cam.page, "password-change");
  await cam.page.setViewportSize({ width: 1200, height: 900 });
  await type(cam.page, "Current password", "not my password");
  await (await type(cam.page, "New password", fresh)).press("Enter");
  await dialog.getByRole("alert").getByText("This isn’t your current password.").waitFor();
  await focused(cam.page, "textbox", "Current password");
  await type(cam.page, "Current password", workspacePassword);
  await (await type(cam.page, "New password", "cam")).press("Enter");
  await dialog.getByRole("alert").getByText("nothing easy to guess").waitFor();
  await focused(cam.page, "textbox", "New password");
  await capture(cam.page, "password-weak");
  assert.equal(await phone.page.getByRole("heading", { name: "North" }).count(), 1);

  // The reply is lost after it was saved. The phone hears of it at once, and is told why.
  await loseReply(cam.page, "account/password");
  await (await type(cam.page, "New password", fresh)).press("Enter");
  await dialog
    .getByText("Could not confirm the change. Try the same again. It isn’t made twice.")
    .waitFor();
  await phone.says("Your session ended. Sign in again.");
  await phone.says("You were logged out on this device, or your password changed.");
  await phone.look("password-ended-320-dark");
  await cam.button("Change password").last().press("Enter");
  await cam.says("Your password is changed. You’re logged out everywhere else.");
  await focused(cam.page, "button", "Change password");
  await cam.says("You changed your password");
  assert.equal(await cam.page.getByText("You changed your password").count(), 1);
  assert.equal(await cam.button(/^Log out/).count(), 1, "A session that ended is still listed");
  await captureAll(cam.page, "password-changed");
  await cam.page.setViewportSize({ width: 1200, height: 900 });
  assert(await ask.works(bea), "Someone else was signed out");

  // The address needs the password too. What is wrong is said at its field, and nothing that
  // was typed is lost.
  await cam.button("Change email address").press("Enter");
  const address = cam.page.getByRole("alertdialog", { name: "Change your email address" });
  await focused(cam.page, "textbox", "New email address");
  await captureAll(cam.page, "email-change");
  await cam.page.setViewportSize({ width: 1200, height: 900 });
  await type(cam.page, "New email address", "cam@new");
  await (await type(cam.page, "Current password", fresh)).press("Enter");
  await address.getByRole("alert").getByText("Enter a whole address").waitFor();
  await focused(cam.page, "textbox", "New email address");
  await (await type(cam.page, "New email address", "BEA@example.test")).press("Enter");
  await address.getByRole("alert").getByText("Someone here has this email address.").waitFor();
  await capture(cam.page, "email-taken");
  await loseReply(cam.page, "account/email");
  await (await type(cam.page, "New email address", "cam@new.test")).press("Enter");
  await address
    .getByText("Could not confirm the change. Try the same again. It isn’t made twice.")
    .waitFor();
  await cam.button("Change email address").last().press("Enter");
  await cam.says("Your email address is changed.");
  await focused(cam.page, "button", "Change email address");
  await cam.page.getByText("cam@new.test", { exact: true }).waitFor();
  assert.equal(await cam.page.getByText("You changed your email address").count(), 1);
  assert.equal(await cam.page.getByText(/confirmed|verified/i).count(), 0);
  await captureAll(cam.page, "email-changed");
  await cam.page.setViewportSize({ width: 1200, height: 900 });

  // The old password is worth nothing. Whoever forgot the new one asks for help.
  await enter(phone, "cam", workspacePassword);
  await phone.says("Check your username or email and your password.");
  await phone.page.getByRole("link", { name: "Forgot your password?" }).tap();
  await phone.titled("Forgot your password?");
  // It says the same to everyone, because nobody can enter a name.
  await phone.says("Ask your administrator for a link to set a new one.");
  await phone.says("just recover-admin");
  assert.equal(await phone.page.getByRole("textbox").count(), 0);
  await phone.look("reset-ask-320-dark");
  await captureAll(phone.page, "reset-ask");
  await phone.page.emulateMedia({ colorScheme: "dark" });
  await phone.page.setViewportSize({ width: 320, height: 640 });

  // An administrator makes a link, with their own password. The first reply is lost.
  await settings(alex, "Snowblocks instance");
  await alex.button("Make link for cam").waitFor();
  assert.equal(await alex.button(/link for (alex|operator)/).count(), 0);
  await captureAll(alex.page, "accounts");
  await alex.page.setViewportSize({ width: 1200, height: 900 });
  await alex.button("Make link for cam").press("Enter");
  const making = alex.page.getByRole("alertdialog", { name: "Make a link for cam?" });
  await captureAll(alex.page, "accounts-make");
  await alex.page.setViewportSize({ width: 1200, height: 900 });
  await (await type(alex.page, "Your own password", "a guess")).press("Enter");
  await making.getByText("This isn’t your current password.").waitFor();
  await loseReply(alex.page, "accounts/reset", 200);
  await (await type(alex.page, "Your own password", workspacePassword)).press("Enter");
  await making.getByText("Could not confirm the link. Try again.").waitFor();
  await alex.button("Make link").press("Enter");
  await focused(alex.page, "button", "Copy link");
  const field = alex.page.getByLabel("Link for cam", { exact: true });
  const link = await field.inputValue();
  assert(link.startsWith(`${origin}/reset#${instance_id}.`), link);
  // No picture shows a link that works.
  await alex.page.addStyleTag({ content: "input[readonly] { -webkit-text-security: disc }" });
  await captureAll(alex.page, "accounts-link");
  await alex.page.setViewportSize({ width: 1200, height: 900 });
  await alex.button("Done").press("Enter");
  await focused(alex.page, "heading", "Accounts");
  // Another one, so that the first is over.
  await alex.button("New link for cam").press("Enter");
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
  await phone.look("reset-replaced-320-dark");
  // Someone copied half of it, or has one of another instance.
  await phone.page.goto(origin);
  await phone.page.goto(latest.slice(0, -4));
  await phone.titled("This link is incomplete");
  await phone.page.goto(origin);
  await phone.page.goto(latest.replace(/#.{8}/, "#00000000"));
  await phone.titled("This link is for another Snowblocks");

  // Two browsers open the same link, and the server restarts while they look at it.
  const other = await place.open(430, 800);
  for (const { page } of [phone, other]) {
    await page.goto(origin);
    await page.goto(latest);
  }
  for (const visitor of [phone, other]) {
    await visitor.titled("Set a new password");
    await visitor.says("This logs you out everywhere, and changes that aren’t saved yet are lost.");
  }
  await phone.look("reset-form-320-dark");
  await captureAll(other.page, "reset-form");
  await other.page.setViewportSize({ width: 430, height: 800 });
  await running.stop();
  await phone.page.getByLabel("New password", { exact: true }).fill("another passphrase entirely");
  await phone.button("Set password").tap();
  await phone.says("Could not confirm the new password. Try again.");
  const again = await launch(database, running.port, undefined, Number(new URL(origin).port));
  await phone.page.getByLabel("New password", { exact: true }).fill("password12345678");
  await phone.button("Set password").tap();
  await phone.says("nothing easy to guess");
  await focused(phone.page, "textbox", "New password");
  await phone.look("reset-weak-320-dark");
  await loseReply(phone.page, "password/reset");
  await phone.page.getByLabel("New password", { exact: true }).fill("another passphrase entirely");
  await phone.button("Set password").tap();
  await phone.says("Could not confirm the new password. Try again.");
  // The browser that was signed in the whole time is told as well.
  await cam.says("Your session ended. Sign in again.");
  await phone.button("Set password").tap();
  await phone.titled("Your new password is set");
  await phone.look("reset-done-320-dark");
  await other.page.getByLabel("New password", { exact: true }).fill("what someone else would like");
  await other.button("Set password").tap();
  await other.titled("This link was already used");
  await captureAll(other.page, "reset-used");
  await enter(phone, "cam", "another passphrase entirely");
  await phone.titled("North");
  assert(!phone.page.url().includes("/reset"));

  // Cam sees who made links, and so does whoever answers for the team.
  await settings(phone, "You");
  await phone.says("A new password was set with a link");
  await phone.says(/^alex made a link to set a new password.*, 2 times that day$/);
  await phone.page.getByRole("heading", { name: "Recent changes" }).scrollIntoViewIfNeeded();
  await fits(phone.page);
  await capture(phone.page, "password-history-320-dark");
  await touchable(phone.page, "dialog");
  await alex.button("Workspace").tap();
  await alex.says(/^Set a new password on .* with a link from alex$/);
  await captureAll(alex.page, "team-mark");
  await alex.page.setViewportSize({ width: 1200, height: 900 });
  // A link nobody used can be taken back, and then the list says so.
  await alex.button("Snowblocks instance").tap();
  await alex.button("Make link for bea").press("Enter");
  await (await type(alex.page, "Your own password", workspacePassword)).press("Enter");
  await focused(alex.page, "button", "Copy link");
  await alex.button("Cancel link for bea").press("Enter");
  await alex.button("Make link for bea").waitFor();
  await focused(alex.page, "heading", "Accounts");
  assert.equal(await alex.page.getByLabel("Link for bea", { exact: true }).count(), 0);

  // Taking back the link of one person leaves the one that was just made for another.
  const make = async (name: string) => {
    await alex.button(`Make link for ${name}`).press("Enter");
    await (await type(alex.page, "Your own password", workspacePassword)).press("Enter");
    await focused(alex.page, "button", "Copy link");
  };
  forgive(database);
  await make("bea");
  await make("dev");
  await alex.button("Cancel link for bea").press("Enter");
  await alex.button("Make link for bea").waitFor();
  assert.equal(await alex.page.getByLabel("Link for dev", { exact: true }).count(), 1);
  // Another administrator makes a newer one for dev, so the one on this page is worth nothing.
  const operator = await ask.enter("operator");
  const dev = await ask.enter("dev");
  await expect(await ask.makeLink(operator, dev.actor.account_id, draw()), 200);
  await alex.page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await alex.says("Someone made a newer link for dev, so yours doesn’t work any more.");
  assert.equal(await alex.page.getByLabel("Link for dev", { exact: true }).count(), 0);
  await alex.page.getByText("Someone made a newer link").scrollIntoViewIfNeeded();
  await captureAll(alex.page, "accounts-replaced");
  await alex.page.setViewportSize({ width: 1200, height: 900 });

  // Nobody made a link when an administrator's password was replaced beside the server.
  assert.equal(recover(database, "alex", fresh), 0);
  const helper = await come("dev", 430, 800);
  await settings(helper, "Workspace");
  await helper.says(/^Password replaced on .* on the computer that runs Snowblocks$/);
  assert.equal(
    await helper.page.getByText(/with a link from null|with a link from\s*$/).count(),
    0,
  );
  await helper.page.getByText("Password replaced on").scrollIntoViewIfNeeded();
  await captureAll(helper.page, "team-recovered");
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
  await captureAll(cam.page, "reset-done");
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
  await dev.look("reset-other-430");
  await cam.says("Your session ended. Sign in again.");
  for (const { secret } of [first, second]) await forgets(secret, cam, dev);
  await running.stop();
}

/** What someone reads when a limit is in the way. */
export async function browserHeldUp(database: Postgres, browser: Browser) {
  const place = await visitors(database, browser, "held-up-browser");
  const { running, instance_id, origin } = place;
  const phone = await place.open(320, 640, "dark");
  const ask = asking(running.url, instance_id);
  const [alex, cam] = [await ask.enter("alex"), await ask.enter("cam")];

  // A flood of links that are not real is stopped. One that works still opens.
  const handed = draw();
  await expect(await ask.makeLink(alex, cam.actor.account_id, handed), 200);
  const tries = await Promise.all(Array.from({ length: 40 }, () => ask.look(draw())));
  assert(tries.some((r) => r.status === 429));
  await phone.page.goto(`${origin}/reset#${instance_id}.${draw()}`);
  await phone.titled("Too many attempts");
  await phone.says("Wait a minute and try again.");
  await phone.look("reset-limited-320-dark");
  forgive(database);
  await phone.button("Retry").tap();
  await phone.titled("This link isn’t valid");
  await phone.page.goto(origin);
  await phone.page.goto(`${origin}/reset#${instance_id}.${handed}`);
  await phone.titled("Set a new password");
  // Six tries with it that never ended, as when the server stops each time.
  database.sql(`INSERT INTO attempts (kind, subject, forget_at)
    SELECT 'reset', sha256('${handed}'), now() + interval '1 minute' FROM generate_series(1, 6)`);
  await phone.page.getByLabel("New password", { exact: true }).fill(fresh);
  await phone.button("Set password").tap();
  await phone.says("Too many attempts. Wait a minute and try again.");
  await phone.look("reset-tried-320-dark");
  forgive(database);
  await phone.button("Set password").tap();
  await phone.titled("Your new password is set");

  // An invitation that was tried twenty times is over for a day, and says what works.
  const owner = inviter(await (await signIn(running.url, instance_id, "alex")).enter("North"));
  const { secret } = await owner.link("viewer");
  const { join } = invitee(running.url, instance_id);
  for (let i = 0; i < 20; i++) {
    await expect(await join(secret, "cam"), 409);
    database.sql("UPDATE attempts SET at = at - interval '2 minutes' WHERE kind = 'join'");
  }
  await phone.page.goto(place.link(secret));
  await phone.button("Create account and join").waitFor();
  await phone.page.getByLabel("Username").fill("erin");
  await phone.page.getByLabel("Email address").fill("erin@example.test");
  await phone.page.getByLabel("Password", { exact: true }).fill(workspacePassword);
  await phone
    .button(/^Create account/)
    .last()
    .tap();
  await phone.says("This link was tried too often today.");
  await phone.says("Ask for a new one, or try again tomorrow.");
  await phone.look("join-today-320-dark");

  await running.stop();
}

/** An instance administrator without a workspace has no Settings, and helps from the first page. */
export async function browserHelper(database: Postgres, browser: Browser) {
  const place = await visitors(database, browser, "helper-browser");
  const { running, instance_id, origin, forgets } = place;
  const { address, enter } = await crowd(place);
  database.sql(`INSERT INTO memberships (workspace_id, account_id, role)
    SELECT w.id, a.id, 'viewer' FROM workspaces w, accounts a
    WHERE w.name = 'North' AND a.username IN ('operator', 'guest')`);
  const [operator, guest, phone] = await Promise.all([
    ...[place.open(1200, 900), place.open(1200, 900), place.open(320, 640, "dark")],
  ] as const);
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
  await operator.button("Make link for cam").waitFor();
  await captureAll(operator.page, "helper-ended");
  for (const visitor of [operator, guest]) {
    await visitor.page.goto(origin);
    await visitor.titled("No workspaces yet");
    await visitor.button("Account").tap();
    await visitor.button("Change password").waitFor();
  }
  await operator.button("Make link for cam").waitFor();
  await captureAll(operator.page, "helper");

  await operator.button("Make link for cam").press("Enter");
  await captureAll(operator.page, "helper-make");
  await (await type(operator.page, "Your own password", workspacePassword)).press("Enter");
  await focused(operator.page, "button", "Copy link");
  const link = await operator.page.getByLabel("Link for cam", { exact: true }).inputValue();
  // No picture shows a link that works.
  await operator.page.addStyleTag({ content: "input[readonly] { -webkit-text-security: disc }" });
  await captureAll(operator.page, "helper-link");
  await operator.page.setViewportSize({ width: 320, height: 640 });
  await touchable(operator.page, "dialog");
  await operator.button("Done").press("Enter");
  await focused(operator.page, "heading", "Accounts");

  await phone.page.goto(link);
  await phone.titled("Set a new password");
  await phone.page.getByLabel("New password", { exact: true }).fill(fresh);
  await phone.button("Set password").tap();
  await phone.titled("Your new password is set");
  await enter(phone, "cam", fresh);
  await phone.titled("North");
  await operator.page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await operator.button("Make link for cam").waitFor();

  // Nobody else sees any of it.
  assert.equal(await accounts(operator).count(), 1);
  assert.equal(await accounts(guest).count(), 0);
  await forgets(link.split(".").at(-1)!, phone, operator);

  // After the last workspace was deleted, the first page only asks for a new one.
  database.sql("DELETE FROM workspaces");
  await operator.page.reload();
  await operator.titled("Name your workspace");
  assert.equal(await operator.button("Account").count(), 0, "It asks for more than a name");
  await captureAll(operator.page, "helper-none");
  await running.stop();
}
