// Somebody puts files on a deal while two others look at it, and each gets back what went up.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type { Browser, Page } from "playwright";

import { visit } from "./blocks.mts";
import { saveContacts } from "./contacts.mts";
import { webOrigin } from "./support.mts";
import { expect, seedTeam, signIn, type Member } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const screen = { width: 1280, height: 800 };
const pdf = readFileSync("apps/web/test/pdf/letters.pdf");
const drawing = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30" onload="parent.ran=1"><script>parent.ran=1</script></svg>',
);

export async function browserFiles(database: Postgres, browser: Browser) {
  const store = path.join(database.socket, "attachments");
  mkdirSync(store);
  const { running, instance_id } = await seedTeam(database, "files-browser", undefined, {
    SNOWBLOCKS_FILES: store,
  });
  const { url } = running;
  const north = await (await signIn(url, instance_id, "alex")).enter("North");
  const members = JSON.parse(await expect(await north.list(), 200)) as Member[];
  const dev = members.find(({ username }) => username === "dev")!;
  await expect(await north.change(dev, "viewer"), 204);
  const id = crypto.randomUUID();
  await expect(await saveContacts(north, [{ id, add: { last_name: "Berg" } }]), 200);
  const origin = await webOrigin("127.0.0.1", url);
  const at = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const [alex, cam, viewer] = await Promise.all(
    ["alex", "cam", "dev"].map(async (who) => {
      const one = await visit(browser, at, "North", who, screen);
      await one.page.goto(`${at}?page=record-contact-${id}`);
      await one.page.getByRole("tab", { name: /^Files/ }).click();
      await one.page.getByText("No files yet").waitFor();
      return one;
    }),
  );
  const add = (page: Page, ...files: { name: string; mimeType: string; buffer: Buffer }[]) =>
    page.getByLabel("Files to add").setInputFiles(files);
  const row = (page: Page, name: string) => page.getByRole("button", { name: `${name} ` });

  // The answer to the first save gets lost. Asked again, there is still one file of it.
  let lost = 0;
  await alex!.page.route("**/records/save", async (route) => {
    if (lost++) return route.continue();
    await route.fetch();
    return route.abort();
  });
  await add(
    alex!.page,
    { name: "offer.pdf", mimeType: "application/pdf", buffer: pdf },
    { name: "logo.svg", mimeType: "image/svg+xml", buffer: drawing },
  );
  await Promise.all(
    [alex, cam, viewer].map((one) =>
      one!.page.getByText("2 files", { exact: true }).waitFor({ timeout: 20_000 }),
    ),
  );
  assert.equal(await alex!.page.getByRole("list", { name: "Files on their way" }).count(), 0);
  assert(lost > 2, "Nobody asked again for the save without an answer");

  assert.equal(await viewer!.button("Add a file").count(), 0);
  for (const { page } of [cam!, viewer!])
    for (const [name, content] of [
      ["offer.pdf", pdf],
      ["logo.svg", drawing],
    ] as const) {
      await row(page, name).click();
      const look = page.getByRole("dialog", { name });
      const drawn = name.endsWith("pdf") ? look.locator("canvas") : look.getByRole("img", { name });
      await drawn.first().waitFor();
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        look.getByRole("button", { name: "Download" }).click(),
      ]);
      assert.equal(download.suggestedFilename(), name);
      assert.deepEqual(readFileSync(await download.path()), content);
      assert.equal(await page.evaluate(() => "ran" in window), false, "A file ran as a page");
      await page.keyboard.press("Escape");
      await look.waitFor({ state: "detached" });
    }

  // One that is not on the server any more says so, and one that lost its way can try again.
  await cam!.page.route("**/files/upload", (route) => route.abort());
  await add(cam!.page, { name: "terms.txt", mimeType: "text/plain", buffer: Buffer.from("a") });
  await cam!.page.getByRole("alert").getByText("The connection was lost.").waitFor();
  await cam!.page.unroute("**/files/upload");
  await cam!.page.route("**/files/upload", (route) =>
    route.fulfill({ status: 503, json: { error: "no_room" } }),
  );
  await cam!.button("Try again").click();
  await cam!.page.getByRole("alert").getByText("This server has no room for more files.").waitFor();
  await cam!.page.unroute("**/files/upload");
  await cam!.button("Try again").click();
  await row(viewer!.page, "terms.txt").waitFor();

  // Whoever loses their access sees nothing more of it, also of a file that is open.
  await row(cam!.page, "logo.svg").click();
  await cam!.page.getByRole("img", { name: "logo.svg" }).waitFor();
  const person = members.find(({ username }) => username === "cam")!;
  await expect(await north.remove(person), 204);
  await cam!.page.getByRole("img", { name: "logo.svg" }).waitFor({ state: "detached" });
  assert.equal(await cam!.page.getByText("offer.pdf").count(), 0);
  await Promise.all([alex, cam, viewer].map((one) => one!.context.close()));
  await running.stop();
}
