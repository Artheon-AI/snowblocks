import { setTimeout as delay } from "node:timers/promises";

import type { Page } from "playwright";

// What a person sees of the board of deals, with 2,000 cards in its first column: they move a card
// by its menu, win one, and take both back.

/** What took how long. The report of the script takes it as it is. */
export type Seen = { what: string; ms: number[]; limit?: number };
/** So long until the card is back after an undo. */
const UNDO = 500;
const FRAME = 50;

export async function workOnBoard(page: Page, times: number): Promise<Seen[]> {
  const address = new URL(page.url());
  address.search = "?page=crm-deals";
  await page.goto(address.href);
  const columns = page.locator("section[data-stage]");
  await columns.first().locator("li[data-id][data-read]").nth(3).waitFor();
  const large = (await columns.first().getAttribute("data-stage"))!;
  const next = (await columns.nth(1).getAttribute("data-stage"))!;
  const called = (await columns.nth(1).getAttribute("aria-label"))!;
  const column = page.locator(`section[data-stage="${large}"] > ul`);

  /** How long it takes from the last step of this until the card is there, or no longer is. */
  async function card(id: string, stage: string, isThere: boolean, last: () => Promise<unknown>) {
    const shown = await page.evaluateHandle(
      ([id, stage, isThere]) => ({ ms: globalThis.speed.card(id, stage, isThere) }),
      [id, stage, isThere] as const,
    );
    await last();
    const ms = await shown.evaluate(({ ms }) => ms);
    // A person looks at it.
    await delay(700);
    return ms;
  }
  const menu = async (id: string) => {
    const it = page.locator(`[id="card-${id}"]`);
    await it.hover();
    await it.getByRole("button", { name: /^More for / }).click();
  };
  const item = async (name: string) => {
    const found = page.getByRole("menuitem", { name, exact: true });
    await found.waitFor();
    return found;
  };
  const undo = () => page.keyboard.press("ControlOrMeta+z");

  const seen: Record<string, number[]> = {};
  const add = (what: string, ms: number) => void (seen[what] ??= []).push(ms);
  for (let at = 0; at < times; at++) {
    // Not always the first card, but one that is in sight.
    const those = column.locator("li[data-id][data-read]");
    const id = (await those.nth(at % 4).getAttribute("data-id"))!;
    await menu(id);
    await (await item("Move to")).click();
    const goal = await item(called);
    add("A card is moved", await card(id, next, true, () => goal.click()));
    add("An undo brings it back", await card(id, large, true, undo));
    await menu(id);
    const won = await item("Won");
    add("A deal that is won is gone", await card(id, large, false, () => won.click()));
    add("An undo brings that back", await card(id, large, true, undo));
  }

  await column.hover();
  const stop = await page.evaluateHandle(() => globalThis.speed.frames());
  const end = performance.now() + Math.max(3000, times * 300);
  while (performance.now() < end) {
    await page.mouse.wheel(0, 120);
    await delay(16);
  }
  await delay(500);
  const frames = await stop.evaluate((stop) => stop());
  const limits: Record<string, number> = {
    "An undo brings it back": UNDO,
    "An undo brings that back": UNDO,
  };
  return [
    ...Object.entries(seen).map(([what, ms]) => {
      const limit = limits[what];
      return { what, ms, ...(limit && { limit }) };
    }),
    { what: "A frame, scrolling a column", ms: frames, limit: FRAME },
  ];
}
