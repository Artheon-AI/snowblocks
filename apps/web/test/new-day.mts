import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser } from "playwright";

import { driver, saveContacts } from "./contacts.mts";
import { webOrigin, workspacePassword } from "./support.mts";
import { expect, seedTeam, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const hour = 3600_000;
/** How long the day still lasts there. The zone is 11 hours behind, all year. */
const leftOfDay = () => 24 * hour - ((Date.now() - 11 * hour) % (24 * hour));

/**
 * Two pages stay open over a night, on machines in other time zones than the workspace. The clock
 * of the browser goes on by a day. The one of the server cannot, so it gets a time zone in which it
 * is the same time of the next day, and the pages do not hear of that.
 */
export async function browserNewDay(database: Postgres, browser: Browser) {
  const [here, dayAfter] = ["Pacific/Pago_Pago", "Pacific/Tongatapu"];
  // Another midnight during the test would be one more night.
  if (leftOfDay() < hour / 30) await delay(leftOfDay());
  const { running, instance_id } = await seedTeam(database, "new-day-browser");
  const origin = await webOrigin("127.0.0.1", running.url);
  const alex = await signIn(running.url, instance_id, "alex");
  const north = await alex.enter("North");
  const { workspace_id } = north.context;
  const isIn = (zone: string) =>
    database.sql(`UPDATE workspaces SET time_zone='${zone}' WHERE id='${workspace_id}'`);
  isIn(here);
  const dayIn = (days: number) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: here }).format(Date.now() + days * 24 * hour);

  const task = (title: string, due: string) => ({
    ...{ kind: "task", id: crypto.randomUUID() },
    add: { title, due, owner: alex.actor.account_id },
  });
  const tasks = [task("Call Beth", dayIn(0)), task("Prepare the demo", dayIn(1))];
  await expect(await saveContacts(north, tasks as never), 200);
  const [ida, bea, cy] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  const contact = { id: crypto.randomUUID(), add: { first_name: "Ida" } };
  const deal = (id: string, name: string, days: number) => ({
    ...{ kind: "deal", id },
    add: { name, contacts: [{ id: contact.id }], expected_close: dayIn(days) },
  });
  const deals = [deal(ida, "Today", 0), deal(bea, "Next week", 7), deal(cy, "Much later", 60)];
  await expect(await saveContacts(north, [contact, ...deals] as never), 200);

  async function open(place: string, timezoneId: string) {
    const context = await browser.newContext({
      ...{ timezoneId, viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    await page.clock.install();
    await page.route(/\/api\/workspaces(\/[^/]+\/open)?$/, async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replaceAll(dayAfter, here);
      await route.fulfill({ response, body });
    });
    await page.goto(`${origin}/instances/${instance_id}/workspaces/${workspace_id}?page=${place}`);
    await page.getByLabel("Username").fill("alex");
    await page.getByLabel("Password", { exact: true }).fill(workspacePassword);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    /** How often it asked for the tasks by day. */
    let asked = 0;
    page.on("request", (request) => {
      const body = request.url().endsWith("/records/list") ? request.postData() : undefined;
      if (body?.includes('"by_day":true')) asked++;
    });
    return { page, asked: () => asked };
  }
  const evening = await open("crm-tasks", "America/Havana");
  const group = (name: string, title: string) =>
    evening.page
      .getByRole("region", { name, exact: true })
      .getByRole("listitem", { name: title, exact: true });
  await group("Today", "Call Beth").waitFor();
  await group("Upcoming", "Prepare the demo").waitFor();

  const work = await open("crm-deals-open", "Europe/Prague");
  const table = driver(work.page);
  const update = work.page.getByRole("button", { name: "Update rows" });
  await table.cell(ida).waitFor();
  await work.page.keyboard.press("/");
  await work.page.getByRole("combobox", { name: "Filter by" }).fill("Expected close");
  await work.page.getByRole("option", { name: "Expected close", exact: true }).click();
  await work.page.getByRole("option", { name: "In the next 30 days", exact: true }).click();
  // The keyboard goes to the condition once its list is closed.
  await work.page.locator('[data-part="value"]:focus').waitFor();
  await table.counts(2);
  await table.type(ida, "Signed today");

  // Everybody goes home, and their machines sleep.
  isIn(dayAfter);
  const before = evening.asked();
  await Promise.all([evening, work].map(({ page }) => page.clock.fastForward(24 * hour)));
  await group("Overdue", "Call Beth").waitFor();
  await group("Today", "Prepare the demo").waitFor();
  // Whoever was typing finds it as they left it, and what is out by now goes after that.
  await table.shows(ida, "Signed today");
  await update.waitFor();
  assert.equal(await table.input.inputValue(), "Signed today");
  await work.page.keyboard.press("Enter");
  await table.shows(ida, "Signed today");
  await update.click();
  await table.counts(1);
  await table.cell(bea).waitFor();
  assert.equal(await table.cell(ida).count(), 0);

  // One question was enough for this day, however long the page stays open.
  await evening.page.clock.fastForward(Math.min(3 * hour, leftOfDay() - hour / 60));
  await evening.page.waitForTimeout(500);
  assert.equal(evening.asked() - before, 1);
}
