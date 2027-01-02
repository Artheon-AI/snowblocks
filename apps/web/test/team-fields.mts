// An Editor adds a field of the team in a table, renames it and deletes it, while a Viewer has the
// same table.
import assert from "node:assert/strict";

import type { Browser, Page } from "playwright";

import { visit } from "./blocks.mts";
import { driver, saveContacts } from "./contacts.mts";
import { webOrigin } from "./support.mts";
import { expect, seedTeam, signIn, type Member } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const screen = { width: 1440, height: 900 };

export async function browserTeamFields(database: Postgres, browser: Browser) {
  const { running, instance_id } = await seedTeam(database, "team-fields-browser");
  const north = await (await signIn(running.url, instance_id, "alex")).enter("North");
  const members = JSON.parse(await expect(await north.list(), 200)) as Member[];
  const dev = members.find(({ username }) => username === "dev")!;
  await expect(await north.change(dev, "viewer"), 204);
  const [ida, acme] = [crypto.randomUUID(), crypto.randomUUID()];
  const records = [
    { kind: "company", id: acme, add: { name: "Acme", description: "Makes rockets" } },
    { kind: "contact", id: ida, add: { first_name: "Ida", companies: [{ id: acme }] } },
  ];
  await expect(await saveContacts(north, records as never), 200);

  const origin = await webOrigin("127.0.0.1", running.url);
  const at = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const people = await Promise.all(
    ["cam", "dev"].map((who) => visit(browser, at, "North", who, screen)),
  );
  const [cam, viewer] = people.map(({ page }) => page) as [Page, Page];
  await Promise.all([cam, viewer].map((page) => page.goto(`${at}?page=crm-contacts`)));
  const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
  const heading = (page: Page, name: string) => page.getByRole("columnheader", { name });

  // It is the last column at once, and takes a value.
  await button(cam, "Add a column").click();
  await cam.getByPlaceholder("Find a field").fill("Nickname");
  await cam.keyboard.press("Enter");
  await button(cam, "Add field").click();
  await heading(cam, "Nickname").waitFor();
  const field = database
    .sql(`SELECT key FROM record_fields WHERE workspace_id='${north.context.workspace_id}'`)
    .trim();
  const table = driver(cam);
  await table.select(ida, field);
  await cam.keyboard.type("Idka");
  await cam.keyboard.press("Enter");
  await table.shows(ida, "Idka", field);

  // The Viewer hears of it without a reload, and can show it but not make one.
  await button(viewer, "Add a column").click();
  await viewer.getByRole("option", { name: "Nickname" }).waitFor();
  assert.equal(await viewer.getByText("New field").count(), 0);
  await viewer.getByRole("option", { name: "Nickname" }).click();
  await driver(viewer).shows(ida, "Idka", field);

  // A new name is in both windows, and the value is still there.
  await heading(cam, "Nickname").getByRole("button").first().click();
  await cam.getByRole("menuitem", { name: "Edit field" }).click();
  await cam.getByRole("switch", { name: "Ask for it in a new contact" }).click();
  await cam.getByLabel("Name", { exact: true }).fill("Called");
  await cam.keyboard.press("Enter");
  await Promise.all([cam, viewer].map((page) => heading(page, "Called").waitFor()));
  await driver(viewer).shows(ida, "Idka", field);

  // The window for a new one asks for it now, and the page of the new one has it.
  await button(cam, "New contact").first().click();
  const window = cam.getByRole("dialog", { name: "New contact" });
  await window.getByLabel("Name or email address").fill("Ole Vik");
  await window.getByLabel("Called").fill("Olle");
  await window.getByRole("button", { name: "Add contact" }).click();
  await cam.getByText("Olle", { exact: true }).first().waitFor();

  // Both show what the company of a contact says. What one of them changes is what the other sees.
  for (const page of [cam, viewer]) {
    await button(page, "Add a column").click();
    await page.getByPlaceholder("Find a field").fill("Company desc");
    await page.getByRole("option", { name: "Company › Description" }).click();
    await heading(page, "Company › Description").waitFor();
    await driver(page).shows(ida, "Makes rockets", "company.description");
  }
  await table.select(ida, "company.description");
  await cam.keyboard.type("Makes trains");
  await cam.keyboard.press("Enter");
  await driver(viewer).shows(ida, "Makes trains", "company.description");

  // An option that nobody has is saved with the value that needs it, and one undo takes back both.
  const tier = { name: "Tier", type: "choice", options: [{ name: "Gold", colour: "blue" }] };
  const adding = { workspace: north.context, operation_id: crypto.randomUUID() };
  const made = await expect(
    await north.send("records/fields/change", { ...adding, kind: "contact", add: tier }),
    200,
  );
  const { key } = (JSON.parse(made) as { field: { key: string } }).field;
  for (const page of [cam, viewer]) {
    await button(page, "Add a column").click();
    await page.getByPlaceholder("Find a field").fill("Tier");
    await page.getByRole("option", { name: "Tier", exact: true }).click();
    await heading(page, "Tier").waitFor();
  }
  const options = () =>
    database
      .sql(`SELECT name FROM record_options WHERE list='contact.${key}' AND removed_at IS NULL`)
      .trim();
  await table.select(ida, key);
  await cam.keyboard.press("Enter");
  await cam.getByPlaceholder("Find or add").fill("Silver");
  await cam.getByRole("option", { name: "Add “Silver”" }).click();
  await Promise.all([table, driver(viewer)].map((page) => page.shows(ida, "Silver", key)));
  assert.match(options(), /Silver/);
  await cam.keyboard.press("ControlOrMeta+z");
  const gone = { state: "detached" } as const;
  await viewer.getByText("Silver", { exact: true }).waitFor(gone);
  assert.equal(options(), "Gold");

  // Without the field the column is gone in both windows. What another Editor was typing stays.
  await table.select(ida, field);
  await cam.keyboard.type("Idunka");
  const id = database.sql(`SELECT id FROM record_fields WHERE key='${field}'`).trim();
  const deletion = { kind: "contact", id, remove: { count: 2 }, saw: { name: "Called" } };
  const by = { workspace: north.context, operation_id: crypto.randomUUID() };
  await expect(await north.send("records/fields/change", { ...by, ...deletion }), 200);
  await Promise.all(
    [cam, viewer].map((page) => heading(page, "Called").waitFor({ state: "detached" })),
  );
  await cam.getByText("alex deleted the field Called. What you typed is not saved.").waitFor();
  await cam.getByText("Ida, called: Idunka").waitFor();
  // It comes back with its values, and what they typed is saved.
  await button(cam, "Restore the field").click();
  await Promise.all([cam, viewer].map((page) => heading(page, "Called").waitFor()));
  await driver(viewer).shows(ida, "Idunka", field);

  await Promise.all(people.map(({ context }) => context.close()));
  await running.stop();
}
