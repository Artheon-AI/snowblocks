// Two people work at the next steps of the same deals, on a board and in a table, while a third
// one only looks.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Page } from "playwright";

import { visit } from "./blocks.mts";
import { driver, saveContacts } from "./contacts.mts";
import { webOrigin } from "./support.mts";
import { expect, seedTeam, signIn, type Member } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const screen = { width: 1440, height: 900 };

export async function browserNextStep(database: Postgres, browser: Browser) {
  const { running, instance_id } = await seedTeam(database, "next-step-browser");
  const north = await (await signIn(running.url, instance_id, "alex")).enter("North");
  const members = JSON.parse(await expect(await north.list(), 200)) as Member[];
  const member = (name: string) => members.find(({ username }) => username === name)!;
  await expect(await north.change(member("dev"), "viewer"), 204);
  const [ida, harbour, office] = [1, 2, 3].map(() => crypto.randomUUID()) as [string, ...string[]];
  const deal = (id: string, name: string) => ({
    ...{ kind: "deal", id },
    add: { name, contacts: [{ id: ida }], owner: member("cam").account_id },
  });
  const task = (title: string, about: string) => ({
    ...{ kind: "task", id: crypto.randomUUID() },
    add: { title, owner: member("cam").account_id, about: [{ kind: "deal", id: about }] },
  });
  const records = [
    { id: ida, add: { first_name: "Ida" } },
    ...[deal(harbour!, "Harbour"), deal(office!, "Office")],
    ...[task("Send the contract", harbour!), task("Measure the rooms", office!)],
  ];
  await expect(await saveContacts(north, records as never), 200);

  const origin = await webOrigin("127.0.0.1", running.url);
  const at = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const people = await Promise.all(
    ["alex", "cam", "dev"].map((who) => visit(browser, at, "North", who, screen)),
  );
  const [alex, cam, viewer] = people.map(({ page }) => page) as [Page, Page, Page];
  const go = (page: Page, place: string) => page.goto(`${at}?page=${place}`);
  await Promise.all([alex, cam, viewer].map((page) => go(page, "crm-deals")));
  const card = (page: Page, name: string) =>
    page.getByRole("article", { name: new RegExp(`^${name}, `) });
  const line = (page: Page) => page.locator("[data-line=step]");
  const says = (page: Page, name: string, text: string) =>
    card(page, name).getByText(text, { exact: true }).waitFor();
  await Promise.all([alex, cam, viewer].map((page) => says(page, "Harbour", "Send the contract")));

  // One finishes the step while the other changes its words. Those stay theirs, for that task.
  await card(cam, "Harbour").getByRole("button", { name: "Send the contract" }).last().click();
  await line(cam).pressSequentially("Send both contracts");
  await card(alex, "Harbour").getByRole("button", { name: "Finish Send the contract" }).click();
  const answer = card(alex, "Harbour").getByRole("textbox", { name: /^What comes next for / });
  await answer.waitFor();
  await alex.keyboard.type("Call Ida, tomorrow");
  await says(viewer, "Harbour", "No next step");
  assert.equal(await line(cam).inputValue(), "Send both contracts");
  await alex.keyboard.press("Enter");
  await Promise.all([alex, viewer].map((page) => says(page, "Harbour", "Call Ida")));
  assert.equal(await line(cam).inputValue(), "Send both contracts");
  await cam.keyboard.press("Enter");
  await says(cam, "Harbour", "Call Ida");

  // The answer belongs to the owner of the deal, and the words went to the task they were for.
  const owned = () =>
    database.sql(
      `SELECT t.title, a.username, t.finished_at IS NOT NULL FROM tasks t
       JOIN accounts a ON a.id=t.owner
       WHERE t.workspace_id='${north.context.workspace_id}' ORDER BY t.title`,
    );
  const want = ["Call Ida|cam|f", "Measure the rooms|cam|f", "Send both contracts|cam|t"].join(
    "\n",
  );
  for (let waited = 0; owned().trim() !== want; waited += 50) {
    assert(waited < 5000, `The tasks are ${owned()}`);
    await delay(50);
  }

  // Whoever only looks is offered nothing of it.
  assert.equal(await viewer.getByRole("button", { name: /^Finish / }).count(), 0);
  await card(viewer, "Harbour").click({ button: "right" });
  await viewer.getByRole("menuitem", { name: "Open", exact: true }).waitFor();
  assert.equal(await viewer.getByRole("menuitem", { name: /next step/ }).count(), 0);

  // A colleague adds the step while the table asks for one, and what was typed stays.
  await Promise.all([go(alex, "crm-deals-open"), go(cam, "crm-deals-open")]);
  const [hers, theirs] = [driver(alex), driver(cam)];
  await hers.shows(office!, "Measure the rooms", "next_step");
  await theirs.shows(office!, "Measure the rooms", "next_step");
  const box = hers.cell(office!, "next_step").getByRole("button", { name: /^Finish / });
  await box.click();
  await theirs.cell(office!, "next_step").getByText("No next step").waitFor();
  await theirs.select(office!, "next_step");
  await cam.keyboard.type("Order the desks, tomorrow");
  await hers.select(office!, "next_step");
  await alex.keyboard.type("Ask for a price");
  await cam.keyboard.press("Enter");
  await theirs.shows(office!, "Order the desks", "next_step");
  await alex.waitForTimeout(700);
  assert.equal(await hers.input.inputValue(), "Ask for a price");
  await alex.keyboard.press("Enter");
  // Both stand, and the one with a day comes first for everybody.
  for (const one of [hers, theirs]) await one.shows(office!, "Order the desks", "next_step");
  await Promise.all(people.map(({ context }) => context.close()));
  await running.stop();
}
