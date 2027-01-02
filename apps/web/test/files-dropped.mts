// Ten files are dropped on a contact as from a folder of this machine, in a browser that opens a
// dropped file by itself unless the page takes it. Then one is stopped, removed and
// brought back while a colleague looks.
import assert from "node:assert/strict";
import { mkdirSync, truncateSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Browser, Page } from "playwright";

import { visit } from "./blocks.mts";
import { saveContacts } from "./contacts.mts";
import { nextRequest, webOrigin } from "./support.mts";
import { expect, seedTeam, signIn, type Member } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

/** Drop these files there. The browser does with them what it does for anybody. */
async function drop(page: Page, files: string[], [x, y]: [number, number]) {
  const session = await page.context().newCDPSession(page);
  const data = { items: [], files, dragOperationsMask: 1 };
  for (const type of ["dragEnter", "dragOver", "drop"] as const)
    await session.send("Input.dispatchDragEvent", { type, x, y, data });
  await session.detach();
}

export async function browserDrops(database: Postgres, browser: Browser) {
  const [store, folder] = ["attachments", "chosen"].map((name) => {
    const made = path.join(database.socket, name);
    mkdirSync(made);
    return made;
  }) as [string, string];
  const { running, instance_id } = await seedTeam(database, "files-dropped", undefined, {
    SNOWBLOCKS_FILES: store,
  });
  const north = await (await signIn(running.url, instance_id, "alex")).enter("North");
  const members = JSON.parse(await expect(await north.list(), 200)) as Member[];
  const dev = members.find(({ username }) => username === "dev")!;
  await expect(await north.change(dev, "viewer"), 204);
  const id = crypto.randomUUID();
  await expect(await saveContacts(north, [{ id, add: { last_name: "Berg" } }]), 200);
  const origin = await webOrigin("127.0.0.1", running.url);
  const at = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const open = async (who: string) => {
    const one = await visit(browser, at, "North", who, { width: 1280, height: 800 });
    await one.page.goto(`${at}?page=record-contact-${id}`);
    await one.page.getByRole("tab", { name: /^Files/ }).click();
    await one.page.getByText("No files yet").waitFor();
    // Gone as soon as anything takes the place of the page.
    await one.page.evaluate(() => Object.assign(window, { isSame: true }));
    return one;
  };
  const [alex, viewer] = await Promise.all([open("alex"), open("dev")]);
  /** Some browsers open the file in place of the page, and others in a tab of its own. */
  const nothingOpened = async (page: Page) => {
    assert(
      await page.evaluate(() => "isSame" in window),
      "A dropped file took the place of the page",
    );
    const tabs = page.context().pages();
    assert.equal(tabs.length, 1, `A dropped file was opened: ${tabs.at(-1)!.url()}`);
  };
  const files = Array.from({ length: 10 }, (_, index) => {
    const file = path.join(folder, `part ${String(index + 1).padStart(2, "0")}.txt`);
    writeFileSync(file, `The text of part ${String(index + 1)}`);
    return file;
  });
  truncateSync(files[6]!, 25 * 1024 * 1024 + 1);
  const { page } = alex;
  const middle = async (one: Page): Promise<[number, number]> => {
    const box = (await one.getByRole("tabpanel", { name: "Files" }).boundingBox())!;
    // Below all rows, where nothing is.
    return [box.x + box.width / 2, 700];
  };

  // Beside the tab nobody takes it, and a Viewer adds nothing anywhere.
  await drop(page, [files[0]!], [20, 400]);
  await drop(viewer.page, [files[0]!], await middle(viewer.page));
  await page.waitForTimeout(500);
  for (const one of [page, viewer.page]) {
    await nothingOpened(one);
    assert.equal(await one.getByText("No files yet").count(), 1);
  }

  let sent = 0;
  await page.route("**/files/upload", (route) => (++sent === 4 ? route.abort() : route.continue()));
  await drop(page, files, await middle(page));
  await page.getByText("8 files", { exact: true }).waitFor({ timeout: 20_000 });
  await viewer.page.getByText("8 files", { exact: true }).waitFor();
  await nothingOpened(page);
  const why = await page.getByRole("alert").allInnerTexts();
  assert.deepEqual(why.toSorted(), [
    "It has 25.1 MB, and 25 MB is the most.",
    "The connection was lost.",
  ]);
  assert.equal(sent, 9);
  await alex.button("Try again").click();
  await viewer.page.getByText("9 files", { exact: true }).waitFor();
  await alex.button("Dismiss part 07.txt").click();
  await page.getByRole("list", { name: "Files on their way" }).waitFor({ state: "detached" });

  // One is stopped while its save is asked for, so the server has it already.
  // The list can hear of it before the answer and replace Stop with the saved row.
  const clicked = Promise.withResolvers<void>();
  await page.route("**/records/list", async (route) => {
    await clicked.promise;
    await route.continue();
  });
  const save = await nextRequest(page, "**/records/save").holdsReply();
  const late = path.join(folder, "late.txt");
  writeFileSync(late, "Too late");
  await drop(page, [late], await middle(page));
  await save.done;
  await alex.button("Stop late.txt").click();
  clicked.resolve();
  await page.unroute("**/records/list");
  await save.release();
  await page.getByText("late.txt is removed").waitFor();
  await page.getByText("9 files", { exact: true }).waitFor();
  await viewer.page.getByText("9 files", { exact: true }).waitFor();
  assert.equal(await viewer.page.getByText("late.txt").count(), 0);

  // The colleague looks at one while it is removed and comes back.
  await viewer.page.locator('button[title="part 03.txt"]').click();
  const look = viewer.page.getByRole("dialog", { name: "part 03.txt" });
  await look.getByText("The text of part 3").waitFor();
  await page.locator('button[title="part 03.txt"]').hover();
  await alex.button("Remove part 03.txt").click();
  await page.getByText("8 files", { exact: true }).waitFor();
  await look.getByText("This file is not there any more.").waitFor();
  await page
    .getByRole("dialog")
    .filter({ hasText: "part 03.txt is removed" })
    .getByRole("button", { name: "Undo" })
    .click();
  await page.getByText("9 files", { exact: true }).waitFor();
  await look.getByText("The text of part 3").waitFor();

  await Promise.all([alex, viewer].map((one) => one.context.close()));
  await running.stop();
}
