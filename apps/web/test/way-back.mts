import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import type { Page } from "playwright";

/** Where somebody is in a table. */
const spotIn = (page: Page) =>
  page.evaluate(() => {
    const grid = document.querySelector<HTMLElement>("[role=grid]");
    return {
      cell: grid?.getAttribute("aria-activedescendant"),
      top: grid && Math.round(grid.scrollTop),
      ticked: grid?.querySelectorAll('[role="row"][aria-selected="true"]').length,
      hasKeys: !!grid && document.activeElement === grid,
    };
  });
/**
 * With the keys alone somebody opens records from the table that is open, and finds it each time as
 * they left it: as far scrolled, with the same row ticked, and the arrows go on from the same cell.
 * The same after a reload of the page, also after two of them.
 */
export async function wayBack(page: Page, many: "Contacts" | "Companies") {
  const grid = page.getByRole("grid", { name: many });
  const peek = page.locator("[data-peek]");
  const press = (...keys: string[]) =>
    keys.reduce((last, key) => last.then(() => page.keyboard.press(key)), Promise.resolve());
  /** "13 of 19 in Contacts", on a page or beside the table. */
  const place = async (within: Page | typeof peek = page) => {
    const words = within.getByText(new RegExp(String.raw`^[\d,]+ of [\d,]+ in ${many}$`));
    await words.waitFor();
    return words.innerText();
  };
  async function same(before: object) {
    await grid.waitFor();
    for (let waited = 0; ; waited += 25) {
      const now = await spotIn(page);
      if (JSON.stringify(now) === JSON.stringify(before)) return;
      const both = `${JSON.stringify(now)} and not ${JSON.stringify(before)}`;
      assert(waited < 5000, `They come back to ${both}`);
      await delay(25);
    }
  }
  async function moves(key: string) {
    const { cell } = await spotIn(page);
    await press(key);
    const now = await spotIn(page);
    assert(now.hasKeys && now.cell !== cell, `${key} leaves the table at ${String(cell)}`);
  }
  await press("x", "x", "x", "ArrowUp");
  const before = await spotIn(page);
  assert(before.hasKeys, "The table has no keyboard");
  for (const reloads of [0, 1, 2]) {
    await press("Enter");
    await grid.waitFor({ state: "detached" });
    const opened = await place();
    await press("j");
    await page.getByText(opened).waitFor({ state: "detached" });
    const next = await place();
    for (let i = 0; i < reloads; i++) {
      await page.reload();
      assert.equal(await place(), next, "A reload lost the list");
    }
    // One step back leads to the table, however many records they went through.
    if (reloads === 0) await page.getByRole("button", { name: "Back", exact: true }).click();
    else if (reloads === 1) await page.goBack();
    else await press("Escape");
    await same(before);
    await moves("ArrowDown");
    await moves("ArrowUp");
  }
  // With a record beside the table they come back to that one, and the arrows and Escape go on there.
  await press("Space");
  const shown = await place(peek);
  for (const reloads of [0, 1]) {
    await peek.getByRole("button", { name: "Open the full page" }).press("Enter");
    await grid.waitFor({ state: "detached" });
    assert.equal(await place(), shown);
    if (reloads) await page.reload();
    await place();
    await press("Escape");
    await grid.waitFor();
    assert.equal(await place(peek), shown);
    await page.waitForFunction(() => !!document.activeElement?.closest("[data-peek]"));
    await press("ArrowDown");
    await peek.getByText(shown).waitFor({ state: "detached" });
    await press("ArrowUp");
    await peek.getByText(shown).waitFor();
  }
  await press("Escape");
  await peek.waitFor({ state: "detached" });
  await same(before);
  // Space on the same record closes it again.
  await press("Space");
  await peek.waitFor();
  await press("Space");
  await peek.waitFor({ state: "detached" });
}
