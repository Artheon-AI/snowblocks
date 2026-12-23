import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Page } from "playwright";

import { add, crm } from "./blocks.mts";
import { drawSecret, inviter, receive, visitors } from "./invitations.mts";
import { startMailServer } from "./mail-server.mts";
import { mailSettings } from "./mail.mts";
import { holder } from "./ownership.mts";
import { capture } from "./station.mts";
import { freePort, issueCode, launch, webOrigin, workspacePassword } from "./support.mts";
import { expect, fits, signIn, touchable } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Visitor = Awaited<ReturnType<ReturnType<typeof receive>["open"]>>;
type Member = { membership_id: string; username: string; role: "admin" | "editor" | "viewer" };

/** What Get started says about one of its two actions. */
function step({ page }: Visitor, title: string) {
  const row = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name: title }) });
  return {
    row,
    is: (state: "done" | "to do") =>
      row.getByRole("heading", { name: `${title}, ${state}`, exact: true }).waitFor(),
    says: (text: string | RegExp) => row.getByText(text).waitFor(),
    button: (name: string) => row.getByRole("button", { name, exact: true }),
  };
}
const tile = ({ page }: Visitor) =>
  page
    .getByRole("navigation", { name: "Workspace navigation" })
    .getByRole("button", { name: "Get started" });
const focused = (page: Page, part: ReturnType<Page["getByRole"]>) =>
  part.and(page.locator(":focus")).waitFor();

/** Open a page of Help, as someone finds it again. */
async function reopen({ page, button }: Visitor, phone = false) {
  if (phone) {
    await button("Open navigation").tap();
    await button("Help").tap();
    await page
      .getByRole("navigation", { name: "Help pages" })
      .getByRole("button", { name: "Get started" })
      .tap();
  } else {
    await button("Help").tap();
    await page.getByRole("menuitem", { name: "Get started" }).tap();
  }
  await page.getByRole("heading", { name: "Get started", exact: true }).waitFor();
}

/** From an empty instance to an app and an invitation, with every way to be interrupted. */
export async function browserFounder(database: Postgres, browser: Browser) {
  const port = await freePort();
  const running = await launch(database, 0, undefined, port);
  const { instance_id } = (await (await fetch(running.url + "/api/readiness")).json()) as {
    instance_id: string;
  };
  const origin = await webOrigin("127.0.0.1", running.url, port);
  const { open } = receive(browser, running, instance_id, origin);
  const count = (table: string) => Number(database.sql(`SELECT count(*) FROM ${table}`));

  // Nobody has set it up. It says how far this address goes, before anyone relies on it.
  const alex = await open(1200, 800);
  await alex.page.goto(origin + "/create");
  await alex.says("Ready for first setup");
  await alex.says(/Only this computer can open this address/);
  await capture(alex.page, "start-setup-1200");
  await alex.page.getByLabel("Setup code").fill(issueCode(database, "founder"));
  await alex.page.getByLabel("Username").fill("alex");
  await alex.page.getByLabel("Password", { exact: true }).fill(workspacePassword);
  await alex.button("Create administrator").tap();
  await alex.titled("Set up your first workspace");
  await alex.page.getByLabel("Workspace name").fill("North");
  await alex.button("Create workspace").tap();

  await alex.titled("Get started");
  const app = step(alex, "Add an app");
  const invite = step(alex, "Invite a teammate");
  await app.is("to do");
  await invite.is("to do");
  await tile(alex).waitFor();
  await alex.says(/Teammates can’t reach this address/);
  await capture(alex.page, "start-1200");
  await alex.page.emulateMedia({ colorScheme: "dark" });
  await capture(alex.page, "start-1200-dark");
  await alex.page.emulateMedia({ colorScheme: "light" });

  // Going back leads Home, and Home offers the same without a word about earlier visits.
  await alex.button("Back").first().tap();
  await alex.titled("Welcome to North, alex");
  await alex.says("No apps yet.");
  await capture(alex.page, "start-home-empty-1200");
  await tile(alex).tap();

  // The answer is lost after the app was saved. The page is reloaded and knows.
  await app.button("Add an app").press("Enter");
  await alex.page.getByRole("dialog", { name: "Add a block" }).waitFor();
  await alex.page.keyboard.press("Escape");
  await focused(alex.page, app.button("Add an app"));
  await app.button("Add an app").press("Enter");
  await alex.page.getByLabel("Name", { exact: true }).fill("CRM");
  await alex.page.getByLabel("Web address").fill(crm.destination);
  await alex.page.route(
    "**/blocks/add",
    async (route) => {
      assert.equal((await route.fetch()).status(), 200);
      await route.abort();
    },
    { times: 1 },
  );
  await alex.button("Add block").tap();
  await alex.says(/Could not confirm that CRM was added/);
  await alex.page.reload();
  await app.is("done");
  await app.says("CRM is on the rail.");
  assert.equal(await app.button("Add an app").count(), 0, "It asks for what is done");
  await invite.is("to do");

  // Skipping goes Home. Help has it again, and still knows what is done.
  await alex.says("You can find this page again under Help.");
  await alex.button("Skip").tap();
  await alex.titled("Welcome back, alex");
  await tile(alex).waitFor({ state: "detached" });
  await alex.page.reload();
  await alex.titled("Welcome back, alex");
  await alex.button("CRM, opens crm.example outside Snowblocks").waitFor();
  assert.equal(await tile(alex).count(), 0, "Skipping was forgotten");
  await reopen(alex);
  await app.is("done");
  await invite.is("to do");
  assert.equal(await alex.button("Skip").count(), 0);

  // Another device does not know that. It offers what is left, and only that.
  const phone = await open(320, 640, "dark");
  await phone.page.goto(origin);
  await phone.titled("Sign in");
  await phone.look("start-ways-320-dark");
  await phone.button("Sign in").tap();
  await phone.signIn("alex");
  await phone.titled("Welcome back, alex");
  await phone.button("Open navigation").tap();
  await phone.page
    .getByRole("dialog", { name: "Navigation" })
    .getByRole("button", { name: "Get started" })
    .tap();
  await phone.titled("Get started");
  await phone.page.getByRole("dialog").waitFor({ state: "hidden" });
  await phone.look("start-320-dark");
  const phoneInvite = step(phone, "Invite a teammate");
  await phoneInvite.is("to do");

  // An invitation with the real form. Both devices show that it waits for someone.
  await invite.button("Invite a teammate").press("Enter");
  const form = alex.page.getByRole("dialog", { name: "Invite a teammate" });
  await form.getByRole("combobox", { name: "Role for the invitation" }).waitFor();
  await capture(alex.page, "start-invite-1200");
  await form.getByRole("button", { name: "Create link" }).tap();
  const field = form.getByRole("textbox", { name: /^New link for/ });
  await field.waitFor();
  // A stray click beside the window must not take away a link that is shown once.
  await alex.page.mouse.click(5, 400);
  await field.waitFor();
  await form.getByRole("button", { name: "Done" }).tap();
  await alex.page.keyboard.press("Escape");
  await invite.is("done");
  await invite.says("Your invitation is waiting. Nobody has joined yet.");
  await focused(alex.page, invite.button("Invite someone else"));
  await alex.says("That’s it.");
  await capture(alex.page, "start-done-1200");
  await phoneInvite.is("done");
  await phone.look("start-done-320-dark");
  assert.equal(count("invitations"), 1);
  assert.equal(count("blocks"), 1);
  // Once both are done the tile goes, and does not come back.
  const drawer = phone.page.getByRole("dialog", { name: "Navigation" });
  await phone.button("Open navigation").tap();
  await drawer.getByRole("button", { name: "Home" }).tap();
  await phone.titled("Welcome back, alex");
  await drawer.waitFor({ state: "hidden" });
  await phone.button("Open navigation").tap();
  await drawer.getByRole("button", { name: "Home" }).waitFor();
  assert.equal(
    await phone.page.getByRole("dialog").getByRole("button", { name: "Get started" }).count(),
    0,
  );
  await phone.page.keyboard.press("Escape");

  // What is undone elsewhere is not called done here.
  const north = await (await signIn(running.url, instance_id, "alex")).enter("North");
  const manager = inviter(north);
  await expect(await manager.revoke((await manager.all()).invitations[0]!), 204);
  await invite.is("to do");
  assert.equal(await alex.page.getByText("That’s it.").count(), 0);
  await alex.button("CRM, opens crm.example outside Snowblocks").tap();
  await alex.button("Remove").tap();
  await alex.page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).tap();
  await alex.titled("Welcome back, alex");
  await reopen(alex);
  await app.is("to do");
  await reopen(phone, true);
  await step(phone, "Add an app").is("to do");

  // The list of people cannot be read. The page says so, and guesses nothing.
  await alex.page.route("**/members", (route) => route.abort());
  await alex.page.reload();
  await invite.says("Could not check who is here.");
  await capture(alex.page, "start-unchecked-1200");
  await alex.page.unroute("**/members");
  await invite.button("Retry").tap();
  await invite.is("to do");

  // Signed out, someone who wants another workspace gets there after signing in.
  const again = await open(430, 800);
  await again.page.goto(origin);
  await again.page.getByRole("link", { name: "Create a workspace" }).tap();
  await again.titled("Sign in to create a workspace");
  await again.look("create-sign-in-430");
  await again.signIn("alex");
  await again.titled("New workspace");
  assert.equal(new URL(again.page.url()).pathname, "/create");
  await again.look("create-430");
  await again.button("Cancel").tap();
  await again.titled("Welcome back, alex");
  await again.page.goto(origin + "/create");
  await again.page.getByLabel("Workspace name").fill("South");
  await again.button("Create workspace").tap();
  await again.titled("South");
  await again.titled("Get started");
  await again.look("start-430");
  assert.equal(count("workspaces"), 2);
  await running.stop();
}

/** Someone who was invited, on a phone with its keyboard open, and what each role finds. */
export async function browserTeammate(database: Postgres, browser: Browser) {
  const place = await visitors(database, browser, "teammate");
  const { running, instance_id, origin, open, link, forgets } = place;
  const person = (username: string) => signIn(running.url, instance_id, username);
  const north = await (await person("alex")).enter("North");
  const { secret } = await inviter(north).link("viewer");

  const erin = await open(320, 640);
  await erin.page.goto(link(secret));
  await erin.titled("Join North");
  // The keyboard of a phone takes about half of the screen.
  const password = erin.page.getByLabel("Password", { exact: true });
  const join = erin.button("Create account and join");
  await erin.page.getByLabel("Username").tap();
  await erin.page.setViewportSize({ width: 320, height: 330 });
  await erin.page.getByLabel("Username").fill("erin");
  await password.tap();
  await password.fill(workspacePassword);
  const inView = (part: typeof join) =>
    part.evaluate((element) => {
      const { top, bottom, left, width, height } = element.getBoundingClientRect();
      const there = document.elementFromPoint(left + width / 2, top + height / 2);
      return top >= 0 && bottom <= innerHeight && !!there && element.contains(there);
    });
  assert(await inView(password), "The keyboard covers the field");
  await capture(erin.page, "teammate-keyboard-320");
  await join.scrollIntoViewIfNeeded();
  assert(await inView(join), "Nobody can reach the button with the keyboard open");
  await capture(erin.page, "teammate-keyboard-button-320");
  await password.press("Enter");
  await erin.titled("Welcome to North, erin");
  await erin.page.setViewportSize({ width: 320, height: 640 });
  await erin.says("No apps yet. The Owner and Admins add them.");
  await erin.look("teammate-home-320");
  // An app arrives, and the page is about that now.
  await expect(await add(north, crm), 200);
  await erin.says("No recent places yet.");
  const refused = async (visitor: Visitor) => {
    for (const name of ["Get started", "Add an app", "Add a block", "Invite a teammate"])
      assert.equal(await visitor.button(name).count(), 0, `A Viewer is offered ${name}`);
  };
  await refused(erin);
  await erin.button("Open navigation").tap();
  await refused(erin);
  await erin.button("Help").tap();
  await refused(erin);
  await erin.button("Getting around").tap();
  await erin.page.getByRole("dialog").waitFor({ state: "hidden" });
  await erin.says(/You are a Viewer in North/);
  await erin.look("teammate-help-320");
  // Someone sends them the address of a page that is not for them.
  await erin.page.goto(erin.page.url().replace("page=help", "page=start"));
  await erin.titled("Page unavailable");
  await erin.button("Go Home").tap();
  await erin.titled("Welcome back, erin");
  await erin.button("Search").tap();
  assert.equal(await erin.page.getByRole("option", { name: "Get started" }).count(), 0);
  await erin.page.keyboard.press("Escape");
  await forgets(secret, erin);
  // Only the administrator of the instance creates workspaces, and it says so.
  await erin.page.goto(origin + "/create");
  await erin.titled("You can’t create a workspace here");
  await erin.look("create-refused-320");
  await erin.page.getByRole("link", { name: "Back to Snowblocks" }).tap();
  await erin.titled("Welcome back, erin");

  // A link for another Snowblocks is recognised by itself, and names where it leads.
  const other = "https://other.example.test";
  const foreign = drawSecret();
  await erin.page.goto(origin + "/join");
  await erin.page
    .getByLabel("Invitation link")
    .fill(`${other}/join#${crypto.randomUUID()}.${foreign}`);
  await erin.button("Continue").tap();
  await erin.titled("This invitation is for another Snowblocks");
  await erin.says(/It is for other\.example\.test/);
  await erin.look("join-other-320");
  await forgets(foreign, erin);

  // Dev becomes the Owner while the page is open, and hears of it until they have read it.
  const dev = await open(430, 800, "dark");
  const at = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  await dev.page.goto(at + "?page=shortcuts");
  await dev.button("Sign in").tap();
  await dev.signIn("dev");
  await dev.titled("Keyboard shortcuts");
  const notice = dev.page.getByText("You are now the Owner of North.");
  await dev.page.waitForLoadState("networkidle").catch(() => {});
  assert.equal(await notice.count(), 0);
  const members = JSON.parse(await expect(await north.list(), 200)) as Member[];
  const target = members.find(({ username }) => username === "dev")!;
  await expect(await holder(north).transfer(target), 204);
  await notice.waitFor();
  await dev.look("owner-told-430-dark");
  await dev.page.reload();
  await notice.waitFor();
  await dev.button("OK").tap();
  await notice.waitFor({ state: "detached" });
  await dev.page.reload();
  await dev.titled("Keyboard shortcuts");
  await delay(300);
  assert.equal(await notice.count(), 0, "They were told twice");
  // The workspace has people and an app. There is nothing to get started with.
  assert.equal(await dev.button("Get started").count(), 0);
  await running.stop();
}

/** An instance that sends email. An invitation that was not sent waits for nobody. */
export async function browserFirstEmail(database: Postgres, browser: Browser) {
  const post = await startMailServer();
  const { SNOWBLOCKS_PUBLIC_ORIGIN: _, ...hosting } = mailSettings(database, post);
  const place = await visitors(database, browser, "first-email", hosting);
  const { running, origin, open } = place;
  const alex = await open(430, 800);
  await alex.page.goto(origin + "/create");
  await alex.titled("Sign in to create a workspace");
  await alex.signIn("alex");
  await alex.page.getByLabel("Workspace name").fill("Harbour");
  await alex.button("Create workspace").tap();
  await alex.titled("Get started");
  const invite = step(alex, "Invite a teammate");
  await invite.is("to do");
  // The other step is still here after the first one, and the keyboard with it.
  const app = step(alex, "Add an app");
  await app.button("Add an app").press("Enter");
  await alex.page.getByLabel("Name", { exact: true }).fill("CRM");
  await alex.page.getByLabel("Web address").fill(crm.destination);
  await alex.page.keyboard.press("Enter");
  await app.is("done");
  await focused(alex.page, app.button("Add another"));
  post.plan("rcpt", "550 5.1.1 No such user");
  await invite.button("Invite a teammate").tap();
  const form = alex.page.getByRole("dialog", { name: "Invite a teammate" });
  const email = form.getByLabel("Email address");
  await email.tap();
  await alex.page.setViewportSize({ width: 430, height: 420 });
  await email.fill("erni@example.com");
  await touchable(alex.page, "dialog");
  await fits(alex.page);
  await capture(alex.page, "start-email-keyboard-430");
  // With the keyboard open the button is further down, and nothing lies over it.
  const send = form.getByRole("button", { name: "Send email" });
  await send.scrollIntoViewIfNeeded();
  await send.tap({ trial: true });
  await send.tap();
  await alex.page.setViewportSize({ width: 430, height: 800 });
  await form.getByText("Not sent. The mail server refused this address.").first().waitFor();
  await form.getByRole("button", { name: "Done" }).tap();
  await form.getByRole("button", { name: "Close" }).tap();
  await form.waitFor({ state: "hidden" });
  await invite.is("to do");
  await invite.says(/The email to them wasn’t sent/);
  await alex.look("start-unsent-430");
  await invite.button("Invite a teammate").tap();
  await form.getByRole("button", { name: /^Change address/ }).tap();
  const question = alex.page.getByRole("alertdialog");
  await question.getByLabel("Email address").fill("erin@example.com");
  await question.getByRole("button", { name: "Send email" }).tap();
  await form
    .getByText(/^Accepted by the mail server/)
    .first()
    .waitFor();
  await form.getByRole("button", { name: "Close" }).tap();
  await form.waitFor({ state: "hidden" });
  await invite.is("done");
  await alex.look("start-sent-430");
  await alex.context.close();
  await running.stop();
  await post.close();
}
