// An agent changed too much, and somebody takes it back: a part, then the rest, with a pause.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Page } from "playwright";

import { connected } from "./agent-program.mts";
import { visit } from "./blocks.mts";
import { saveContacts } from "./contacts.mts";
import { nextRequest, webOrigin } from "./support.mts";
import { expect, seedTeam, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

/** One request takes back 500 records, and only whole changes. So each of these takes one. */
const [SAVES, EACH] = [4, 400];

export async function browserRun(database: Postgres, browser: Browser) {
  const { running, instance_id } = await seedTeam(database, "run-browser");
  const { url } = running;
  const origin = await webOrigin("127.0.0.1", url);
  const alex = await signIn(url, instance_id, "alex");
  const north = await alex.enter("North");
  const { workspace_id } = north.context;
  const saves = Array.from({ length: SAVES }, (_, save) =>
    Array.from({ length: EACH }, (_, at) => ({
      ...{ id: crypto.randomUUID(), add: { first_name: `P${String(save)}-${String(at)}` } },
    })),
  );
  for (const people of saves) await expect(await saveContacts(north, people), 200);

  const program = await connected(url, alex, "Helper");
  const agent = await program.connect();
  for (const people of saves) {
    const records = people.map(({ id }) => ({ id, set: { location: "Oslo" } }));
    const { isError, structuredContent } = await agent.callTool({
      name: "record_edit",
      arguments: { records, workspace: "North" },
    });
    assert(!isError, JSON.stringify(structuredContent).slice(0, 500));
  }
  // A colleague knew better about one of the first.
  const cam = await (await signIn(url, instance_id, "cam")).enter("North");
  const known = saves[0]![7]!;
  const edit = [{ field: "location", saw: "Oslo", want: "Porto" }];
  await expect(await saveContacts(cam, [{ id: known.id, edit }]), 200);

  const address = `${origin}/instances/${instance_id}/workspaces/${workspace_id}`;
  const [dev, other] = await Promise.all(
    ["dev", "cam"].map((who) =>
      visit(browser, address, "North", who, { width: 1200, height: 768 }),
    ),
  );
  assert(dev && other);
  const { page, button } = dev;
  const status = async (of: Page, text: string) => {
    const said = of.locator("#sheet header").getByRole("status");
    for (let waited = 0; ; waited += 25) {
      const now = (await said.allInnerTexts()).join();
      if (now === text) return;
      assert(waited < 8000, `It says ${now} and not ${text}`);
      await delay(25);
    }
  };
  await button("CRM").press("Enter");
  await button("Recent changes").press("Enter");
  const run = page.getByRole("listitem").filter({ hasText: "Helper for alex made 4 changes" });
  await run.getByRole("link", { name: "Show all 4 changes" }).press("Enter");
  // The last one alone.
  await page.getByRole("button", { name: "Undo all 400" }).first().press("Enter");
  await status(page, "1 of 4 changes taken back");

  // Then the others, until they stop to think. What is under way is finished.
  const first = await nextRequest(page, /\/records\/undo$/).holdsReply();
  await button("Undo the other 3").press("Enter");
  await button("Undoing…").waitFor();
  await first.done;
  const second = await nextRequest(page, /\/records\/undo$/).holdsReply();
  await first.release();
  await status(page, "2 of 4 changes taken back");
  await button("Stop").press("Enter");
  await second.done;
  await second.release();
  await status(page, "Stopped at 3 of 4");
  const left = () =>
    database.sql(`SELECT string_agg(location || ' ' || n, ', ' ORDER BY location) FROM (
      SELECT location, count(*) AS n FROM contacts
      WHERE workspace_id='${workspace_id}' AND location <> '' GROUP BY 1) l`);
  assert.equal(left(), "Oslo 399, Porto 1");

  // After a reload it is the same undo that goes on, also when an answer is lost.
  await other.page.goto(page.url());
  await status(other.page, "3 of 4 changes taken back");
  await page.reload();
  await status(page, "Stopped at 3 of 4");
  await nextRequest(page, /\/records\/undo$/).losesReply();
  await button("Go on").press("Enter");
  await status(page, "All of it was taken back, except what stayed");
  const what = page.getByRole("region", { name: "What stayed" });
  // The name of the field comes a moment later.
  await what.getByText(/The undo wanted/).waitFor();
  const stayed = await what.innerText();
  assert.equal(
    stayed.replaceAll(/\s+/g, " "),
    "What stayed The location of P0-7 stayed Porto. The undo wanted it empty. It changed since.",
  );
  await status(other.page, "All of it was taken back, except what stayed");
  assert.equal(left(), "Porto 1");
  assert.equal(
    database.sql(`SELECT string_agg(n::text, ',' ORDER BY n) FROM (SELECT count(*) AS n
      FROM record_changes WHERE workspace_id='${workspace_id}' AND undoes IS NOT NULL
      GROUP BY run) r`),
    "1,3",
  );
  // Nothing is left to go on with.
  const keeps = async () =>
    (await page.evaluate(() => Object.keys(localStorage).join())).includes("snowblocks:undos");
  assert(!(await keeps()), "An undo that is finished is still on this machine");

  // One that is stopped goes when they sign out. It is that of the three, undone.
  const undo = database.sql(`SELECT run FROM record_changes WHERE workspace_id='${workspace_id}'
    AND undoes IS NOT NULL GROUP BY run HAVING count(*) = 3`);
  await page.goto(`${address}?page=crm-changes-${undo}`);
  const again = await nextRequest(page, /\/records\/undo$/).holdsReply();
  await button("Undo all").press("Enter");
  await again.done;
  await again.release();
  await button("Stop").press("Enter");
  await button("Go on").waitFor();
  assert(await keeps(), "Nobody could go on after a reload");
  // Settings open at the account, also from inside the CRM.
  await button("Settings").press("Enter");
  await button("Log out this device").press("Enter");
  await button("Sign in").waitFor();
  assert(!(await keeps()), "An undo is still on this machine after signing out");
  await agent.close();
  await program.close();
  await running.stop();
}
