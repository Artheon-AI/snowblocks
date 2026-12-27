// Ready-made apps on the screen: every logo comes with Snowblocks itself, and stays until someone
// chooses another picture.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { Browser } from "playwright";

import { add, added, sales, reader, visit } from "./blocks.mts";
import { webOrigin } from "./support.mts";
import { seedTeam, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const read = (file: string) => JSON.parse(readFileSync(file, "utf8")) as unknown;
const { apps: all } = read("catalog/apps.json") as {
  apps: { id: string; name: string; offered: boolean }[];
};
/** Nobody can add one that is no longer offered. */
const apps = all.filter(({ offered }) => offered);
const { app: desktop } = read("apps/desktop/tauri.conf.json") as {
  app: { security: { csp: string } };
};
/** What the desktop app lets a page show. */
const pictures = desktop.security.csp.split(";").find((rule) => rule.trim().startsWith("img-src"))!;

export async function browserLogos(database: Postgres, browser: Browser) {
  const saved = reader(database);
  const { running, instance_id } = await seedTeam(database, "logos-browser");
  const origin = await webOrigin("127.0.0.1", running.url);
  const owner = await signIn(running.url, instance_id, "alex");
  const north = await owner.enter("North");
  for (const { id, name } of apps)
    await added(
      await add(north, {
        ...sales,
        name,
        app: id,
        glyph: "logo",
        destination: "https://a.example/",
      }),
    );

  const address = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const alex = await visit(browser, address, "North", "alex", { width: 1200, height: 768 });
  const { page, context, button, tile } = alex;
  // Nothing but the instance can be reached, and the desktop app would allow every picture too.
  const elsewhere: string[] = [];
  await context.route(
    (url) => url.origin !== origin,
    (route) => {
      elsewhere.push(route.request().url());
      return route.abort();
    },
  );
  await context.route(address, async (route) => {
    const response = await route.fetch();
    const headers = { ...response.headers(), "content-security-policy": pictures };
    await route.fulfill({ response, headers });
  });
  await page.reload();
  await tile("Notion").waitFor();
  const shown = await page
    .locator('button[aria-label$="outside Snowblocks"] img')
    .evaluateAll(async (logos) =>
      Promise.all(
        (logos as HTMLImageElement[]).map(async (logo) => {
          await logo.decode();
          return [new URL(logo.src).origin, logo.naturalWidth > 0];
        }),
      ),
    );
  assert.deepEqual(
    shown,
    apps.map(() => [origin, true]),
  );

  // The logo is no matter of the name. A letter and a symbol can take its place, and it comes back.
  const logo = (name: string) => tile(name).locator("img");
  const form = page.getByRole("dialog", { name: /^Edit / });
  async function edited(change: () => Promise<unknown>) {
    await button("Edit").press("Enter");
    await form.waitFor();
    await change();
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await form.waitFor({ state: "hidden" });
    const { app, glyph } = (await saved(north)).blocks[
      apps.findIndex(({ id }) => id === "notion")
    ]!;
    assert.equal(app, "notion");
    return glyph;
  }
  const choose = (name: string) => () =>
    form.getByRole("radio", { name, exact: true }).check({ force: true });
  await tile("Notion").press("Enter");
  await alex.heading("Notion");
  await page.locator("#sheet img").waitFor();
  await page.getByRole("tab", { name: "Notion" }).locator("img").waitFor();
  const renamed = () => page.getByLabel("Name", { exact: true }).fill("Client wiki");
  assert.equal(await edited(renamed), "logo");
  await logo("Client wiki").waitFor();
  assert.equal(await edited(choose("First letter")), null);
  await logo("Client wiki").waitFor({ state: "detached" });
  assert.equal(await edited(choose("Mail")), "mail");
  assert.equal(await edited(choose("Notion logo")), "logo");
  await logo("Client wiki").waitFor();
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox").fill("Client wiki");
  await page
    .getByRole("option", { name: /Client wiki/ })
    .locator("img")
    .waitFor();

  assert.deepEqual(elsewhere, []);
  await context.close();
  await running.stop();
}
