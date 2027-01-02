// Somebody changes more contacts than one save takes, and takes it back, while a colleague edits.
import assert from "node:assert/strict";

import type { Browser, Page } from "playwright";

import { visit } from "./blocks.mts";
import { driver, saveContacts, table } from "./contacts.mts";
import { webOrigin } from "./support.mts";
import { expect, seedTeam, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const [MANY, FIRST] = [1200, 500];

export async function browserLargeChange(database: Postgres, browser: Browser) {
  const { running, instance_id } = await seedTeam(database, "large-change-browser");
  const north = await (await signIn(running.url, instance_id, "alex")).enter("North");
  const { workspace_id } = north.context;
  const people = Array.from({ length: MANY }, (_, at) => ({
    ...{ id: crypto.randomUUID(), add: { first_name: `P${String(at).padStart(4, "0")}` } },
  }));
  for (let at = 0; at < MANY; at += 400)
    await expect(await saveContacts(north, people.slice(at, at + 400)), 200);

  const origin = await webOrigin("127.0.0.1", running.url);
  const address = `${origin}/instances/${instance_id}/workspaces/${workspace_id}`;
  const [dev, cam] = await Promise.all(
    ["dev", "cam"].map(async (who) => {
      const one = await visit(browser, address, "North", who, { width: 1280, height: 800 });
      const people = driver(one.page);
      await one.page.goto(`${address}?page=crm-contacts`);
      await people.counts(MANY);
      return { ...one, ...people };
    }),
  );
  assert(dev && cam);
  const says = (page: Page, text: string | RegExp) =>
    page
      .getByText(text)
      .first()
      // What one is at comes with the news, or is asked for after ten seconds without any.
      .waitFor({ timeout: 15_000 })
      .catch(async () => {
        const now = await page.locator("body").innerText();
        assert.fail(`Nothing says ${String(text)} in ${now}`);
      });
  const locations = () =>
    database.sql(`SELECT string_agg(location || ' ' || n, ', ' ORDER BY location) FROM (
      SELECT location, count(*) AS n FROM contacts
      WHERE workspace_id='${workspace_id}' AND location <> '' GROUP BY 1) l`);
  /**
   * Each job rests once it is so far, so that people have the time to do something meanwhile. The
   * news say how far one is every two seconds at most, so it waits for that before.
   */
  const rests = () =>
    database.sql(`CREATE OR REPLACE FUNCTION job_rests() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN NEW.retry_at := clock_timestamp() + CASE
        WHEN NEW.done < ${String(FIRST)} THEN interval '2.5 seconds' ELSE interval '1 hour' END; RETURN NEW; END $$;
      CREATE TRIGGER job_rests BEFORE UPDATE ON jobs FOR EACH ROW
      WHEN (NEW.done > 0 AND NEW.done < NEW.total AND NEW.ended_at IS NULL)
      EXECUTE FUNCTION job_rests()`);
  const goesOn = () =>
    database.sql("DROP TRIGGER job_rests ON jobs; UPDATE jobs SET retry_at = NULL");

  rests();
  await dev.page.getByRole("grid").getByRole("checkbox").first().click();
  await says(dev.page, "1,200 selected");
  await dev.button("Edit a field").click();
  await dev.page.keyboard.type("Location");
  await dev.page.keyboard.press("Enter");
  await dev.page.keyboard.type("Oslo");
  await dev.page.keyboard.press("Enter");
  await says(dev.page, "Changing Location, 500 of 1,200");
  await dev.page.reload();
  await says(dev.page, "Changing Location, 500 of 1,200");
  await says(dev.page, "You are changing 1,200 contacts");

  // The colleague reads who is at it, and gets on with two that it did not reach yet.
  await says(cam.page, "dev is changing 1,200 contacts");
  assert.equal(await cam.page.getByText("Changing Location").count(), 0);
  const waits = new Set(
    database
      .sql(`SELECT id FROM contacts WHERE workspace_id='${workspace_id}' AND location IS NULL`)
      .split("\n"),
  );
  const shown = (await cam.page.evaluate(table)).rows.map(({ id }) => id).slice(0, 12);
  const [known, typed] = shown.filter((id) => waits.has(id));
  assert(known && typed, "Nobody in sight waits for the change");
  await cam.select(known);
  const edit = [{ field: "location", saw: null, want: "Porto" }];
  const place = await (await signIn(running.url, instance_id, "cam")).enter("North");
  await expect(await saveContacts(place, [{ id: known, edit }]), 200);
  await cam.type(typed, "Half a na");
  goesOn();
  await says(dev.page, "Location changed for 1,199 contacts");
  await says(dev.page, "1 was skipped");
  await cam.page.getByText("is changing").waitFor({ state: "detached" });
  await cam.shows(typed, "Half a na");
  assert.deepEqual(
    (await cam.page.evaluate(table)).rows.map(({ id }) => id).slice(0, 12),
    shown,
    "The rows moved under somebody who types",
  );
  await cam.page.keyboard.type("me");
  await cam.page.keyboard.press("Enter");
  await cam.shows(typed, "Half a name");
  assert.equal(locations(), "Oslo 1199, Porto 1");

  // What was skipped has its reason.
  await dev.button("Look").click();
  await says(dev.page, "1 contact changed since");
  await says(dev.page, "cam changed the location since");

  // The way back can be stopped as well, and goes on where it was.
  rests();
  await dev.button("Undo all").click();
  // The last part, which was smaller, goes first.
  await says(dev.page, /^Undoing, (699|700) of 1,199$/);
  await dev.button("Stop").first().click();
  await says(dev.page, /^Stopped undoing after (699|700) of 1,199 contacts$/);
  goesOn();
  assert.equal(locations(), "Oslo 500, Porto 1");
  await dev.page.reload();
  await dev.button("Go on").first().click();
  await says(dev.page, "Location put back for 500 contacts");
  assert.equal(locations(), "Porto 1");
  await dev.page.getByLabel("Dismiss").click();
  await dev.page.reload();
  await says(dev.page, "All of it was taken back");
  assert.equal(await dev.page.getByText("Location put back for").count(), 0);

  // Its parts are nothing that anybody did.
  await cam.button("Recent changes").click();
  const lines = cam.page.locator("#sheet").getByRole("listitem");
  await lines.filter({ hasText: "dev changed the location of 1,199 contacts" }).waitFor();
  const own = await lines.filter({ hasText: /dev (changed|put back)/ }).allInnerTexts();
  assert.equal(own.length, 3, own.join("\n"));
  await running.stop();
}
