import assert from "node:assert/strict";

import type { Browser } from "playwright";

import { inviter } from "./invitations.mts";
import { photo, png } from "./picture-files.mts";
import { post, webOrigin, workspacePassword } from "./support.mts";
import { expect, fits, seedTeam, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

/** Someone changes their name or photo, and whoever sees them has it without reloading. */
export async function browserNames(database: Postgres, browser: Browser) {
  const { running, instance_id } = await seedTeam(database, "names-browser");
  const { url } = running;
  const origin = await webOrigin("127.0.0.1", url);
  const alexApi = await signIn(url, instance_id, "alex");
  const guestApi = await signIn(url, instance_id, "guest");
  const north = await alexApi.enter("North");
  const invites = inviter(north);
  const { secret } = await invites.link("viewer");
  await expect(
    await post(url, "invitations/accept", { actor: guestApi.actor, secret }, guestApi.cookie),
    200,
  );
  await invites.link("viewer");

  async function open(username: string, viewport: { width: number; height: number }) {
    const context = await browser.newContext({ viewport, hasTouch: true, reducedMotion: "reduce" });
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    await page.goto(`${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`);
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Password", { exact: true }).fill(workspacePassword);
    await page.getByRole("button", { name: "Sign in", exact: true }).tap();
    await page.getByRole("heading", { name: "North", exact: true }).waitFor();
    async function settings(name: "You" | "Workspace") {
      if (viewport.width < 640) await page.getByRole("button", { name: "Open navigation" }).tap();
      await page.getByRole("button", { name: "Settings", exact: true }).tap();
      // Settings open with the person.
      if (name === "Workspace") await page.getByRole("button", { name, exact: true }).tap();
    }
    const says = (text: string | RegExp) => page.getByText(text).first().waitFor();
    return { page, context, settings, says };
  }
  const wide = { width: 1200, height: 768 };
  const alex = await open("alex", wide);
  const elsewhere = await open("alex", wide);
  const cam = await open("cam", wide);
  const dev = await open("dev", { width: 320, height: 640 });
  /** Each name of Settings is one that a screen reader can tell from the others. */
  const role = (who: string) =>
    dev.page.getByRole("combobox", { name: "Role of " + who, exact: true }).waitFor();
  async function rename(who: typeof alex, name: string) {
    await who.page.getByRole("button", { name: "Change name" }).tap();
    const question = who.page.getByRole("alertdialog", { name: "Change your name" });
    await question.getByLabel("Name", { exact: true }).fill(name);
    await question.getByRole("button", { name: "Save", exact: true }).tap();
    return question;
  }

  // Every account starts with its username, and nobody reads the same word twice.
  await elsewhere.says("Welcome back, alex");
  await dev.settings("Workspace");
  await role("cam");
  await dev.says(/invited by alex$/);

  await alex.settings("You");
  const question = await rename(alex, " Nora Berg ");
  await question.waitFor({ state: "hidden" });
  await alex.says("Your name is changed.");
  // In the members and in the invitations of an open page, and on their other device.
  await dev.says(/invited by Nora Berg \(alex\)$/);
  const members = dev.page.getByRole("listitem");
  await members.filter({ hasText: /Nora Berg\s*alex/ }).waitFor();
  await elsewhere.says("Welcome back, Nora Berg");
  await elsewhere.page.getByRole("button", { name: "Nora Berg, account menu" }).waitFor();

  // Two people may have the same name. The username tells them apart wherever they are named.
  await cam.settings("You");
  await (await rename(cam, "Nora Berg")).waitFor({ state: "hidden" });
  await role("Nora Berg (cam)");
  await members.filter({ hasText: /Nora Berg\s*cam/ }).waitFor();
  await members.filter({ hasText: /Nora Berg\s*alex/ }).waitFor();
  await dev.page.getByRole("button", { name: "Remove Nora Berg (cam)", exact: true }).tap();
  const remove = dev.page.getByRole("alertdialog", {
    name: "Remove Nora Berg (cam) from North?",
  });
  await remove.getByRole("button", { name: "Cancel" }).tap();

  // A name that could pass for something else is refused, and the field says why.
  const refused = await rename(cam, "\u202egreB aroN");
  await refused.getByText(/^Use 1 to 100 characters that people can see/).waitFor();
  await refused.getByRole("button", { name: "Cancel" }).tap();

  // The longest one, from right to left, leaves the username and the controls in place.
  const longest = "نورة".repeat(25);
  const body = { actor: guestApi.actor, from: "guest", name: longest };
  await expect(await post(url, "account/name", body, guestApi.cookie), 204);
  await role(`${longest} (guest)`);
  await dev.says(`Accepted by ${longest} (guest)`);
  await fits(dev.page);
  const row = members.filter({ has: dev.page.getByRole("combobox", { name: /guest/ }) });
  const username = await row.getByText("guest", { exact: true }).boundingBox();
  assert(username && username.x >= 0 && username.x + username.width <= 320);

  // An open form keeps the name that it replaces, so the later one stays.
  await alex.page.getByRole("button", { name: "Change name" }).tap();
  const late = alex.page.getByRole("alertdialog", { name: "Change your name" });
  const later = { actor: alexApi.actor, from: "Nora Berg", name: "Nora" };
  await expect(await post(url, "account/name", later, alexApi.cookie), 204);
  await late.getByLabel("Name", { exact: true }).fill("Alex");
  await late.getByRole("button", { name: "Save", exact: true }).tap();
  await late.getByText(/^Your name was changed meanwhile/).waitFor();
  await late.getByRole("button", { name: "Cancel" }).tap();
  await elsewhere.says("Welcome back, Nora");

  // Without a picture there is the first letter.
  async function choose(who: typeof cam, button: string, name: string, buffer: Buffer) {
    const chooser = who.page.waitForEvent("filechooser");
    await who.page.getByRole("button", { name: button }).tap();
    const mimeType = name.endsWith("png") ? "image/png" : "image/jpeg";
    await (await chooser).setFiles({ name, mimeType, buffer });
  }
  const listed = members.filter({ hasText: /Nora\s*alex/ });
  const menu = elsewhere.page.getByRole("button", { name: "Nora, account menu" });
  const place = elsewhere.page.getByRole("button", { name: "North, Switch workspace" });
  for (const where of [listed, menu, place]) {
    await where.getByText("N", { exact: true }).waitFor();
    assert.equal(await where.locator("img").count(), 0);
  }

  // A photo reaches the list of members and the other device of its person, and the picture of the
  // workspace everyone in it.
  await choose(alex, "Upload a photo", "portrait.jpg", photo());
  await listed.locator("img").waitFor();
  await menu.locator("img").waitFor();
  await choose(dev, "Upload a picture", "logo.png", png(300, 200, [20, 90, 160]));
  await place.locator("img").waitFor();
  await fits(dev.page);
  // An Editor sees both in the settings of the workspace and cannot change the picture.
  await cam.page.getByRole("button", { name: "Workspace", exact: true }).tap();
  await cam.says("Your role");
  const seenByCam = cam.page.getByRole("listitem").filter({ hasText: /Nora\s*alex/ });
  await seenByCam.locator("img").waitFor();
  assert.equal(await cam.page.getByRole("button", { name: /picture/ }).count(), 0);

  // Nor the time zone and the currency, and a page that shows them has the new ones at once.
  await cam.says("UTC");
  const from = { time_zone: "UTC", currency: "EUR" };
  const to = { time_zone: "Europe/Prague", currency: "CZK" };
  await expect(await north.send("settings", { workspace: north.context, from, to }), 204);
  await cam.says("Europe/Prague");
  await cam.page.getByRole("button", { name: "CRM", exact: true }).tap();
  await cam.says("Czech Koruna");
  const creates = (checked: boolean) =>
    cam.page.getByRole("switch", { name: "Create the company of a new contact", checked });
  await creates(true).waitFor();
  const off = { workspace: north.context, creates_companies: false };
  await expect(await north.send("crm/settings/change", off), 204);
  await creates(false).waitFor();
  assert.equal(await creates(false).isDisabled(), true);
  await cam.page.getByRole("button", { name: "Workspace", exact: true }).tap();

  // Removing them brings the letters back.
  await alex.page.getByRole("button", { name: "Remove the photo" }).tap();
  await dev.page.getByRole("button", { name: "Remove the picture" }).tap();
  for (const where of [listed, seenByCam, menu, place]) {
    await where.getByText("N", { exact: true }).waitFor();
    await where.locator("img").waitFor({ state: "detached" });
  }

  for (const { context } of [alex, elsewhere, cam, dev]) await context.close();
  await running.stop();
}
