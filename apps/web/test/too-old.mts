// The desktop app when it and the instance do not fit. The gate in front of the instance says
// other levels, also while the app is connected, and writes down what the app sent.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { add, added, sales } from "./blocks.mts";
import { gate, type Host, type Tools } from "./connections.mts";
import { readAll } from "./converge/saved.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

/** It was updated and does not accept this app any more. */
const newer = { api_level: 9, oldest_client_level: 9 };
/** It is from before servers had a level. */
const older = {};
const appTooOld = "This app is too old for this instance";
const serverTooOld = "This instance is too old for this app";

export async function checkTooOld<Run extends Host>(database: Postgres, tools: Tools<Run>) {
  const live = await tools.instance(database);
  const at = await gate(live.running.url);
  let host = tools.start();
  const context = await tools.browser.newContext({
    ...{ viewport: { width: 1200, height: 768 }, reducedMotion: "reduce" },
  });
  const north = await live.enter("North");
  await added(await add(north, sales));
  try {
    await tools.connect(host, tools.browser, at.url);
    const page = await tools.openApp(context, live.origin, () => host);
    const button = (name: string | RegExp) => page.getByRole("button", { name });
    const heading = (name: string) => page.getByRole("heading", { name, exact: true }).waitFor();
    const names = async () => (await readAll(north)).blocks.map((block) => block.name);
    /** Only who it is and its levels, and nothing about the person. */
    const heardLittle = (since: number) => {
      const heard = at.heard.slice(since);
      assert(heard.length, "It was never asked");
      for (const { url, text } of heard) {
        assert.match(url, /^\/api\/(health|readiness)$/, "It was asked for more than that");
        assert.doesNotMatch(text, /bearer|Typed/i);
      }
    };

    // Of the same version, or newer and still fine with this app: not a word about it.
    for (const levels of [undefined, { api_level: 9, oldest_client_level: 1 }]) {
      at.tell(levels);
      await page.reload();
      await button(/^Sales, opens/).click();
      await heading("Sales");
      assert.doesNotMatch(await page.locator("body").innerText(), /too old|newer server|update/i);
    }

    // It is updated under a form that someone is typing in. What they typed stays, and the
    // app sends none of it.
    await button("Edit").press("Enter");
    const field = page.getByLabel("Name", { exact: true });
    await field.fill("Typed meanwhile");
    await at.quiet();
    at.tell(newer);
    // The page may still have a question there from before.
    at.serve(live.running.url);
    let since = at.heard.length;
    await field.press("Enter");
    await page.getByText(/Could not confirm/).waitFor({ timeout: 20_000 });
    assert.equal(await field.inputValue(), "Typed meanwhile");
    await page.keyboard.press("Escape");
    await heading(appTooOld);
    await page.getByText(/^1 change may not be saved/).waitFor();
    // This host is in no app that it could replace.
    await page.getByRole("link", { name: "Download the app" }).waitFor();
    heardLittle(since);
    assert.deepEqual(await names(), ["Sales"]);

    // Once it fits again they go on, still signed in and with their change.
    at.tell(undefined);
    await button("Retry").press("Enter");
    await button("Try again").press("Enter");
    await heading("Typed meanwhile");
    for (let i = 0; (await names())[0] !== "Typed meanwhile"; i++) {
      assert(i < 80, "The change was not saved");
      await delay(50);
    }

    // Nobody does anything, and an earlier version is put back there.
    await at.quiet();
    at.tell(older);
    at.serve(live.running.url);
    since = at.heard.length;
    await heading(serverTooOld);
    await page.getByText(/administrator of the instance/).waitFor();
    heardLittle(since);

    // The next start says the same before anyone signs in, and so does every other way there.
    host.quit();
    host = tools.start();
    since = at.heard.length;
    await page.reload();
    await heading(serverTooOld);
    assert.equal(await button(/Sign in/).count(), 0);
    const [connection] = (await host.known()).connections;
    await assert.rejects(host.call("begin", { connection: connection!.id }), /server_too_old/);
    await button("Connections").click();
    await button("Connect another").click();
    await button(/^It already runs somewhere/).click();
    await page.getByLabel("Invitation or address").fill(at.url);
    await page.getByLabel("Invitation or address").press("Enter");
    await page
      .getByRole("alert")
      .getByText(/^This instance is too old/)
      .waitFor();
    heardLittle(since);

    // Their session was kept all the while.
    at.tell(undefined);
    await page.reload();
    await button(/^Typed meanwhile, opens/).waitFor();
  } catch (error) {
    for (const page of context.pages())
      if (page.url().startsWith("http")) console.error(await page.locator("body").innerText());
    throw error;
  } finally {
    await context.close();
    host.quit();
    at.close();
    await live.running.stop();
  }
}
