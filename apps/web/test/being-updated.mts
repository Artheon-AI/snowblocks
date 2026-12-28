// An instance is updated while people have it open: who hears of it and when, and that nobody loses
// what they were typing.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";

import type { Browser, Page } from "playwright";

import { add, added, sales, fillOwn } from "./blocks.mts";
import { visitors } from "./invitations.mts";
import { crowd } from "./passwords-browser.mts";
import { signIn } from "./team.mts";
import { startReleases, updates, versions } from "./updates.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

/** Resolves once this very page is gone and another one loaded in its place. */
async function reloads(page: Page) {
  await page.evaluate(() => Object.assign(window, { before: true }));
  return () => page.waitForFunction(() => !("before" in window) && document.body.innerText !== "");
}

/** What people see, for whoever changes it. */
async function show(page: Page, name: string) {
  const folder = process.env.SNOWBLOCKS_PICTURES;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  await page.screenshot({ path: path.join(folder, name + ".png"), animations: "disabled" });
}

export async function browserUpdating(database: Postgres, browser: Browser) {
  const releases = await startReleases(versions.new, ["Accounts have <b>names</b> and photos."]);
  const service = updates(database, releases.url, versions.new);
  const place = await visitors(database, browser, "updating-browser", service.hosting);
  const { settings, come } = await crowd(place);
  const webPort = Number(new URL(place.origin).port);
  const [alex, phone, cam, desk, bea] = await Promise.all([
    ...[come("alex", 1200, 900), come("alex", 320, 640)],
    ...[come("cam", 1200, 900), come("cam", 1200, 900)],
    place.open(430, 800),
  ] as const);
  const asked: string[] = [];
  cam.page.on("request", (request) => asked.push(new URL(request.url()).pathname));
  await bea.page.goto(place.origin);

  // An administrator looks for a version now, and hears of it on every device.
  await settings(alex, "Snowblocks instance");
  await alex.button("Check now").tap();
  await alex.says(`${versions.new} is available`);
  const link = alex.page.getByRole("link", { name: "What’s new" });
  const page = new RegExp(`^https://github\\.com/.*/tag/v${versions.new}$`);
  assert.match((await link.getAttribute("href"))!, page);
  const notice = `Snowblocks ${versions.new} is available`;
  await phone.page.reload();
  await phone.says(notice);
  await show(phone.page, "available-phone");
  await phone.button("Not now").tap();
  await phone.page.getByText(notice).waitFor({ state: "detached" });
  await alex.page.reload();
  await alex.titled("North");
  await settings(alex, "Snowblocks instance");
  await alex.says(`${versions.new} is available`);
  await show(alex.page, "available");

  // While others are typing and arranging their apps, they update it.
  const { running, instance_id } = place;
  const north = await (await signIn(running.url, instance_id, "alex")).enter("North");
  await added(await add(north, { ...sales, name: "Orchard" }));
  const orchard = desk.button(/^Orchard, opens/);
  await orchard.waitFor();
  await cam.button("Add to your rail").first().tap();
  await fillOwn(cam.page, "Meanwhile", "meanwhile.example");
  await bea.page.getByLabel("Username").fill("bea");
  const gone = {
    ...{ alex: await reloads(alex.page), phone: await reloads(phone.page) },
    ...{ cam: await reloads(cam.page), desk: await reloads(desk.page) },
    ...{ bea: await reloads(bea.page) },
  };
  assert.equal(await cam.page.getByText(versions.new).count(), 0);
  await alex.button("Update").tap();
  const question = alex.page.getByRole("alertdialog", { name: `Update to ${versions.new}?` });
  await show(alex.page, "question");
  await question.getByRole("button", { name: "Update" }).tap();
  await service.noticed();
  // The service downloads first, so the page hears of the update before nobody answers.
  const going = `Updating to ${versions.new}. Snowblocks is away for about a minute.`;
  await alex.says(going);
  const away = "Snowblocks is being updated";
  const save = cam.button("Add 1 app");
  const next = await service.update(place.running, {
    webPort,
    async meanwhile() {
      await Promise.all([cam, alex, phone].map((one) => one.says(away)));
      await alex.says(going);
      await save.press("Enter");
      await cam.page.getByRole("dialog").getByRole("alert").first().waitFor();
      await orchard.press("Shift+F10");
      await desk.page.getByRole("menuitem", { name: "Remove from my rail" }).press("Enter");
      await desk.page.getByRole("region", { name: "Changes to your rail" }).waitFor();
      await show(desk.page, "rail-while-away");
      await show(cam.page, "form-while-away");
      await show(alex.page, "settings-while-away");
      await show(phone.page, "phone-while-away");
    },
    async behind() {
      // Who comes now is told as well.
      const late = await place.open(430, 800);
      await late.page.goto(place.origin);
      await late.says(away);
      await show(late.page, "opened-while-away");
      await late.context.close();
      // The page with the sign-in never asks by itself, and says so once it does.
      await bea.page.getByLabel("Password", { exact: true }).fill("not yet");
      await bea.button("Sign in").tap();
      await bea.says(away);
    },
  });

  // Whoever did nothing has the new page at once. What the others typed is there, and is saved.
  await gone.phone();
  await phone.titled("North");
  assert.equal(await phone.page.getByText(notice).count(), 0);
  // The page asks again by itself for the change that got no answer, and only then goes.
  await gone.desk();
  await desk.titled("North");
  await desk
    .button(/^Add to your rail/)
    .first()
    .waitFor();
  assert.equal(await orchard.count(), 0);
  await cam.says("Snowblocks is back");
  assert.equal(await bea.page.getByLabel("Username").inputValue(), "bea");
  await cam.button("Try again").or(save).press("Enter");
  await gone.cam();
  await cam.titled("North");
  await cam
    .button(/^Meanwhile/)
    .first()
    .waitFor();
  assert(!asked.some((path) => path.startsWith("/api/version")), asked.join(" "));

  // The page of the administrator goes once they are done with the settings.
  await alex.says(`Snowblocks ${versions.old}`);
  await alex.page.keyboard.press("Escape");
  await gone.alex();
  await alex.titled("North");

  // One that does not work is said to them alone, on the next page too, until they have read it.
  await settings(alex, "Snowblocks instance");
  await alex.button("Update").tap();
  await question.getByRole("button", { name: "Update" }).tap();
  await service.noticed();
  const problem = { error: "no_space", message: "The disk is full.", next: "Make room on it." };
  const closed = await reloads(alex.page);
  const back = await service.update(next, { webPort, problem });
  await alex.says(
    `so ${versions.old} runs again. Nothing was lost. The disk is full. Make room on it.`,
  );
  await alex.button("Try again").waitFor();
  await show(alex.page, "failed");
  await alex.page.keyboard.press("Escape");
  // The page goes by itself now, which must not meet the reload below.
  await closed();
  await alex.says(`The update to ${versions.new} didn’t work`);
  await alex.says(`Snowblocks ${versions.old} runs again. Nothing was lost. The disk is full.`);
  await show(alex.page, "failed-notice");
  await Promise.all([
    alex.page.waitForResponse((answer) => answer.url().endsWith("/api/version/dismiss")),
    alex.button("Dismiss").tap(),
  ]);
  await alex.page.reload();
  await alex.titled("North");
  assert.equal(await alex.page.getByText(versions.new).count(), 0);
  await cam.page.reload();
  await cam.titled("North");
  assert.equal(await cam.page.getByText(/didn’t work/).count(), 0);
  await back.stop();
  await releases.close();
}
