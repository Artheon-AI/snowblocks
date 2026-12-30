import { setTimeout as delay } from "node:timers/promises";

import { chromium, type Browser, type Page } from "playwright";

import { openContacts } from "./contacts.mts";
import { type Seen, workOnBoard } from "./speed-board.mts";

// What a person sees of the lists in docs/adr/0019-lists-of-any-size.md: Adam works in the table
// of 100,000 contacts in a browser on this computer, while scripts/speed.ts makes the load. It
// presses what a person presses, and the page itself says when the rows are painted.

const limits = { rows: 300, frame: 50 };

/** Runs in the page. It says how long something took from the last key or press. */
function watching() {
  let from = NaN;
  const heard = (event: Event) => void (from = event.timeStamp);
  for (const type of ["click", "keydown"]) addEventListener(type, heard, { capture: true });
  const frame = () => new Promise<number>((done) => requestAnimationFrame(done));
  /** Whether something did not come for so long that nobody waits for it, or never began. */
  const waiting = (long: number) => {
    const end = performance.now() + long;
    return () => performance.now() > end;
  };
  /** After the frame that is being made is painted. */
  const painted = () =>
    new Promise<number>((done) => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => done(performance.now());
      port2.postMessage(undefined);
    });
  const body = () =>
    document.querySelector<HTMLElement>('[role="grid"] [role="rowgroup"]:not(:first-child)');
  /** The first row has its name, and the rows are those that were asked for. */
  const isShown = () => {
    const rows = body();
    const name = rows?.querySelector('[role="row"] [role="rowheader"] .truncate')?.textContent;
    return !!rows && !rows.inert && !!name;
  };
  Object.assign(globalThis, {
    speed: {
      isShown,
      /** From the last key or press until another list is painted. */
      async list() {
        from = NaN;
        let hasBegun = false;
        // One that the page has already is there at once, such as all of them by name.
        const heading = () =>
          document.querySelector("[aria-sort]")?.textContent +
          document.querySelector('[role="grid"]')!.getAttribute("aria-rowcount")!;
        const before = heading();
        const isLost = waiting(20_000);
        for (;;) {
          await frame();
          if (isLost()) return Infinity;
          if (Number.isNaN(from)) continue;
          if (!isShown()) hasBegun = true;
          else if (hasBegun || heading() !== before) return (await painted()) - from;
        }
      },
      /** From the last key until the first cell that says this is on the screen, with its mark. */
      async found(search: string) {
        from = NaN;
        let hasBegun = false;
        const isLost = waiting(20_000);
        const isSeen = () => {
          const cell = body()?.querySelector(
            ".outline-mark-amber:not(:has([aria-label='Loading…']))",
          );
          const place = cell?.getBoundingClientRect();
          const table = document.querySelector('[role="grid"]')!.getBoundingClientRect();
          return !!place && place.top >= table.top && place.bottom <= table.bottom;
        };
        for (;;) {
          await frame();
          if (isLost()) return Infinity;
          const box = document.querySelector('[role="search"]');
          if (Number.isNaN(from) || box?.querySelector("input")?.value !== search) continue;
          if (!box.querySelector('[role="status"]')?.textContent) hasBegun = true;
          else if (hasBegun && isSeen()) return (await painted()) - from;
        }
      },
      /** From the last key until this cell says this, and in which frame that was. */
      async cell(id: string, text: string) {
        from = NaN;
        const isLost = waiting(20_000);
        for (let frames = 0; ;) {
          await frame();
          if (isLost()) return { ms: Infinity, frames };
          if (Number.isNaN(from)) continue;
          frames++;
          const cell = document.getElementById(id);
          if (!cell?.querySelector("input") && cell?.textContent === text)
            return { ms: (await painted()) - from, frames };
        }
      },
      /** From the last key or press until this card is in this column, or until it is not. */
      async card(id: string, stage: string, isThere: boolean) {
        from = NaN;
        const isLost = waiting(20_000);
        for (;;) {
          await frame();
          if (isLost()) return Infinity;
          if (Number.isNaN(from)) continue;
          const card = document.querySelector(`[data-stage="${stage}"] [data-id="${id}"]`);
          if (!!card === isThere) return (await painted()) - from;
        }
      },
      /** From the key until the last row is there with its name. */
      async end() {
        from = NaN;
        const isLost = waiting(60_000);
        for (;;) {
          await frame();
          if (isLost()) return Infinity;
          const grid = document.querySelector('[role="grid"]')!;
          const last = grid.querySelector(
            `[aria-rowindex="${grid.getAttribute("aria-rowcount")!}"]`,
          );
          if (from && last?.querySelector(".truncate")?.textContent)
            return (await painted()) - from;
        }
      },
      /** How long each frame took from now on, until it is called again. */
      frames() {
        const all: number[] = [];
        let [last, isOn] = [performance.now(), true];
        const next = (now: number) => {
          all.push(now - last);
          last = now;
          if (isOn) requestAnimationFrame(next);
        };
        requestAnimationFrame((now) => ((last = now), requestAnimationFrame(next)));
        return () => ((isOn = false), all);
      },
    },
  });
}
type InPage = {
  isShown: () => boolean;
  list: () => Promise<number>;
  found: (search: string) => Promise<number>;
  cell: (id: string, text: string) => Promise<{ ms: number; frames: number }>;
  card: (id: string, stage: string, isThere: boolean) => Promise<number>;
  end: () => Promise<number>;
  frames: () => () => number[];
};
declare global {
  var speed: InPage;
}

/** The table as Adam opens it, with two more columns. */
async function open(browser: Browser, address: string, password: string) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(30_000);
  await page.addInitScript(watching);
  await page.goto(address);
  await page.getByRole("textbox", { name: /username/i }).fill("adam");
  await page.locator('input[type="password"]').fill(password);
  await page.keyboard.press("Enter");
  await openContacts(page);
  const grid = page.getByRole("grid", { name: "Contacts" });
  // These two are not there at the beginning.
  for (const name of ["Created", "Location"]) {
    await grid.getByRole("button", { name: "Add a column" }).click();
    await page.getByRole("option", { name, exact: true }).click();
    await grid.getByRole("columnheader", { name }).waitFor();
  }
  return page;
}

async function work(
  page: Page,
  times: number,
): Promise<{ seen: Seen[]; asked: number; scrolled: number }> {
  const grid = page.getByRole("grid", { name: "Contacts" });
  let asked = 0;
  page.on("request", (request) => void (asked += Number(request.url().endsWith("/records/list"))));
  /** How long the last step of this takes until the rows are there, or the cell that was found. */
  async function list(what: string, last: () => Promise<unknown>, search?: string) {
    // The page listens before the key comes, or it would wait for another one.
    const shown = await page.evaluateHandle(
      (search) => ({ ms: search ? globalThis.speed.found(search) : globalThis.speed.list() }),
      search,
    );
    await last();
    const ms = await shown.evaluate(({ ms }) => ms);
    if (ms === Infinity) {
      const says = (await page.locator("body").innerText()).replaceAll(/\n+/g, " | ");
      console.error(`${what} never came. The page says: ${says.slice(0, 1500)}`);
    }
    // A person looks at it.
    await delay(700);
    return ms;
  }
  const isShown = () => page.waitForFunction(() => globalThis.speed.isShown());
  async function choose(column: string, order: string) {
    await grid.getByRole("columnheader", { name: column }).getByRole("button").first().click();
    const item = page.getByRole("menuitem", { name: order });
    await item.waitFor();
    return item;
  }
  async function sort(column: string, order: string) {
    const item = await choose(column, order);
    return list(column, () => item.click());
  }
  const seen: Record<string, number[]> = {};
  const add = (what: string, ms: number) => void (seen[what] ??= []).push(ms);
  const words = ["nora", "capek", "north", "jana", "berg", "stone", "lind", "mill", "oscar"];
  for (let at = 0; at < times; at++) {
    // A page keeps a list for a while. Only a new one asks for each of these again, so it opens
    // in an order that none of them has.
    await (await choose("Owner", "A to Z")).click();
    await delay(700);
    await page.reload();
    await grid.waitFor();
    await isShown();
    await delay(700);
    add("By company", await sort("Company", "A to Z"));
    add("Last created first", await sort("Created", "Latest first"));
    add("By name", await sort("Contact", "A to Z"));

    await grid.getByRole("columnheader", { name: "Status" }).getByRole("button").first().click();
    await page.getByRole("menuitem", { name: "Filter" }).click();
    const customer = page.getByRole("option", { name: "Customer", exact: true });
    await customer.waitFor();
    add("Status is Customer", await list("Status", () => customer.click()));
    await page.getByRole("button", { name: "Remove the filter Status" }).click();
    await delay(700);

    const word = words[at % words.length]!;
    await page.keyboard.press("ControlOrMeta+f");
    add("Search", await list(word, () => page.keyboard.type(word, { delay: 60 }), word));
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await delay(700);
  }

  await isShown();
  // Ten cells below each other, over and over.
  await grid.evaluate((box) => (box.scrollTop = 0));
  const frames: number[] = [];
  for (let at = 0; at < times; at++) {
    const cell = grid
      .locator('[role="rowgroup"] [role="row"]')
      .nth(at % 10)
      .locator('[id$="-location"]');
    await cell.scrollIntoViewIfNeeded();
    const id = (await cell.getAttribute("id"))!;
    const text = `Harbour ${String(at)}`;
    // The cell below the last one is selected already, and another click would go on in its text.
    await page.keyboard.press("Escape");
    await cell.click();
    await page.keyboard.type(text);
    const saved = await page.evaluateHandle(
      ([id, text]) => ({ took: globalThis.speed.cell(id, text) }),
      [id, text] as const,
    );
    await page.keyboard.press("Enter");
    const took = await saved.evaluate(({ took }) => took);
    add("An edit is in its cell", took.ms);
    frames.push(took.frames);
    await delay(300);
  }
  await page.keyboard.press("Escape");
  await grid.evaluate((box) => (box.scrollLeft = 0));

  /** How long each frame takes while they scroll. */
  async function scroll(by: number, long: number) {
    await grid.hover();
    const stop = await page.evaluateHandle(() => globalThis.speed.frames());
    const end = performance.now() + long;
    while (performance.now() < end) {
      await page.mouse.wheel(0, by);
      await delay(16);
    }
    await delay(500);
    return stop.evaluate((stop) => stop());
  }
  const long = Math.max(3000, times * 300);
  const slow = await scroll(60, long);
  const fast = await scroll(4000, long);
  const row = await grid
    .locator('[role="rowgroup"] [role="row"]')
    .last()
    .getAttribute("aria-rowindex");

  await grid.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ControlOrMeta+ArrowUp");
  const last = await page.evaluateHandle(() => ({ ms: globalThis.speed.end() }));
  await page.keyboard.press("ControlOrMeta+ArrowDown");
  const end = await last.evaluate(({ ms }) => ms);
  const board = await workOnBoard(page, times);
  const lists = ["By name", "Last created first", "Status is Customer", "By company", "Search"];
  return {
    asked,
    scrolled: Number(row),
    seen: [
      ...lists.map((what) => ({ what, ms: seen[what]!, limit: limits.rows })),
      { what: "A frame, scrolling slowly", ms: slow, limit: limits.frame },
      { what: "A frame, scrolling fast", ms: fast, limit: limits.frame },
      { what: "An edit is in its cell", ms: seen["An edit is in its cell"]! },
      { what: "In which frame that was", ms: frames, limit: 1 },
      { what: "To the last row", ms: [end] },
      ...board,
    ],
  };
}

const [, , address, times] = process.argv;
const browser = await chromium.launch();
try {
  const page = await open(browser, address!, process.env["SNOWBLOCKS_SPEED_PASSWORD"]!);
  // The load begins now.
  console.log("ready");
  console.log(JSON.stringify(await work(page, Number(times))));
} finally {
  await browser.close();
}
